/**
 * 간편 플래너 설계 받기 — POST /planner/designs (src/planner-handoff.js, DB 0035 designs.source · source_ref).
 *
 *   본사 대표 · 실장 · 관리자 → 본사 설계, 플래너 팩토리(Expert · Agent · MANAGER) 대표 · 실장 → 그 팩토리 설계 (아니면 403 not_planner_sender)
 *   · 같은 플래너 설계 = 같은 앱 설계 (없으면 만들고, 있으면 그대로)
 *   · 부재 ID 가 겹치면 INSERT 전에 422 · 0035 적용 전이면 409 db_pending · 동결은 createSnapshot 그대로.
 * 사람 · 설계는 모두 지어낸 시험 값이다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { clearHqCompanyCache, ForbiddenError, ValidationError, ConflictError } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { receivePlannerDesign, duplicatePartIds, linkToProject, PLANNER_SOURCE } from '../src/planner-handoff.js';
import worker from '../src/worker.js';
import { HQ, PARTNER, companyRoute } from './fixtures/company.js';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const OWNER = 'a0000000-0000-4000-8000-000000000001';
const STAFF = 'a0000000-0000-4000-8000-000000000003';
const P_OWNER = 'a0000000-0000-4000-8000-000000000011';
const P_STAFF = 'a0000000-0000-4000-8000-000000000012';
const S_OWNER = 'a0000000-0000-4000-8000-000000000021';
const M_OWNER = 'a0000000-0000-4000-8000-000000000031';
const MANAGER_CO = 'f0000000-0000-4000-8000-0000000000dd';
const STANDARD = 'f0000000-0000-4000-8000-0000000000cc';
const MEMBERS = [
  { user_id: OWNER, company_id: HQ, role: 'owner', status: 'active' },
  { user_id: STAFF, company_id: HQ, role: 'staff', status: 'active' },
  { user_id: P_OWNER, company_id: PARTNER, role: 'owner', status: 'active' },
  { user_id: P_STAFF, company_id: PARTNER, role: 'staff', status: 'active' },
  { user_id: S_OWNER, company_id: STANDARD, role: 'owner', status: 'active' },
  { user_id: M_OWNER, company_id: MANAGER_CO, role: 'owner', status: 'active' },
];
/** 업체 행 — 플래너를 쓰나 (planner-drafts.js canUsePlanner) */
const COMPANIES = {
  [HQ]: { id: HQ, kind: 'hq', name: '다담 공장', plan: null, status: 'active' },
  [PARTNER]: { id: PARTNER, kind: 'partner', name: '가나 팩토리', plan: 'expert', status: 'active' },
  [STANDARD]: { id: STANDARD, kind: 'partner', name: '다라 팩토리', plan: 'standard', status: 'active' },
  [MANAGER_CO]: { id: MANAGER_CO, kind: 'partner', name: '마바 팩토리', plan: 'manager', status: 'active' },
};

const json = (rows, status = 200) => ({ ok: true, status, headers: { get: () => 'application/json' }, json: async () => rows, text: async () => JSON.stringify(rows) });
const fail = (status, body) => ({ ok: false, status, headers: { get: () => 'application/json' }, text: async () => JSON.stringify(body) });

/** PostgREST 흉내 — designs 찾기 · 만들기, 동결 (cut-plan.test.js 와 같은 길) */
function fakeSupabase({ existing = null, missing = false, uploadFails = false, renderReject = null } = {}) {
  const calls = { designPosts: [], snapshotPosts: [], designFinds: 0, uploads: [], renderRows: [], renderPosts: [] };
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const method = init.method || 'GET';
    const path = u.split('?')[0];
    if (/\/companies\?/.test(u) && /kind/.test(new URL(u).searchParams.get('select') || '')) {
      const row = COMPANIES[(new URL(u).searchParams.get('id') || '').replace(/^eq\./, '')];
      return json(row ? [row] : []);
    }
    if (companyRoute(u, { members: MEMBERS })) return companyRoute(u, { members: MEMBERS });
    if (/\/admin_roles\?/.test(u)) return json([]);
    if (method === 'GET' && /\/designs\?/.test(u)) {
      const q = new URL(u).searchParams;
      if (q.get('source')) {
        calls.designFinds += 1;
        if (missing) return fail(400, { code: 'PGRST204', message: "Could not find the 'source' column of 'designs' in the schema cache" });
        return json(existing ? [existing] : []);
      }
      const id = (q.get('id') || '').replace(/^eq\./, '');
      const row = existing && existing.id === id ? existing : calls.designPosts.find((d) => d.id === id);
      return json(row ? [{ company_id: HQ, ...row }] : []);
    }
    if (method === 'POST' && /\/designs$/.test(path)) {
      const body = JSON.parse(init.body);
      const row = { id: 'D-NEW', ...body };
      calls.designPosts.push(row);
      return json([row], 201);
    }
    if (/\/company_settings\?/.test(u)) return json([]);
    if (/\/pricing_rule_sets\?/.test(u)) return json([{ id: 'RS1', name: 'seed', is_active: true }]);
    if (/\/pricing_rules\?/.test(u)) return json([]);
    if (method === 'GET' && /\/design_snapshots\?/.test(u)) return json([]);
    if (method === 'POST' && /\/storage\/v1\/object\/renders\//.test(path)) {
      if (uploadFails) return fail(500, { message: 'storage down' });
      calls.uploads.push({ path: path.split('/object/renders/')[1], type: init.headers['Content-Type'], bytes: init.body.length });
      return json({ Key: path });
    }
    if (method === 'POST' && /\/design_renders$/.test(path)) {
      // 줄은 묶어서 한 번에 온다 (옛 종류 한 번 · 새 종류 한 번). renderReject(줄들) 이 참이면 그 묶음을 거절한다
      const rows = [].concat(JSON.parse(init.body));
      calls.renderPosts.push(rows);
      const rejected = renderReject ? renderReject(rows) : null;
      if (rejected) return fail(400, rejected);
      calls.renderRows.push(...rows);
      return json(rows.map((r, i) => ({ id: `R${i + 1}`, ...r })), 201);
    }
    if (method === 'POST' && /\/design_snapshots$/.test(path)) {
      const body = JSON.parse(init.body);
      calls.snapshotPosts.push(body);
      return json([{ id: 'S1', created_at: '2026-11-04T00:00:00Z', ...body }], 201);
    }
    throw new Error('unexpected fetch ' + method + ' ' + u);
  };
  calls.restore = () => { globalThis.fetch = original; };
  return calls;
}

function body(over) {
  return Object.assign({
    planner_design_id: 'proj-test-1',
    title: '시험 설계 (합성)',
    design: { items: [{ categoryId: 'sink', name: '싱크대', w: 2400, modules: [{ pos: 'lower', type: 'door', w: 900 }, { pos: 'upper', type: 'door', w: 900 }] }] },
    bom: { materials: [
      { partId: 'w1/floor/m1|0-lower-0-body:side-0', part: '측판', material: 'PB', thickness: 15, w: 550, h: 708, qty: 2 },
      { partId: 'w1/floor/m2|0-lower-0-body:side-0', part: '측판', material: 'PB', thickness: 15, w: 550, h: 708, qty: 2 },
    ] },
    hardware: {},
  }, over || {});
}

beforeEach(() => { clearHqCompanyCache(); clearAdminCache(); });

test('부재 ID 겹침 — 비어 있는 ID 는 세지 않는다', () => {
  assert.deepEqual(duplicatePartIds([{ partId: 'a' }, { partId: 'b' }, { partId: 'a' }, { part: 'x' }, { partId: '' }]), ['a']);
  assert.deepEqual(duplicatePartIds(null), []);
});

test('처음 보내면 앱 설계를 만든다 — 출처 planner-lite · 플래너 설계 id · 주인은 보낸 사람, 동결본은 createSnapshot 그대로', async () => {
  const f = fakeSupabase();
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body() });
    assert.deepEqual([r.design_id, r.created, r.snapshot_id, r.reused], ['D-NEW', true, 'S1', false]);
    const d = f.designPosts[0];
    assert.deepEqual([d.source, d.source_ref, d.user_id, d.company_id, d.name, d.status, d.total_items, d.total_modules], [PLANNER_SOURCE, 'proj-test-1', OWNER, HQ, '시험 설계 (합성)', 'draft', 1, 2]);
    assert.equal(f.snapshotPosts.length, 1);
    assert.equal(f.snapshotPosts[0].design_id, 'D-NEW');
    assert.equal(f.snapshotPosts[0].bom_payload.materials.length, 2, 'BOM 은 플래너가 보낸 그대로');
    assert.equal(r.cut_strategy, null, '재단 배치를 보내지 않았다');
  } finally { f.restore(); }
});

test('재단 방식을 고른 배치 — 동결본에 그대로 실리고 답에 방식이 나온다, 방식이 다르면 해시가 다르다 (2026-11-17)', async () => {
  const plan = (strategy) => ({
    version: 1,
    strategy,
    sheets: [{
      no: 1, material: 'PB', thickness: 15, partClass: '본체', size: { w: 1220, h: 2440 }, cuts: 2,
      layout: { no: 1, stack: 1, index: 1, dir: 'V', rotated: false },
      parts: [
        { partId: 'w1/floor/m1|0-lower-0-body:side-0#0', w: 550, h: 708, x: 10, y: 10, rot: false },
        { partId: 'w1/floor/m1|0-lower-0-body:side-0#1', w: 550, h: 708, x: 10, y: 722, rot: false },
        { partId: 'w1/floor/m2|0-lower-0-body:side-0#0', w: 550, h: 708, x: 564, y: 10, rot: false },
        { partId: 'w1/floor/m2|0-lower-0-body:side-0#1', w: 550, h: 708, x: 564, y: 722, rot: false },
      ],
    }],
    summary: { sheetsByMaterial: { PB_15: 1 }, sheetCount: 1, cutCount: 2 },
  });
  const f = fakeSupabase();
  try {
    const a = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ cutPlan: plan('standard') }) });
    const b = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ cutPlan: plan('cuts') }) });
    assert.deepEqual([a.cut_strategy, b.cut_strategy], ['standard', 'cuts']);
    assert.equal(f.snapshotPosts.length, 2);
    assert.equal(f.snapshotPosts[0].cut_plan_payload.strategy, 'standard');
    assert.equal(f.snapshotPosts[0].sheet_count, 1);
    assert.notEqual(f.snapshotPosts[0].content_hash, f.snapshotPosts[1].content_hash, '설계 · BOM 이 같아도 재단 방식이 다르면 다른 동결본');
    // 꼴이 틀린 방식은 동결 전에 422
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ cutPlan: plan('표준') }) }), ValidationError);
    assert.equal(f.snapshotPosts.length, 2);
  } finally { f.restore(); }
});

/** 1×1 PNG (합성) */
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';

test('정면 렌더 — 품목 uniqueId 마다 버킷 renders · design_renders front 에 넣는다, 모양이 틀리면 동결 전에 422, 못 올려도 동결은 그대로 (2026-11-05)', async () => {
  let f = fakeSupabase();
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 1, png: `data:image/png;base64,${PNG_1PX}`, width: 1536, height: 900 }] }) });
    assert.equal(r.renders_saved, 1);
    assert.equal(f.uploads.length, 1);
    assert.match(f.uploads[0].path, /^D-NEW\/1\/front-\d+-0\.png$/);
    assert.equal(f.uploads[0].type, 'image/png');
    assert.deepEqual([f.renderRows[0].design_id, f.renderRows[0].item_unique_id, f.renderRows[0].kind, f.renderRows[0].width], ['D-NEW', 1, 'front', 1536]);
  } finally { f.restore(); }

  f = fakeSupabase();
  try {
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 1, png: btoa('not a png') }] }) }), (e) => e instanceof ValidationError);
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 0, png: PNG_1PX }] }) }), (e) => e instanceof ValidationError);
    assert.equal(f.designPosts.length + f.snapshotPosts.length + f.uploads.length, 0, '아무것도 쓰지 않는다');
  } finally { f.restore(); }

  f = fakeSupabase({ uploadFails: true });
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 1, png: PNG_1PX }] }) });
    assert.deepEqual([r.snapshot_id, r.renders_saved], ['S1', 0]);
    assert.deepEqual(r.renders_dropped, [{ item: 1, kind: 'front', reason: 'upload_failed' }], '못 넣은 그림을 알린다');
    assert.equal(f.renderRows.length, 0);
  } finally { f.restore(); }
});

/** 합성 그림 (플래너가 그려 보내는 SVG 모양) */
const PLAIN_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 400"><rect x="10" y="10" width="300" height="200" fill="none" stroke="#000"/><text x="20" y="30">A벽 2400</text></svg>';
const insideRender = (over = {}) => ({ item: 1, kind: 'inside', svg: PLAIN_SVG, view: { w: 900, h: 400 }, boxes: [{ nos: [1], x: 10, y: 10, w: 300, h: 200 }, { nos: [2, 3], x: 320, y: 10, w: 300, h: 380 }], ...over });

test('배치 평면 · 속 구조 정면도 — kind layout · inside 를 받고 모듈 상자 자리 · 동결본 해시를 camera 에 적는다 (2026-11-19)', async () => {
  const f = fakeSupabase();
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 1, png: PNG_1PX }, { item: 1, kind: 'iso', svg: PLAIN_SVG }, { item: 1, kind: 'layout', svg: PLAIN_SVG }, insideRender()] }) });
    assert.equal(r.renders_saved, 4);
    assert.deepEqual(r.renders_dropped, []);
    assert.equal(f.uploads.length, 4);
    assert.match(f.uploads[2].path, /^D-NEW\/1\/layout-\d+-2\.svg$/);
    assert.match(f.uploads[3].path, /^D-NEW\/1\/inside-\d+-3\.svg$/);
    // 줄 넣기는 두 번 — 옛 종류 묶음 · 새 종류 묶음
    assert.deepEqual(f.renderPosts.map((rows) => rows.map((x) => x.kind)), [['front', 'iso'], ['layout', 'inside']]);
    const hash = f.snapshotPosts[0].content_hash;
    assert.ok(hash);
    f.renderRows.forEach((row) => assert.deepEqual([row.camera.source, row.camera.snapshot], ['planner-lite', hash]));
    const inside = f.renderRows.find((x) => x.kind === 'inside');
    assert.deepEqual(inside.camera.view, { w: 900, h: 400 });
    assert.deepEqual(inside.camera.boxes, [{ nos: [1], x: 10, y: 10, w: 300, h: 200 }, { nos: [2, 3], x: 320, y: 10, w: 300, h: 380 }]);
    assert.equal('boxes' in f.renderRows.find((x) => x.kind === 'layout').camera, false);
  } finally { f.restore(); }
});

test('배치 평면 · 속 구조 정면도 — 모양이 틀리면 동결 전에 422, 장수는 24장까지', async () => {
  const f = fakeSupabase();
  try {
    const bad = [
      insideRender({ view: null }),
      insideRender({ view: { w: 0, h: 400 } }),
      insideRender({ boxes: 'x' }),
      insideRender({ boxes: [{ nos: [], x: 0, y: 0, w: 10, h: 10 }] }),
      insideRender({ boxes: [{ nos: [0], x: 0, y: 0, w: 10, h: 10 }] }),
      insideRender({ boxes: [{ nos: [1.5], x: 0, y: 0, w: 10, h: 10 }] }),
      insideRender({ boxes: [{ nos: [1], x: 0, y: 0, w: 0, h: 10 }] }),
      insideRender({ boxes: [{ nos: [1], x: 800, y: 0, w: 200, h: 10 }] }),
      insideRender({ boxes: [{ nos: [1], x: '0', y: 0, w: 10, h: 10 }] }),
      insideRender({ svg: PLAIN_SVG.replace('</svg>', '<script>x()</script></svg>') }),
      { item: 1, kind: 'layout', svg: '' },
      { item: 1, kind: 'section', svg: PLAIN_SVG },
    ];
    for (const render of bad) {
      await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [render] }) }), (e) => e instanceof ValidationError, JSON.stringify(render).slice(0, 80));
    }
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: Array.from({ length: 25 }, () => ({ item: 1, kind: 'iso', svg: PLAIN_SVG })) }) }), ValidationError);
    assert.equal(f.designPosts.length + f.snapshotPosts.length + f.uploads.length, 0, '아무것도 쓰지 않는다');
    // 상자 없는 속 구조 정면도 · 24장은 받는다
    const ok = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [insideRender({ boxes: undefined }), ...Array.from({ length: 23 }, () => ({ item: 1, kind: 'iso', svg: PLAIN_SVG }))] }) });
    assert.equal(ok.renders_saved, 24);
    assert.equal(f.renderPosts.length, 2, '줄 넣기는 묶음마다 한 번');
  } finally { f.restore(); }
});

test('배치 평면 · 속 구조 정면도 — DB 가 새 종류를 아직 모르면 (0072 전) 그 둘만 빠지고 옛 종류는 들어간다', async () => {
  const reject = (rows) => (rows.some((x) => x.kind === 'layout' || x.kind === 'inside') ? { code: '23514', message: 'new row for relation "design_renders" violates check constraint "design_renders_kind_check"' } : null);
  const f = fakeSupabase({ renderReject: reject });
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 1, png: PNG_1PX }, { item: 1, kind: 'layout', svg: PLAIN_SVG }, insideRender()] }) });
    assert.equal(r.snapshot_id, 'S1', '동결은 그대로');
    assert.equal(r.renders_saved, 1);
    assert.deepEqual(r.renders_dropped, [{ item: 1, kind: 'layout', reason: 'db_pending' }, { item: 1, kind: 'inside', reason: 'db_pending' }]);
    assert.deepEqual(f.renderRows.map((x) => x.kind), ['front']);
  } finally { f.restore(); }
  // 옛 종류 묶음이 다른 까닭으로 실패 — save_failed
  const g = fakeSupabase({ renderReject: () => ({ code: 'XX000', message: 'boom' }) });
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 1, png: PNG_1PX }] }) });
    assert.deepEqual([r.renders_saved, r.renders_dropped], [0, [{ item: 1, kind: 'front', reason: 'save_failed' }]]);
  } finally { g.restore(); }
});

/** 합성 ISO 도면 — 플래너 js/iso.js 가 그리는 모양 (선 범례 · 패턴 참조) */
const ISO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><defs><pattern id="h" width="4" height="4"/></defs>'
  + '<path d="M10 10 L100 10" stroke="#000" stroke-width="0.5"/><path d="M10 20 L100 20" stroke="#000" stroke-width="0.25" stroke-dasharray="3 2"/>'
  + '<rect fill="url(#h)" width="5" height="5"/><text x="10" y="40">외형선 0.5</text></svg>';

test('ISO 도면 — kind iso SVG 는 버킷 renders (image/svg+xml) · design_renders iso, 스크립트 · 바깥 주소 SVG 는 동결 전에 422 (2026-11-05)', async () => {
  let f = fakeSupabase();
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 1, png: PNG_1PX }, { item: 1, kind: 'iso', svg: ISO_SVG, width: 1400 }, { item: 1, kind: 'plan', svg: ISO_SVG }] }) });
    assert.equal(r.renders_saved, 3);
    assert.match(f.uploads[1].path, /^D-NEW\/1\/iso-\d+-1\.svg$/);
    assert.equal(f.uploads[1].type, 'image/svg+xml');
    assert.match(f.uploads[2].path, /^D-NEW\/1\/plan-\d+-2\.svg$/, '상판 탑뷰 (코너)');
    assert.deepEqual([f.renderRows[0].kind, f.renderRows[1].kind, f.renderRows[1].width, f.renderRows[2].kind], ['front', 'iso', 1400, 'plan']);
  } finally { f.restore(); }

  f = fakeSupabase();
  try {
    for (const svg of [
      ISO_SVG.replace('</svg>', '<script>alert(1)</script></svg>'),
      ISO_SVG.replace('<svg ', '<svg onload="x()" '),
      ISO_SVG.replace('url(#h)', 'url(https://x.test/a.png)'),
      ISO_SVG.replace('</svg>', '<a href="https://x.test">x</a></svg>'),
      ISO_SVG.replace('</svg>', '<foreignObject><div/></foreignObject></svg>'),
      '<div>not svg</div>',
    ]) {
      await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 1, kind: 'iso', svg }] }) }), (e) => e instanceof ValidationError, svg.slice(0, 60));
    }
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 1, kind: 'module', svg: ISO_SVG }] }) }), (e) => e instanceof ValidationError);
    assert.equal(f.designPosts.length + f.snapshotPosts.length + f.uploads.length, 0, '아무것도 쓰지 않는다');
  } finally { f.restore(); }
});

test('프로젝트 잇기 — project_id 가 없으면 묻지 않고, 못 이어도 보내기는 그대로다 (답 project_linked)', async () => {
  const f = fakeSupabase();
  const realWarn = console.warn;
  console.warn = () => {};
  try {
    const plain = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body() });
    assert.equal(plain.project_linked, false);
    // 이 흉내는 projects 표를 모른다(던진다) — 잇기는 실패해도 설계 · 동결본은 만들어진다
    const r = await receivePlannerDesign(ENV, {
      user: { id: OWNER },
      body: body({ project_id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001' }),
    });
    assert.deepEqual([r.snapshot_id, r.project_linked], ['S1', false]);
    // 모양이 틀린 값은 묻지도 않는다
    assert.equal(await linkToProject(ENV, 'D-NEW', HQ, '../x'), false);
    assert.equal(await linkToProject(ENV, 'D-NEW', HQ, null), false);
  } finally {
    console.warn = realWarn;
    f.restore();
  }
});

test('프로젝트 잇기 — 프로젝트가 없는 설계만 그 업체의 프로젝트에 (수주의 빈 프로젝트도 같이), 이미 이은 설계 · 남의 프로젝트는 그대로', async () => {
  const PRJ = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
  const OTHER = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002';
  const THEIRS = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003';
  const run = async (design, target) => {
    const db = {
      designs: [{ id: 'D1', company_id: HQ, ...design }],
      projects: [
        { id: PRJ, company_id: HQ },
        { id: OTHER, company_id: HQ },
        { id: THEIRS, company_id: PARTNER },
      ],
      orders: [
        { id: 'O1', design_id: 'D1', company_id: HQ, project_id: null },
        { id: 'O2', design_id: 'D9', company_id: HQ, project_id: null },
      ],
    };
    const writes = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const m = /\/rest\/v1\/([a-z_]+)\?(.*)$/.exec(String(url));
      if (!m || !db[m[1]]) throw new Error('unexpected fetch ' + url);
      const q = [...new URLSearchParams(m[2]).entries()].filter(([k]) => !['select', 'limit', 'order'].includes(k));
      const hit = db[m[1]].filter((r) =>
        q.every(([k, e]) => (e === 'is.null' ? r[k] === null || r[k] === undefined : 'eq.' + r[k] === e))
      );
      if ((init.method || 'GET') === 'PATCH') {
        const patch = JSON.parse(init.body);
        hit.forEach((r) => Object.assign(r, patch));
        writes.push([m[1], hit.map((r) => r.id)]);
      }
      return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => hit, text: async () => JSON.stringify(hit) };
    };
    try {
      const linked = await linkToProject(ENV, 'D1', HQ, target);
      return { linked, writes, db };
    } finally {
      globalThis.fetch = original;
    }
  };
  // 프로젝트가 없는 설계 — 잇고, 그 설계의 수주도 같은 프로젝트로 (다른 설계의 수주는 그대로)
  const a = await run({ project_id: null }, PRJ);
  assert.equal(a.linked, true);
  assert.equal(a.db.designs[0].project_id, PRJ);
  assert.deepEqual(a.db.orders.map((o) => o.project_id), [PRJ, null]);
  // 이미 그 프로젝트 — 그대로 참, 쓰지 않는다
  const same = await run({ project_id: PRJ }, PRJ);
  assert.deepEqual([same.linked, same.writes], [true, []]);
  // 이미 다른 프로젝트에 이은 설계 — 건드리지 않는다
  const moved = await run({ project_id: OTHER }, PRJ);
  assert.deepEqual([moved.linked, moved.writes, moved.db.designs[0].project_id], [false, [], OTHER]);
  // 다른 업체의 프로젝트 · 없는 프로젝트 — 잇지 않는다
  for (const target of [THEIRS, 'aaaaaaaa-aaaa-4aaa-8aaa-0000000000ff']) {
    const no = await run({ project_id: null }, target);
    assert.deepEqual([no.linked, no.writes, no.db.designs[0].project_id], [false, [], null]);
  }
});

test('다시 보내면 같은 앱 설계에 동결 — 새 설계를 만들지 않는다', async () => {
  const f = fakeSupabase({ existing: { id: 'D-OLD', user_id: OWNER, name: '시험 설계 (합성)' } });
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body() });
    assert.deepEqual([r.design_id, r.created], ['D-OLD', false]);
    assert.equal(f.designPosts.length, 0);
    assert.equal(f.snapshotPosts[0].design_id, 'D-OLD');
  } finally { f.restore(); }
});

test('본사 직원(대표 · 실장 아님)은 보내지 못한다 — 403 not_planner_sender, 아무것도 쓰지 않는다', async () => {
  const f = fakeSupabase();
  try {
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: STAFF }, body: body() }), (e) => e instanceof ForbiddenError && e.code === 'not_planner_sender');
    assert.equal(f.designPosts.length + f.snapshotPosts.length + f.designFinds, 0);
  } finally { f.restore(); }
});

test('플래너 팩토리(Expert) 대표 — 그 팩토리 설계로 만든다, 주인은 보낸 사람', async () => {
  const f = fakeSupabase();
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: P_OWNER }, body: body() });
    assert.deepEqual([r.design_id, r.created, r.snapshot_id], ['D-NEW', true, 'S1']);
    const d = f.designPosts[0];
    assert.deepEqual([d.company_id, d.user_id, d.source, d.source_ref], [PARTNER, P_OWNER, PLANNER_SOURCE, 'proj-test-1']);
    assert.equal(f.snapshotPosts[0].design_id, 'D-NEW');
  } finally { f.restore(); }
});

test('팩토리 직원 · 플래너를 못 쓰는 팩토리(Standard) 대표는 보내지 못한다 — 403 not_planner_sender, 아무것도 쓰지 않는다', async () => {
  const f = fakeSupabase();
  try {
    for (const id of [P_STAFF, S_OWNER]) {
      await assert.rejects(() => receivePlannerDesign(ENV, { user: { id }, body: body() }), (e) => e instanceof ForbiddenError && e.code === 'not_planner_sender');
    }
    assert.equal(f.designPosts.length + f.snapshotPosts.length + f.designFinds, 0);
  } finally { f.restore(); }
});

test('Manager 팩토리 대표도 보낸다 — 고객 확인서를 내려고 (2026-11-20 「확인서 열어 두기」), 그 팩토리 설계로', async () => {
  const f = fakeSupabase();
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: M_OWNER }, body: body() });
    assert.ok(r);
    assert.equal(f.designPosts.length, 1);
    assert.equal(f.designPosts[0].company_id, MANAGER_CO);
  } finally { f.restore(); }
});

test('부재 ID 가 겹치면 INSERT 전에 422 · 플래너 설계 id · 이름이 없어도 422', async () => {
  const f = fakeSupabase();
  try {
    const dup = body();
    dup.bom.materials[1].partId = dup.bom.materials[0].partId;
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: dup }), (e) => e instanceof ValidationError && /부재 ID/.test(e.message));
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ planner_design_id: '../x' }) }), ValidationError);
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ title: '  ' }) }), ValidationError);
    assert.equal(f.designPosts.length + f.snapshotPosts.length, 0);
  } finally { f.restore(); }
});

test('DB 0035 적용 전 — 409 db_pending', async () => {
  const f = fakeSupabase({ missing: true });
  try {
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body() }), (e) => e instanceof ConflictError && e.details && e.details.code === 'db_pending');
  } finally { f.restore(); }
});

test('라우트 — POST /planner/designs 는 로그인이 있어야 한다', async () => {
  const res = await worker.fetch(new Request('https://w.example/planner/designs', { method: 'POST', body: '{}' }), ENV, { waitUntil() {} });
  assert.equal(res.status, 401);
});

/** 합성 JPEG — 머리 FF D8 FF 만 맞춘 바이트 (그림으로 열지 않는다) */
const JPEG_DATA = `data:image/jpeg;base64,${btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70))}`;

test('연출 사진 (2026-12-02 「확인서에 연출사진 칸 · 플래너에서 고른 사진만」) — JPEG · PNG 를 kind photo 로, 6장까지, 모양이 틀리면 422', async () => {
  const f = fakeSupabase();
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [
      { item: 1, kind: 'photo', image: JPEG_DATA, width: 1440, height: 1920 },
      { item: 1, kind: 'photo', image: `data:image/png;base64,${PNG_1PX}` },
    ] }) });
    assert.equal(r.renders_saved, 2);
    assert.deepEqual(f.renderRows.map((x) => [x.kind, /\.(jpg|png)$/.exec(x.path)[1], x.width, x.camera.snapshot != null]), [['photo', 'jpg', 1440, true], ['photo', 'png', null, true]]);
  } finally { f.restore(); }
  const g = fakeSupabase();
  try {
    const bad = [
      { item: 1, kind: 'photo', image: 'data:image/gif;base64,R0lGOD' },
      { item: 1, kind: 'photo', image: `data:image/jpeg;base64,${PNG_1PX}` },
      { item: 1, kind: 'photo', image: '' },
      { item: 1, kind: 'photo', image: 'https://example.com/a.jpg' },
    ];
    for (const render of bad) {
      await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [render] }) }), ValidationError, JSON.stringify(render).slice(0, 60));
    }
    await assert.rejects(() => receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: Array.from({ length: 7 }, () => ({ item: 1, kind: 'photo', image: JPEG_DATA })) }) }), /6장까지/);
    assert.equal(g.designPosts.length + g.uploads.length, 0, '아무것도 쓰지 않는다');
  } finally { g.restore(); }
});

test('연출 사진 — DB 0086 전이면 사진만 빠지고 배치 평면 · 속 구조(0072) · 옛 종류는 들어간다 (판마다 따로 넣는다)', async () => {
  const reject = (rows) => (rows.some((x) => x.kind === 'photo') ? { code: '23514', message: 'new row for relation "design_renders" violates check constraint "design_renders_kind_check"' } : null);
  const f = fakeSupabase({ renderReject: reject });
  try {
    const r = await receivePlannerDesign(ENV, { user: { id: OWNER }, body: body({ renders: [{ item: 1, png: PNG_1PX }, { item: 1, kind: 'layout', svg: PLAIN_SVG }, { item: 1, kind: 'photo', image: JPEG_DATA }] }) });
    assert.equal(r.renders_saved, 2);
    assert.deepEqual(r.renders_dropped, [{ item: 1, kind: 'photo', reason: 'db_pending' }]);
    assert.deepEqual(f.renderRows.map((x) => x.kind).sort(), ['front', 'layout']);
    assert.equal(f.renderPosts.length, 3, '옛 종류 · 0072 · 0086 따로');
  } finally { f.restore(); }
});

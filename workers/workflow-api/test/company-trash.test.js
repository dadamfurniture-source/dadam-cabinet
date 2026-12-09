/**
 * 휴지통 (src/company-trash.js · src/project-live.js, DB 0096 — 2026-12-03 대표님)
 *   프로젝트 지우기(사유서는 수주 · 제작 의뢰가 있을 때) · 같이 간 설계 · 되살리기 · 30일 뒤 지우기 ·
 *   목록에서 빠짐 · 설계 버리기 = 휴지통.
 * DB 지킴이(지울 날 = 넣은 때 + 30일)는 가짜 DB 에 없다 — 시험이 지울 날을 줄에 직접 넣는다 (DB 쪽은 database/probes/0096-trash.json).
 */

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { runTrashPurge, daysLeft, parseReason, TRASH_REASON_MAX } from '../src/company-trash.js';
import { clearLiveCache } from '../src/project-live.js';
import { createFake, callWorker, withFetch, ENV } from './helpers/distribution-fake.js';

const NOW = Date.parse('2026-12-03T05:00:00Z');
const DAY = 24 * 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CO = uid(1);
const OTHER = uid(2);
const OWNER = uid(11);
const STAFF = uid(12);
const MINE = uid(13); // 담당자인 직원
const OTHER_OWNER = uid(21);
const CUST = uid(31);
const P_PLAIN = uid(41); // 기록 없음
const P_ORDER = uid(42); // 수주 있음
const P_OTHER = uid(49); // 남의 업체
const D_PLAIN = uid(51);
const D_ORDER = uid(52);
const O1 = uid(61);

function tables() {
  return {
    companies: [
      { id: CO, kind: 'partner', name: '가나 팩토리', plan: 'agent', status: 'active' },
      { id: OTHER, kind: 'partner', name: '다라 팩토리', plan: 'agent', status: 'active' },
    ],
    company_members: [
      { company_id: CO, user_id: OWNER, role: 'owner', status: 'active' },
      { company_id: CO, user_id: STAFF, role: 'staff', status: 'active' },
      { company_id: CO, user_id: MINE, role: 'staff', status: 'active' },
      { company_id: OTHER, user_id: OTHER_OWNER, role: 'owner', status: 'active' },
    ],
    customers: [{ id: CUST, company_id: CO, user_id: null, name: '김고객' }],
    projects: [
      {
        id: P_PLAIN,
        company_id: CO,
        customer_id: CUST,
        title: '김고객 주방',
        status: 'active',
        assignee_id: MINE,
        created_at: iso(NOW - 5 * DAY),
      },
      {
        id: P_ORDER,
        company_id: CO,
        customer_id: CUST,
        title: '김고객 붙박이장',
        status: 'active',
        assignee_id: null,
        created_at: iso(NOW - 4 * DAY),
      },
      {
        id: P_OTHER,
        company_id: OTHER,
        customer_id: null,
        title: '남의 것',
        status: 'active',
        created_at: iso(NOW - 4 * DAY),
      },
    ],
    designs: [
      {
        id: D_PLAIN,
        company_id: CO,
        project_id: P_PLAIN,
        name: '주방',
        source: 'planner-lite',
        source_ref: 'd-kitchen-01',
      },
      {
        id: D_ORDER,
        company_id: CO,
        project_id: P_ORDER,
        name: '붙박이장',
        source: 'planner-lite',
        source_ref: 'd-wardrobe-1',
      },
    ],
    planner_drafts: [
      {
        company_id: CO,
        id: 'd-kitchen-01',
        name: '김고객 주방',
        item: 'sink',
        model: { a: 1 },
        summary: { walls: 1 },
        app_state: { x: 1 },
        rev: 2,
        created_by: STAFF,
        discarded_at: null,
      },
      {
        company_id: CO,
        id: 'd-wardrobe-1',
        name: '김고객 붙박이장',
        item: 'wardrobe',
        model: { b: 1 },
        summary: {},
        app_state: null,
        rev: 1,
        created_by: OWNER,
        discarded_at: null,
      },
      {
        company_id: CO,
        id: 'd-alone-0001',
        name: '따로 설계',
        item: 'shoe',
        model: { c: 1 },
        summary: {},
        app_state: null,
        rev: 1,
        created_by: STAFF,
        discarded_at: null,
      },
    ],
    orders: [
      { id: O1, company_id: CO, project_id: P_ORDER, design_id: D_ORDER, status: 'cancelled' },
    ],
    profiles: [
      { id: OWNER, name: '김대표' },
      { id: STAFF, name: '박직원' },
    ],
    project_files: [
      { id: uid(71), company_id: CO, project_id: P_PLAIN, path: `${CO}/${P_PLAIN}/${uid(72)}.jpg` },
    ],
    design_renders: [{ design_id: D_PLAIN, path: `${CO}/${D_PLAIN}/front.png` }],
    planner_draft_photos: [
      { company_id: CO, draft_id: 'd-kitchen-01', file: 'photo-0001.jpg', deleted_at: null },
    ],
    planner_draft_learn: [],
  };
}

const fresh = () =>
  createFake({
    tables: tables(),
    nowMs: NOW,
    objects: {
      [`project-files/${CO}/${P_PLAIN}/${uid(72)}.jpg`]: {
        bytes: new Uint8Array([1]),
        type: 'image/jpeg',
      },
      [`renders/${CO}/${D_PLAIN}/front.png`]: { bytes: new Uint8Array([1]), type: 'image/png' },
      [`planner-photos/${CO}/d-kitchen-01/photo-0001.jpg`]: {
        bytes: new Uint8Array([1]),
        type: 'image/jpeg',
      },
    },
  });
const call = (fake, path, token, opts) => callWorker(worker, fake, path, token, opts);
const post = (fake, path, token, body = {}) => call(fake, path, token, { method: 'POST', body });
const row = (fake, table, id) => fake.db[table].find((r) => r.id === id);
/** 가짜 DB 에 없는 지킴이 대신 — 지울 날 = 넣은 때 + 30일 */
function guard(fake) {
  for (const p of fake.db.projects)
    p.purge_after = p.trashed_at ? iso(Date.parse(p.trashed_at) + 30 * DAY) : null;
  for (const d of fake.db.planner_drafts)
    d.purge_after = d.discarded_at ? iso(Date.parse(d.discarded_at) + 30 * DAY) : null;
}

beforeEach(() => {
  clearHqCompanyCache();
  clearLiveCache();
});

test('순수 — 남은 날 · 사유서', () => {
  assert.equal(daysLeft(iso(NOW + 29.2 * DAY), NOW), 30);
  assert.equal(daysLeft(iso(NOW - DAY), NOW), 0);
  assert.equal(daysLeft(null, NOW), null);
  assert.equal(parseReason({ reason: '  고객 취소  ' }), '고객 취소');
  assert.equal(parseReason({ reason: '   ' }), null);
  assert.equal(parseReason({}), null);
  assert.throws(() => parseReason({ reason: 1 }), /사유가 올바르지 않습니다/);
  assert.throws(() => parseReason({ reason: '가'.repeat(TRASH_REASON_MAX + 1) }), /500자까지/);
});

test('프로젝트 지우기 — 담당자도, 그 안의 설계도 같이 휴지통 · 목록 · 한 건 · 고객 화면에서 빠진다', async () => {
  const fake = fresh();
  // 그냥 직원은 안 된다, 남의 업체 프로젝트는 없다
  assert.equal((await post(fake, `/company/projects/${P_PLAIN}/trash`, STAFF)).status, 403);
  assert.equal((await post(fake, `/company/projects/${P_OTHER}/trash`, OWNER)).status, 404);
  const r = await post(fake, `/company/projects/${P_PLAIN}/trash`, MINE);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.designs, 1);
  const p = row(fake, 'projects', P_PLAIN);
  assert.ok(p.trashed_at);
  assert.equal(p.trashed_by, MINE);
  assert.equal(p.trash_reason, null);
  const d = fake.db.planner_drafts.find((x) => x.id === 'd-kitchen-01');
  assert.deepEqual([!!d.discarded_at, d.trashed_project_id, d.trashed_by], [true, P_PLAIN, MINE]);
  // 따로 있던 설계는 그대로
  assert.equal(fake.db.planner_drafts.find((x) => x.id === 'd-alone-0001').discarded_at, null);
  // 두 번 눌러도 같다
  assert.equal(
    (await post(fake, `/company/projects/${P_PLAIN}/trash`, OWNER)).json.data.designs,
    0
  );
  // 목록 · 한 건에서 빠진다
  const list = (await call(fake, '/company/projects', OWNER)).json.data;
  assert.deepEqual(
    list.items.map((i) => i.id),
    [P_ORDER]
  );
  assert.equal((await call(fake, `/company/projects/${P_PLAIN}`, OWNER)).status, 404);
});

test('수주가 있으면(취소된 것도) 사유서가 있어야 한다 — 같이 간 설계 · 사유 · 「기록 남음」이 휴지통에 보인다', async () => {
  const fake = fresh();
  const no = await post(fake, `/company/projects/${P_ORDER}/trash`, OWNER);
  assert.deepEqual([no.status, no.json.code], [422, 'reason_required']);
  assert.match(no.json.message, /지우는 까닭\(사유\)을 적어 주세요/);
  assert.equal(row(fake, 'projects', P_ORDER).trashed_at, undefined);
  const ok = await post(fake, `/company/projects/${P_ORDER}/trash`, OWNER, {
    reason: ' 고객이 계약을 취소함 ',
  });
  assert.equal(ok.status, 200);
  assert.equal(row(fake, 'projects', P_ORDER).trash_reason, '고객이 계약을 취소함');
  // 따로 버린 설계 하나 (플래너 「버리기」 = 휴지통)
  const dis = await post(fake, '/planner/drafts/d-alone-0001/discard', STAFF);
  assert.equal(dis.status, 200, JSON.stringify(dis.json));
  assert.equal(fake.db.planner_drafts.find((x) => x.id === 'd-alone-0001').trashed_by, STAFF);
  guard(fake);

  const t = (await call(fake, '/company/trash', STAFF)).json.data;
  assert.equal(t.ready, true);
  const byId = new Map(t.items.map((i) => [i.id, i]));
  const proj = byId.get(P_ORDER);
  assert.deepEqual(
    [
      proj.kind,
      proj.title,
      proj.reason,
      proj.keeps_records,
      proj.designs,
      proj.days_left,
      proj.by,
      proj.can_restore,
    ],
    ['project', '김고객 붙박이장', '고객이 계약을 취소함', true, 1, 30, { name: '김대표' }, false]
  );
  const withP = byId.get('d-wardrobe-1');
  assert.deepEqual(
    [withP.kind, withP.with_project, withP.can_restore],
    ['design', { id: P_ORDER, title: '김고객 붙박이장' }, false]
  );
  const alone = byId.get('d-alone-0001');
  assert.deepEqual(
    [alone.title, alone.item, alone.by, alone.can_restore, alone.with_project],
    ['따로 설계', 'shoe', { name: '박직원' }, true, null]
  );
  // 대표는 프로젝트를 되살릴 수 있다
  assert.equal(
    (await call(fake, '/company/trash', OWNER)).json.data.items.find((i) => i.id === P_ORDER)
      .can_restore,
    true
  );
});

test('되살리기 — 프로젝트는 대표 · 실장, 같이 간 설계도 같이. 같이 간 설계만 따로는 409, 따로 버린 설계는 만든 사람도', async () => {
  const fake = fresh();
  await post(fake, `/company/projects/${P_PLAIN}/trash`, OWNER);
  await post(fake, '/planner/drafts/d-alone-0001/discard', STAFF);
  guard(fake);
  assert.equal((await post(fake, `/company/trash/projects/${P_PLAIN}/restore`, MINE)).status, 403);
  const w = await post(fake, '/company/trash/designs/d-kitchen-01/restore', OWNER);
  assert.deepEqual([w.status, w.json.code], [409, 'with_project']);
  const r = await post(fake, `/company/trash/projects/${P_PLAIN}/restore`, OWNER);
  assert.deepEqual(r.json.data, { project_id: P_PLAIN, restored: true, designs: 1 });
  assert.equal(row(fake, 'projects', P_PLAIN).trashed_at, null);
  assert.equal(fake.db.planner_drafts.find((x) => x.id === 'd-kitchen-01').discarded_at, null);
  assert.equal((await call(fake, `/company/projects/${P_PLAIN}`, OWNER)).status, 200);
  const a = await post(fake, '/company/trash/designs/d-alone-0001/restore', STAFF);
  assert.deepEqual(a.json.data, { id: 'd-alone-0001', restored: true });
});

test('보관 30일이 지나면 되살리지 못한다 (409 expired)', async () => {
  const fake = fresh();
  await post(fake, `/company/projects/${P_PLAIN}/trash`, OWNER);
  row(fake, 'projects', P_PLAIN).trashed_at = iso(Date.now() - 31 * DAY);
  guard(fake);
  const r = await post(fake, `/company/trash/projects/${P_PLAIN}/restore`, OWNER);
  assert.deepEqual([r.status, r.json.code], [409, 'expired']);
});

test('30일 뒤 지우기 — 기록 없는 프로젝트는 줄째 · 사진 파일까지, 설계는 내용을 비우고 줄은 남김. 수주가 있으면 숨긴 채 남김', async () => {
  const fake = fresh();
  await post(fake, `/company/projects/${P_PLAIN}/trash`, OWNER);
  await post(fake, `/company/projects/${P_ORDER}/trash`, OWNER, { reason: '취소' });
  for (const p of fake.db.projects) if (p.trashed_at) p.trashed_at = iso(NOW - 31 * DAY);
  for (const d of fake.db.planner_drafts) if (d.discarded_at) d.discarded_at = iso(NOW - 31 * DAY);
  guard(fake);
  // 하루 전에는 아무것도
  assert.deepEqual(await withFetch(fake, () => runTrashPurge(ENV, { nowMs: NOW - 2 * DAY })), {
    designs: 0,
    projects: 0,
    kept: 0,
    failed: 0,
  });
  const out = await withFetch(fake, () => runTrashPurge(ENV, { nowMs: NOW }));
  assert.deepEqual(out, { designs: 2, projects: 2, kept: 2, failed: 0 });
  // 기록 없는 프로젝트 — 줄째 · 사진 파일
  assert.equal(row(fake, 'projects', P_PLAIN), undefined);
  assert.equal(fake.objects[`project-files/${CO}/${P_PLAIN}/${uid(72)}.jpg`], undefined);
  // 그 설계 — 앱 설계 · 그림 파일 지움, 플래너 설계는 내용을 비우고 줄은 남김, 사진 파일 지움
  assert.equal(row(fake, 'designs', D_PLAIN), undefined);
  assert.equal(fake.objects[`renders/${CO}/${D_PLAIN}/front.png`], undefined);
  assert.equal(fake.objects[`planner-photos/${CO}/d-kitchen-01/photo-0001.jpg`], undefined);
  const k = fake.db.planner_drafts.find((x) => x.id === 'd-kitchen-01');
  assert.deepEqual(
    [k.name, k.model, k.summary, k.app_state, !!k.purged_at],
    ['', {}, {}, null, true]
  );
  // 수주가 있는 프로젝트 · 그 설계 — 숨긴 채 남김, 내용 그대로
  const o = row(fake, 'projects', P_ORDER);
  assert.ok(o && o.purged_at);
  assert.ok(row(fake, 'designs', D_ORDER));
  const w = fake.db.planner_drafts.find((x) => x.id === 'd-wardrobe-1');
  assert.deepEqual([w.name, !!w.purged_at], ['김고객 붙박이장', true]);
  // 휴지통에서도 빠진다 · 다시 돌려도 그대로
  assert.deepEqual((await call(fake, '/company/trash', OWNER)).json.data.items, []);
  assert.deepEqual(await withFetch(fake, () => runTrashPurge(ENV, { nowMs: NOW })), {
    designs: 0,
    projects: 0,
    kept: 0,
    failed: 0,
  });
  assert.equal((await post(fake, `/company/trash/projects/${P_ORDER}/restore`, OWNER)).status, 404);
});

test('DB 0096 전 — 목록은 예전 그대로(거르지 않음), 휴지통은 ready false, 지우기는 409 db_pending, 버리기는 예전처럼', async () => {
  const missing = () =>
    new Response(
      JSON.stringify({ code: '42703', message: 'column projects.trashed_at does not exist' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  const fake = createFake({
    tables: tables(),
    nowMs: NOW,
    before: (method, table, params, body) => {
      const sel = params.get('select') || '';
      const cols = /trashed_at|purge_after|purged_at|trashed_by|trash_reason|trashed_project_id/;
      if (
        cols.test(sel) ||
        [...params.keys()].some((k) => cols.test(k)) ||
        (body && Object.keys(body).some((k) => cols.test(k)))
      )
        return missing();
      return null;
    },
  });
  const list = (await call(fake, '/company/projects', OWNER)).json.data;
  assert.deepEqual(list.items.map((i) => i.id).sort(), [P_PLAIN, P_ORDER].sort());
  assert.equal((await call(fake, `/company/projects/${P_PLAIN}`, OWNER)).status, 200);
  assert.deepEqual((await call(fake, '/company/trash', OWNER)).json.data, {
    ready: false,
    role: 'owner',
    items: [],
  });
  const t = await post(fake, `/company/projects/${P_PLAIN}/trash`, OWNER);
  assert.deepEqual([t.status, t.json.code], [409, 'db_pending']);
  const dis = await post(fake, '/planner/drafts/d-alone-0001/discard', STAFF);
  assert.equal(dis.status, 200, JSON.stringify(dis.json));
  const d = fake.db.planner_drafts.find((x) => x.id === 'd-alone-0001');
  assert.deepEqual([!!d.discarded_at, d.trashed_by], [true, undefined]);
  assert.deepEqual(await withFetch(fake, () => runTrashPurge(ENV, { nowMs: NOW })), {
    designs: 0,
    projects: 0,
    kept: 0,
    failed: 0,
    skipped: 'db',
  });
});

test('휴지통에 넣은 프로젝트는 id 주소로도 열리지 않는다 (한 건 화면처럼 404) — 단계 · 사진 · 실측 · 상태 · 고객 초대. 되살리면 다시 열린다', async () => {
  const fake = fresh();
  const pid = P_PLAIN;
  /** 휴지통 프로젝트를 id 로 여는 주소들 — [이름, 부르기] (쓰기 주소는 프로젝트를 찾은 뒤 걸리는 값으로 불러 아무것도 바꾸지 않는다) */
  const routes = [
    ['단계 읽기', () => call(fake, `/company/projects/${pid}/stages/consult`, OWNER)],
    ['사진 올리기', () => call(fake, `/company/projects/${pid}/stages/consult/photos`, OWNER, { method: 'POST' })],
    ['사진 지우기', () => call(fake, `/company/projects/${pid}/photos/${uid(71)}`, STAFF, { method: 'DELETE' })],
    ['실측 읽기', () => call(fake, `/company/projects/${pid}/measure`, OWNER)],
    ['실측 적기', () => call(fake, `/company/projects/${pid}/measure`, STAFF, { method: 'PUT', body: { walls: [] } })],
    ['상태 바꾸기', () => call(fake, `/company/projects/${pid}/status`, OWNER, { method: 'PATCH', body: { status: 'on_hold', expect_status: 'cancelled' } })],
    ['고객 초대', () => post(fake, `/company/projects/${pid}/customer-invite`, STAFF)],
  ];
  const statuses = async () => {
    const out = [];
    for (const [name, run] of routes) out.push([name, (await run()).status]);
    return out;
  };
  const before = await statuses();
  for (const [name, status] of before) assert.notEqual(status, 404, name);
  const projectBefore = JSON.stringify(row(fake, 'projects', pid));

  assert.equal((await post(fake, `/company/projects/${pid}/trash`, MINE)).status, 200);
  guard(fake);
  assert.deepEqual(await statuses(), routes.map(([name]) => [name, 404]));
  // 휴지통 목록에는 그대로 있고, 상태 · 사진 줄은 바뀌지 않았다
  const t = (await call(fake, '/company/trash', OWNER)).json.data;
  assert.ok(t.items.some((i) => i.kind === 'project' && i.id === pid && i.can_restore === true));
  assert.equal(row(fake, 'projects', pid).status, JSON.parse(projectBefore).status);

  const back = await post(fake, `/company/trash/projects/${pid}/restore`, OWNER);
  assert.deepEqual([back.status, back.json.data.restored], [200, true]);
  assert.deepEqual(await statuses(), before);
});

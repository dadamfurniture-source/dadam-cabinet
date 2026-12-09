/**
 * 퓨전 관문 — 본사 전용 라우트 (src/fusion-gate.js, 세간AI 공간 연출컷 계획 1단계).
 *
 * 고정하는 것:
 *   1) 누가: 본사 대표 · 실장 · 사이트 관리자만 (아니면 403 not_hq) · 로그인 없으면 401 · DB 0085 전이면 409 db_pending
 *   2) 회차 만들기 — 얼려 두는 값(지시문 판 · 구조 모델 · 허용 오차 · 온도)은 아는 칸 · 범위 안의 값만
 *   3) 사진 — 올린 것은 JPEG · 5MB 안 · 현장 사진은 품목 후보가 있어야 한다. 「AI 학습 허용」을 켠 연출컷만 복사한다
 *   4) 조합 띄우기 — 크레딧을 차감하지 않고 「한 사람 한 건」도 보지 않는다. 행에 options.gate, 잡은 어긋난 시각에 시작.
 *      같은 조합을 두 번 띄우지 않는다. 한 번에 10개까지
 *   5) 판정 — ok · bad · 지우기(null), 사유는 bad 일 때만, 끝낸 회차는 받지 않는다
 *   6) 회차 한 건 — 통과율, 그림이 안 나온 건, 사진별 집계. 회원 번호 · 버킷 경로가 응답에 없다
 *   7) 관문 연출컷은 고객용 삭제 · 다시 생성 · 본사 시공사례 고르기에서 빠진다
 *   8) 수집 서버 밤 정리가 지운 동의 사본(withdrawn)은 구조 읽기 · 계획 · 조합에 다시 쓰지 않는다 (2026-12-10)
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { GATE_MAX_PAIRS, GATE_SPACES, cleanGateParams } from '../src/fusion-gate.js';
import { pickable } from '../src/hq-collection.js';
import { CATEGORIES } from '../src/prompts.js';
import { STRUCTURE_TOL } from '../src/fusion-structure.js';
import { FUSION_PROMPT_VERSION } from '../src/fusion-prompts.js';
import { FUSION_PLAN_VERSION } from '../src/fusion-plan.js';
import jpeg from 'jpeg-js';

const SB = 'https://example.supabase.co';
const HQ = '11111111-1111-4111-8111-111111111111';
const CUST = '44444444-4444-4444-8444-444444444444';
const PLATFORM = '55555555-5555-4555-8555-555555555555';
const RUN = '77777777-7777-4777-8777-777777777777';
const ITEM = '88888888-8888-4888-8888-888888888888';
const GEN = '22222222-2222-4222-8222-222222222222';
const ENV = {
  SUPABASE_URL: SB,
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  GENERATIONS_BUCKET: 'generations',
  GEMINI_API_KEY: 'g',
  ANTHROPIC_API_KEY: 'a',
  CORS_ORIGINS: 'https://dadamfurniture.com',
};
const SITE = { key: 's01', label: '주방 1', source: 'upload', categories: ['sink', 'island'], space: 'kitchen', path: `gate/${RUN}/s01.jpg` };
const REF = { key: 'r01', label: 'luxe-01', source: 'portfolio:luxe-01', path: `gate/${RUN}/r01.jpg` };
const runRow = (extra = {}) => ({
  id: RUN,
  round: 1,
  kind: 'fusion',
  label: '첫 회차',
  params: cleanGateParams({}, ENV),
  photos: { sites: [SITE, { ...SITE, key: 's02', path: `gate/${RUN}/s02.jpg` }], refs: [REF] },
  result: null,
  created_at: '2026-12-02T01:00:00.000Z',
  closed_at: null,
  ...extra,
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Supabase 흉내.
 * @param {object} o  admin(역할) · members · run · items · gens · missing(표 없음) · noAuth
 */
function install(o = {}) {
  const seen = { inserts: [], patches: [], deletes: [], uploads: [], removed: [], rpc: [], genQueries: [], colQueries: [], jobs: [], claude: [], reads: [] };
  let claudeN = 0;
  let genSeq = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = decodeURIComponent(String(url));
    const m = init.method || 'GET';
    if (u.includes('/auth/v1/user')) return o.noAuth ? jsonRes({ msg: 'no' }, 401) : jsonRes({ id: HQ, email: 'hq@example.com' });
    if (u.includes('/rest/v1/admin_roles')) return jsonRes(o.admin ? [{ role: o.admin }] : []);
    if (u.includes('/rest/v1/companies')) return jsonRes([{ id: PLATFORM }]);
    if (u.includes('/rest/v1/company_members')) return jsonRes(o.members || []);
    if (u.includes('/rest/v1/rpc/')) {
      seen.rpc.push(u);
      return jsonRes({});
    }
    if (u.includes('/rest/v1/fusion_gate_runs')) {
      if (o.missing) return jsonRes({ code: '42P01', message: 'relation "public.fusion_gate_runs" does not exist' }, 404);
      if (m === 'POST') {
        const row = { id: RUN, ...JSON.parse(init.body) };
        seen.inserts.push({ table: 'runs', row });
        return jsonRes([row]);
      }
      if (m === 'PATCH') {
        seen.patches.push({ table: 'runs', body: JSON.parse(init.body) });
        return jsonRes([{ id: RUN }]);
      }
      if (m === 'DELETE') {
        seen.deletes.push('run');
        return new Response(null, { status: 204 });
      }
      if (u.includes('id=neq.')) return jsonRes(o.otherRuns || []);
      return jsonRes(o.run === null ? [] : [o.run || runRow()]);
    }
    if (u.includes('/rest/v1/fusion_gate_items')) {
      if (m === 'POST') {
        const row = { id: ITEM, ...JSON.parse(init.body) };
        seen.inserts.push({ table: 'items', row });
        return jsonRes([row]);
      }
      if (m === 'PATCH') {
        seen.patches.push({ table: 'items', body: JSON.parse(init.body) });
        return jsonRes([{ id: ITEM }]);
      }
      if (u.includes('site_key=eq.')) {
        const hit = (o.items || []).find((i) => u.includes(`site_key=eq.${i.site_key}`) && u.includes(`ref_key=eq.${i.ref_key}`) && u.includes(`arm=eq.${i.arm || 'main'}`));
        return jsonRes(hit ? [hit] : []);
      }
      if (u.includes(`id=eq.${ITEM}`)) return jsonRes((o.items || []).length || o.item !== null ? [{ id: ITEM, run_id: RUN }] : []);
      return jsonRes(o.items || []);
    }
    if (u.includes('/rest/v1/site_archive_photos')) {
      if (o.archiveMissing) return jsonRes({ code: '42P01', message: 'relation "public.site_archive_photos" does not exist' }, 404);
      return jsonRes(o.archive || []);
    }
    if (u.includes('/rest/v1/collection_posts')) {
      seen.colQueries.push(u);
      return jsonRes(o.posts || []);
    }
    if (u.includes('/rest/v1/generations')) {
      if (m === 'POST') {
        const row = { id: `99999999-9999-4999-8999-00000000000${++genSeq}`, ...JSON.parse(init.body) };
        seen.inserts.push({ table: 'generations', row });
        return jsonRes([row]);
      }
      if (m === 'DELETE') {
        seen.deletes.push(u.match(/id=eq\.([0-9a-f-]{36})/)[1]);
        return new Response(null, { status: 204 });
      }
      seen.genQueries.push(u);
      if (u.includes('status=in.(')) return jsonRes([]); // 「한 사람 한 건」 조회 — 도는 것 없음
      return jsonRes(o.gens || []);
    }
    if (u.includes('/storage/v1/object/sign/')) {
      const { paths } = JSON.parse(init.body);
      return jsonRes(paths.map((p) => ({ path: p, signedURL: `/object/sign/generations/${p}?token=t` })));
    }
    if (u.includes('/storage/v1/object/')) {
      if (m === 'POST') {
        seen.uploads.push(u.split('/generations/')[1]);
        return jsonRes({ Key: 'ok' });
      }
      if (m === 'DELETE') {
        seen.removed.push(...JSON.parse(init.body).prefixes);
        return jsonRes([]);
      }
      seen.reads.push(u.split('/storage/v1/object/')[1]);
      return new Response(o.realJpeg ? REAL_JPEG : Buffer.from('JPEGBYTES'), { headers: { 'Content-Type': o.roomMime || 'image/jpeg' } });
    }
    if (u.includes('/app/portfolio/')) return new Response(Buffer.from('PORTFOLIO'), { headers: { 'Content-Type': 'image/jpeg' } });
    if (u.startsWith('https://api.anthropic.com/')) {
      const body = JSON.parse(init.body);
      seen.claude.push(body);
      const answer = (o.claude || [])[claudeN++];
      if (answer === 'error') return jsonRes({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } }, 400);
      return jsonRes({ id: 'm', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text: JSON.stringify(answer || {}) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
    }
    throw new Error(`unexpected fetch ${m} ${u}`);
  };
  return seen;
}

/** 잡 DO 흉내 — 시작 요청을 모은다 */
function jobs(seen) {
  return {
    idFromName: (name) => name,
    get: (id) => ({
      fetch: async (url, init) => {
        seen.jobs.push({ id, ...JSON.parse(init.body) });
        return jsonRes({ ok: true }, 202);
      },
    }),
  };
}

const call = (path, { method = 'GET', body, token = 'tok', env = {} } = {}) =>
  worker.fetch(
    new Request(`https://api.test/api/admin/fusion-gate${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    { ...ENV, ...env }
  );
const B64 = Buffer.from('JPEGBYTES').toString('base64');
/** 진짜 JPEG — 계획은 사진을 풀어 줄인 뒤 Claude 에 보낸다 (400 × 300) */
const REAL_JPEG = Buffer.from(jpeg.encode({ data: Buffer.alloc(400 * 300 * 4, 190), width: 400, height: 300 }, 80).data);

// ─── 1) 누가 ───

test('로그인 없으면 401 · 본사 대표 · 실장 · 관리자가 아니면 403 not_hq · 본사 실장은 된다', async () => {
  install({ noAuth: true });
  assert.equal((await call('/runs')).status, 401);
  install({ members: [{ role: 'staff' }] });
  const no = await call('/runs');
  assert.equal(no.status, 403);
  assert.equal((await no.json()).code, 'not_hq');
  install({ members: [{ role: 'manager' }] });
  assert.equal((await call('/runs')).status, 200);
});

test('목록 — 회차마다 사진 수 · 조합 수 · 판정 수, 공간 → 품목 후보(잠정), 지금 지시문 판과 허용 오차', async () => {
  install({ admin: 'admin', items: [{ run_id: RUN, verdict: 'ok' }, { run_id: RUN, verdict: 'bad' }, { run_id: RUN, verdict: null }] });
  const j = await (await call('/runs')).json();
  assert.deepEqual(
    { ...j.runs[0], params: undefined },
    { id: RUN, round: 1, kind: 'fusion', label: '첫 회차', params: undefined, created_at: '2026-12-02T01:00:00.000Z', closed_at: null, sites: 2, refs: 1, items: 3, ok: 1, bad: 1 }
  );
  // 2026-12-03 대표님 — 거실 · 아이방 · 세탁실 · 기타를 더했다 (기타는 미리 켜는 품목이 없다)
  assert.deepEqual(Object.keys(j.spaces), ['kitchen', 'living', 'bedroom_main', 'bedroom_small', 'kids', 'dressroom', 'study', 'office', 'laundry', 'entrance', 'other']);
  assert.deepEqual(GATE_SPACES.other.categories, []);
  assert.deepEqual(j.spaces, GATE_SPACES);
  // 공간의 품목 후보는 모두 지금 있는 품목 열 가지 안이다 (새 품목을 만들지 않는다)
  for (const s of Object.values(GATE_SPACES)) assert.ok(s.categories.every((k) => k in CATEGORIES));
  assert.deepEqual(Object.keys(j.categories), Object.keys(CATEGORIES));
  // 화면 이름 (2026-12-04 서재 → 책장 · 사무실 → 책상장 · 침실 → 헤드보드장), 사무실은 공간
  assert.deepEqual([j.categories.study, j.categories.office, j.categories.bedroom], ['책장', '책상장', '헤드보드장']);
  assert.deepEqual(GATE_SPACES.office, { label: '사무실', categories: ['office', 'study', 'storage'] });
  assert.deepEqual(j.defaults, { prompt_version: FUSION_PROMPT_VERSION, image_model: 'gemini-3-pro-image', structure_model: 'claude-fable-5-2', tol: STRUCTURE_TOL });
});

test('DB 0085 적용 전이면 409 db_pending', async () => {
  install({ admin: 'admin', missing: true });
  const res = await call('/runs');
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, 'db_pending');
});

// ─── 2) 회차 만들기 ───

test('회차 만들기 — 얼려 두는 값은 아는 칸 · 범위 안의 값만, 앞 회차의 사진 세트를 이어 쓸 수 있다', async () => {
  const seen = install({ admin: 'admin' });
  const res = await call('/runs', {
    method: 'POST',
    body: { round: 2, kind: 'fusion', label: ' 창 문장 고침 ', params: { structure_model: 'claude-haiku-5-5', temperature: 0.3, tol: { move: 0.05, size: 9, nope: 1 }, prompt_version: 99, hack: true }, from_run: RUN },
  });
  assert.equal(res.status, 200);
  const row = seen.inserts[0].row;
  assert.deepEqual([row.round, row.kind, row.label, row.created_by], [2, 'fusion', '창 문장 고침', HQ]);
  assert.deepEqual(row.params, {
    prompt_version: FUSION_PROMPT_VERSION,
    image_model: 'gemini-3-pro-image',
    structure_model: 'claude-haiku-5-5',
    temperature: 0.3,
    tol: { ...STRUCTURE_TOL, move: 0.05 },
  });
  assert.equal(row.photos.sites.length, 2, '앞 회차의 사진 세트');
  for (const bad of [{ round: -1, kind: 'fusion' }, { round: 1.5, kind: 'fusion' }, { round: 1, kind: 'party' }]) {
    assert.equal((await call('/runs', { method: 'POST', body: bad })).status, 400);
  }
});

// ─── 3) 사진 ───

test('사진 올리기 — 관문 자리(gate/<회차>/)로, 현장 사진은 품목 후보가 있어야 한다, JPEG 만', async () => {
  const seen = install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }) });
  const ok = await call(`/runs/${RUN}/photos`, { method: 'POST', body: { role: 'site', base64: B64, mimeType: 'image/jpeg', label: '주방 1', space: 'kitchen', categories: ['sink', 'sofa', 'island'] } });
  assert.equal(ok.status, 200);
  assert.deepEqual(seen.uploads, [`gate/${RUN}/s01.jpg`]);
  assert.deepEqual(seen.patches[0].body.photos.sites, [{ key: 's01', label: '주방 1', source: 'upload', categories: ['sink', 'island'], space: 'kitchen', path: `gate/${RUN}/s01.jpg` }]);
  const codes = [];
  for (const body of [
    { role: 'site', base64: B64, mimeType: 'image/jpeg', categories: ['sofa'] },
    { role: 'site', base64: B64, mimeType: 'image/png', categories: ['sink'] },
    { role: 'site', base64: 'not base64!!', mimeType: 'image/jpeg', categories: ['sink'] },
    { role: 'wall', base64: B64, mimeType: 'image/jpeg' },
    { role: 'site', portfolio: 'luxe-01', categories: ['sink'] },
    { role: 'ref', portfolio: '../secret' },
  ]) {
    const r = await call(`/runs/${RUN}/photos`, { method: 'POST', body });
    assert.equal(r.status, 400);
    codes.push((await r.json()).code);
  }
  assert.deepEqual(codes, ['bad_categories', 'bad_image_type', 'bad_image', 'bad_role', 'bad_source', 'bad_source']);
});

test('참고 사진 — 지금 있는 AI 연출 사진(luxe · mix)을 복사한다', async () => {
  const seen = install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }) });
  const res = await call(`/runs/${RUN}/photos`, { method: 'POST', body: { role: 'ref', portfolio: 'mix-07' } });
  assert.equal(res.status, 200);
  assert.deepEqual(seen.uploads, [`gate/${RUN}/r01.jpg`]);
  assert.deepEqual(seen.patches[0].body.photos.refs[0], { key: 'r01', label: 'r01', source: 'portfolio:mix-07', path: `gate/${RUN}/r01.jpg` });
});

const POST = '55555555-5555-4555-8555-555555555555';

test('참고 사진 — 시공사례 중 직접 올린 사진만 (화면이 JPEG 로 바꿔 보낸다), 현장 사진 · AI 연출컷 게시물 · 없는 것 · JPEG 아님은 거절', async () => {
  const seen = install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }), posts: [{ id: POST, source: 'upload' }] });
  const ok = await call(`/runs/${RUN}/photos`, { method: 'POST', body: { role: 'ref', collection_id: POST, base64: B64, mimeType: 'image/jpeg', label: '책장' } });
  assert.equal(ok.status, 200);
  assert.deepEqual(seen.uploads, [`gate/${RUN}/r01.jpg`]);
  assert.deepEqual(seen.patches[0].body.photos.refs[0], { key: 'r01', label: '책장', source: `collection:${POST}`, path: `gate/${RUN}/r01.jpg` });
  assert.ok(seen.colQueries[0].includes(`id=eq.${POST}`));
  const cases = [
    [{ posts: [{ id: POST, source: 'upload' }] }, { role: 'site', collection_id: POST, base64: B64, mimeType: 'image/jpeg', categories: ['sink'] }, 'bad_source'],
    [{ posts: [{ id: POST, source: 'upload' }] }, { role: 'ref', collection_id: 'nope', base64: B64, mimeType: 'image/jpeg' }, 'bad_source'],
    [{ posts: [{ id: POST, source: 'ai_render' }] }, { role: 'ref', collection_id: POST, base64: B64, mimeType: 'image/jpeg' }, 'not_collection'],
    [{ posts: [] }, { role: 'ref', collection_id: POST, base64: B64, mimeType: 'image/jpeg' }, 'not_collection'],
    [{ posts: [{ id: POST, source: 'upload' }] }, { role: 'ref', collection_id: POST }, 'bad_image'],
    [{ posts: [{ id: POST, source: 'upload' }] }, { role: 'ref', collection_id: POST, base64: B64, mimeType: 'image/webp' }, 'bad_image_type'],
  ];
  for (const [o, body, code] of cases) {
    const s2 = install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }), ...o });
    const r = await call(`/runs/${RUN}/photos`, { method: 'POST', body });
    assert.equal(r.status, 400, code);
    assert.equal((await r.json()).code, code);
    assert.deepEqual(s2.uploads, []);
  }
});

test('시공사례 목록 — 직접 올린 사진만 묻고, 공개 사진 주소 · 품목 이름 · 올린 때만 낸다', async () => {
  const seen = install({
    admin: 'admin',
    posts: [
      { id: POST, image_url: 'https://x.supabase.co/storage/v1/object/public/collection/a.webp', place_label: '책장', title: '서재 시공', created_at: '2026-11-20T01:00:00.000Z' },
      { id: GEN, image_url: 'javascript:alert(1)', place_label: null, title: '', created_at: '2026-11-19T01:00:00.000Z' },
    ],
  });
  const j = await (await call('/collection')).json();
  assert.ok(seen.colQueries[0].includes('source=eq.upload'));
  assert.deepEqual(j.items, [{ id: POST, url: 'https://x.supabase.co/storage/v1/object/public/collection/a.webp', label: '책장', created_at: '2026-11-20T01:00:00.000Z' }]);
  assert.equal(j.next, null);
  assert.equal((await call('/collection?before=nope')).status, 400);
});

test('「AI 학습 허용」을 켠 연출컷의 방 사진만 복사한다 — 끈 것 · 관문 행 · JPEG 아닌 것은 거절', async () => {
  const gen = (extra) => [{ id: GEN, consent_training: true, options: {}, inputs: { room: { path: `${CUST}/${GEN}/room.jpg`, mime: 'image/jpeg' } }, ...extra }];
  let seen = install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }), gens: gen() });
  const ok = await call(`/runs/${RUN}/photos`, { method: 'POST', body: { role: 'site', generation_id: GEN, categories: ['wardrobe'] } });
  assert.equal(ok.status, 200);
  assert.deepEqual(seen.uploads, [`gate/${RUN}/s01.jpg`], '고객 자리가 아니라 관문 자리로 복사');
  assert.equal(seen.patches[0].body.photos.sites[0].source, `consent:${GEN}`);
  // 응답에는 출처 종류만 — 연출컷 번호는 회차 기록에만 남는다
  for (const g of [gen({ consent_training: false }), gen({ consent_training: null }), gen({ options: { gate: true } }), []]) {
    seen = install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }), gens: g });
    const r = await call(`/runs/${RUN}/photos`, { method: 'POST', body: { role: 'site', generation_id: GEN, categories: ['wardrobe'] } });
    assert.equal(r.status, 400);
    assert.equal((await r.json()).code, 'no_consent');
    assert.deepEqual(seen.uploads, []);
  }
  install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }), gens: gen(), roomMime: 'image/png' });
  assert.equal((await (await call(`/runs/${RUN}/photos`, { method: 'POST', body: { role: 'site', generation_id: GEN, categories: ['wardrobe'] } })).json()).code, 'bad_image_type');
});

test('현장 자료 사진 (DB 0107) — 버킷 site-archive 에서 관문 자리로 복사 · 이름은 사진 설명 · 현장 사진에만 · 없는 사진 · 0107 전 거절', async () => {
  const AP = '66666666-6666-4666-8666-666666666666';
  const row = [{ id: AP, path: 'p/abc.jpg', description: '주방 전경' }];
  let seen = install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }), archive: row });
  const ok = await call(`/runs/${RUN}/photos`, { method: 'POST', body: { role: 'site', archive_photo_id: AP, space: 'kitchen', categories: ['sink'] } });
  assert.equal(ok.status, 200);
  assert.deepEqual(seen.reads, ['site-archive/p/abc.jpg'], '현장 자료 버킷에서 읽는다');
  assert.deepEqual(seen.uploads, [`gate/${RUN}/s01.jpg`], '관문 자리로 복사');
  const site = seen.patches[0].body.photos.sites[0];
  assert.equal(site.source, `archive:${AP}`);
  assert.equal(site.label, '주방 전경');
  assert.equal(site.space, 'kitchen');
  for (const [o, body, code, status] of [
    [{ archive: row }, { role: 'ref', archive_photo_id: AP }, 'bad_source', 400],
    [{ archive: row }, { role: 'site', archive_photo_id: 'nope', categories: ['sink'] }, 'bad_source', 400],
    [{ archive: [] }, { role: 'site', archive_photo_id: AP, categories: ['sink'] }, 'not_archive', 400],
    [{ archiveMissing: true }, { role: 'site', archive_photo_id: AP, categories: ['sink'] }, 'db_pending', 409],
  ]) {
    seen = install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }), ...o });
    const r = await call(`/runs/${RUN}/photos`, { method: 'POST', body });
    assert.equal(r.status, status);
    assert.equal((await r.json()).code, code);
    assert.deepEqual(seen.uploads, []);
  }
});

test('동의한 연출컷 목록 — 「AI 학습 허용」 켠 것 · 관문 행 아닌 것만 묻고, 회원 번호 · 버킷 경로를 내보내지 않는다', async () => {
  const seen = install({ admin: 'admin', gens: [{ id: GEN, category: 'sink', created_at: '2026-11-20T01:00:00.000Z', inputs: { room: { path: `${CUST}/${GEN}/room.jpg`, mime: 'image/jpeg' } } }] });
  const res = await call('/consented');
  const text = await res.text();
  assert.ok(seen.genQueries[0].includes('consent_training=is.true') && seen.genQueries[0].includes('options->>gate=is.null'));
  const j = JSON.parse(text);
  assert.deepEqual(Object.keys(j.items[0]), ['id', 'category', 'created_at', 'jpeg', 'url']);
  assert.ok(j.items[0].url.includes('/object/sign/'));
  assert.ok(!text.includes('"path"') && !text.includes('user_id'));
});

// ─── 4) 조합 띄우기 ───

test('조합 띄우기 — 크레딧 · 「한 사람 한 건」 없이 관문 행을 만들고 잡을 어긋난 시각에 시작한다', async () => {
  const seen = install({ admin: 'admin' });
  const t0 = Date.now();
  const res = await call(`/runs/${RUN}/start`, {
    method: 'POST',
    body: { pairs: [{ site_key: 's01', ref_key: 'r01' }, { site_key: 's02', ref_key: 'r01' }], delay_sec: 60, spacing_sec: 30 },
    env: { GENERATE_JOB: jobs(seen) },
  });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.started.length, 2);
  assert.deepEqual(seen.rpc, [], '크레딧 차감 · 환불을 부르지 않는다');
  assert.ok(!seen.genQueries.some((q) => q.includes('status=in.')), '「한 사람 한 건」 조회를 하지 않는다');
  const gens = seen.inserts.filter((i) => i.table === 'generations').map((i) => i.row);
  assert.equal(gens.length, 2);
  assert.deepEqual(
    [gens[0].user_id, gens[0].status, gens[0].category, gens[0].credit_ref, gens[0].credit_cost, gens[0].title],
    [HQ, 'queued', 'sink', null, null, '관문 1회차 · s01 × r01']
  );
  // internal_only — 관문을 돌린 사람의 「내 연출컷」 목록 · 공유에서 빠진다
  assert.deepEqual(gens[0].options, { mode: 'fusion', gate: true, internal_only: true, gate_run: RUN, space: 'kitchen', categories: ['sink', 'island'], variants: false, gate_params: runRow().params });
  assert.deepEqual(gens[0].inputs, { room: { path: `gate/${RUN}/s01.jpg`, url: '', mime: 'image/jpeg' }, refs: [{ path: `gate/${RUN}/r01.jpg`, url: '', mime: 'image/jpeg', role: 'style' }] });
  const items = seen.inserts.filter((i) => i.table === 'items').map((i) => i.row);
  assert.deepEqual(items.map((i) => [i.run_id, i.site_key, i.ref_key, i.arm, i.generation_id]), [
    [RUN, 's01', 'r01', 'main', gens[0].id],
    [RUN, 's02', 'r01', 'main', gens[1].id],
  ]);
  // 잡 — 차감이 없어 creditRef 가 없다. 시작 시각은 60초 뒤부터 30초씩, 마감(startedAt)도 그 시각부터
  assert.deepEqual(seen.jobs.map((x) => [x.id, x.creditRef, x.options.gate]), [
    [gens[0].id, null, true],
    [gens[1].id, null, true],
  ]);
  assert.ok(seen.jobs[0].startAt >= t0 + 60_000 && seen.jobs[0].startAt < t0 + 70_000);
  assert.equal(seen.jobs[1].startAt - seen.jobs[0].startAt >= 29_000, true);
  assert.equal(seen.jobs[0].startedAt, seen.jobs[0].startAt);
});

test('같은 조합은 두 번 띄우지 않는다 · 한 번에 10개까지 · 없는 사진 · 끝낸 회차 · 흔들림 회차는 거절', async () => {
  let seen = install({ admin: 'admin', items: [{ id: ITEM, site_key: 's01', ref_key: 'r01', arm: 'main', generation_id: GEN }] });
  const again = await (await call(`/runs/${RUN}/start`, { method: 'POST', body: { pairs: [{ site_key: 's01', ref_key: 'r01' }] }, env: { GENERATE_JOB: jobs(seen) } })).json();
  assert.deepEqual(again.started, [{ item_id: ITEM, generation_id: GEN, site_key: 's01', ref_key: 'r01', arm: 'main', existed: true }]);
  assert.deepEqual([seen.inserts.length, seen.jobs.length], [0, 0]);

  seen = install({ admin: 'admin' });
  const many = Array.from({ length: GATE_MAX_PAIRS + 1 }, () => ({ site_key: 's01', ref_key: 'r01' }));
  const codes = [];
  for (const body of [{ pairs: many }, { pairs: [] }, { pairs: [{ site_key: 's09', ref_key: 'r01' }] }, { pairs: [{ site_key: 's01', ref_key: 'r01', arm: 'BAD ARM' }] }]) {
    const r = await call(`/runs/${RUN}/start`, { method: 'POST', body, env: { GENERATE_JOB: jobs(seen) } });
    assert.equal(r.status, 400);
    codes.push((await r.json()).code);
  }
  assert.deepEqual(codes, ['bad_pairs', 'bad_pairs', 'bad_pair', 'bad_pair']);
  install({ admin: 'admin', run: runRow({ closed_at: '2026-12-03T00:00:00Z' }) });
  assert.equal((await (await call(`/runs/${RUN}/start`, { method: 'POST', body: { pairs: [{ site_key: 's01', ref_key: 'r01' }] } })).json()).code, 'run_closed');
  install({ admin: 'admin', run: runRow({ kind: 'spread' }) });
  assert.equal((await (await call(`/runs/${RUN}/start`, { method: 'POST', body: { pairs: [{ site_key: 's01', ref_key: 'r01' }] } })).json()).code, 'bad_kind');
});

// ─── 4-2) 2-가 — 품목 정하기 · 설치 계획 (2026-12-04 대표님 「품목은 현장 쪽에서」) ───

test('품목 정하기 — 사진 한 장에 품목 한 가지 (그림 잡은 이 한 가지만 그린다), 모르는 품목 · 없는 사진 · 끝낸 회차는 거절', async () => {
  const seen = install({ admin: 'admin' });
  const res = await call(`/runs/${RUN}/sites/s01`, { method: 'POST', body: { item: 'fridge' } });
  assert.equal(res.status, 200);
  const site = seen.patches[0].body.photos.sites.find((s) => s.key === 's01');
  assert.deepEqual([site.item, site.categories], ['fridge', ['fridge']]);
  const codes = [];
  for (const [path, body, o] of [
    ['/sites/s01', { item: 'sofa' }, {}],
    ['/sites/s09', { item: 'sink' }, {}],
    ['/sites/s01', { item: 'sink' }, { run: runRow({ closed_at: '2026-12-03T00:00:00Z' }) }],
  ]) {
    install({ admin: 'admin', ...o });
    codes.push((await (await call(`/runs/${RUN}${path}`, { method: 'POST', body })).json()).code);
  }
  assert.deepEqual(codes, ['bad_item', 'bad_key', 'run_closed']);
});

test('품목 정하기 — TV장은 계획 품목이지만 그림 품목이 아니라 categories 는 그대로 둔다', async () => {
  const seen = install({ admin: 'admin' });
  await call(`/runs/${RUN}/sites/s01`, { method: 'POST', body: { item: 'tv' } });
  const site = seen.patches[0].body.photos.sites.find((s) => s.key === 's01');
  assert.deepEqual([site.item, site.categories], ['tv', ['sink', 'island']]);
});

test('계획 — 세탁실 수납장은 구성 차례를 무작위로 주고 적어 둔다, 고른 구성은 차례 안의 것만', async () => {
  const site = { ...SITE, space: 'laundry', item: 'storage', categories: ['storage'] };
  const answer = { ...PLAN_ANSWER([[20, 20], [200, 20], [200, 290], [20, 290]]), composition: 'above_tall' };
  const seen = install({ admin: 'admin', realJpeg: true, run: runRow({ photos: { sites: [site], refs: [REF] } }), claude: [PLAN_FP, answer] });
  await call(`/runs/${RUN}/plan`, { method: 'POST', body: { site_key: 's01' } });
  const entry = seen.patches[0].body.result.plans.s01;
  assert.deepEqual([...entry.order].sort(), ['above', 'above_tall', 'base', 'tall']);
  assert.equal(entry.plan.composition, 'above_tall');
  const prompt = seen.claude[1].messages[0].content.find((c) => c.type === 'text').text;
  assert.match(prompt, new RegExp('1\\. "' + entry.order[0] + '"'));
});

const PLAN_FP = { openings: [{ id: 'w1', kind: 'window', wall: 'target', flag: 'visible', label: 'window', quad: [[240, 60], [320, 60], [320, 150], [240, 150]] }], corners: [], camera: 'center', cover: [] };
const PLAN_ANSWER = (zone) => ({ existing: [], keep: [], mode: 'new', replace_id: '', wall: 'back', zone: [{ name: 'tall', outline: zone }], composition: '', fits: true, fit_code: 'ok', reason: 'Free wall left of the window.' });

test('계획 — 지문을 먼저 읽고 그 창 · 문을 주고 자리를 묻는다, 덮는지는 코드가 재서 회차 결과에 적는다 (그림 없음)', async () => {
  const site = { ...SITE, item: 'wardrobe', categories: ['wardrobe'] };
  const seen = install({ admin: 'admin', realJpeg: true, run: runRow({ photos: { sites: [site], refs: [REF] }, result: { plan_verdicts: { s01: { verdict: 'bad' } } } }), claude: [PLAN_FP, PLAN_ANSWER([[20, 20], [200, 20], [200, 290], [20, 290]])] });
  const res = await call(`/runs/${RUN}/plan`, { method: 'POST', body: { site_key: 's01' } });
  assert.equal(res.status, 200);
  assert.equal(seen.claude.length, 2);
  assert.equal(seen.claude[0].model, 'claude-fable-5-2', '회차가 얼린 구조 모델');
  const second = seen.claude[1].messages[0].content.find((c) => c.type === 'text').text;
  assert.match(second, /w1: window on the main wall/, '찾은 창을 주고 자리를 묻는다');
  assert.match(second, /붙박이장/);
  assert.equal(seen.inserts.length, 0, '그림 잡을 만들지 않는다');
  const result = seen.patches[0].body.result;
  const entry = result.plans.s01;
  assert.deepEqual([entry.v, entry.item, entry.check.verdict], [FUSION_PLAN_VERSION, 'wardrobe', 'ok']);
  assert.equal(entry.plan.zone.length, 1);
  assert.deepEqual(result.plan_verdicts, {}, '계획을 다시 세우면 앞 판정은 지운다');

  // 자리가 창을 덮으면 blocked
  const seen2 = install({ admin: 'admin', realJpeg: true, run: runRow({ photos: { sites: [site], refs: [REF] } }), claude: [PLAN_FP, PLAN_ANSWER([[20, 20], [380, 20], [380, 290], [20, 290]])] });
  await call(`/runs/${RUN}/plan`, { method: 'POST', body: { site_key: 's01' } });
  const blocked = seen2.patches[0].body.result.plans.s01.check;
  assert.deepEqual([blocked.verdict, blocked.on_openings.map((o) => o.id)], ['blocked', ['w1']]);

  // Claude 가 막히면 (크레딧 등) 그 사유를 적고 200 — 화면이 다음 사진으로 간다
  const seen3 = install({ admin: 'admin', realJpeg: true, run: runRow({ photos: { sites: [site], refs: [REF] } }), claude: ['error'] });
  assert.equal((await call(`/runs/${RUN}/plan`, { method: 'POST', body: { site_key: 's01' } })).status, 200);
  assert.match(seen3.patches[0].body.result.plans.s01.error, /credit balance/);
});

test('계획 — 품목이 정해지지 않은 사진 · 흔들림 회차 · 없는 사진은 거절', async () => {
  const codes = [];
  for (const o of [
    { run: runRow({ photos: { sites: [{ ...SITE, categories: [] }], refs: [] } }), body: { site_key: 's01' } },
    { run: runRow({ kind: 'spread' }), body: { site_key: 's01' } },
    { body: { site_key: 's09' } },
  ]) {
    install({ admin: 'admin', realJpeg: true, ...o });
    codes.push((await (await call(`/runs/${RUN}/plan`, { method: 'POST', body: o.body })).json()).code);
  }
  assert.deepEqual(codes, ['no_item', 'bad_kind', 'bad_key']);
});

test('계획 판정 — ○ · × · 메모 · 지우기, 계획이 없으면 거절', async () => {
  const withPlan = runRow({ result: { plans: { s01: { item: 'sink' } } } });
  let seen = install({ admin: 'admin', run: withPlan });
  await call(`/runs/${RUN}/plan-verdict`, { method: 'POST', body: { site_key: 's01', verdict: 'bad', memo: ' 냉장고 자리 ' } });
  const v = seen.patches[0].body.result.plan_verdicts.s01;
  assert.deepEqual([v.verdict, v.memo, v.by], ['bad', '냉장고 자리', HQ]);
  assert.deepEqual(seen.patches[0].body.result.plans, { s01: { item: 'sink' } }, '계획은 그대로');
  seen = install({ admin: 'admin', run: runRow({ result: { plans: { s01: { item: 'sink' } }, plan_verdicts: { s01: { verdict: 'ok' } } } }) });
  await call(`/runs/${RUN}/plan-verdict`, { method: 'POST', body: { site_key: 's01', verdict: null } });
  assert.deepEqual(seen.patches[0].body.result.plan_verdicts, {});
  install({ admin: 'admin' });
  assert.equal((await (await call(`/runs/${RUN}/plan-verdict`, { method: 'POST', body: { site_key: 's01', verdict: 'ok' } })).json()).code, 'no_plan');
  install({ admin: 'admin', run: withPlan });
  assert.equal((await (await call(`/runs/${RUN}/plan-verdict`, { method: 'POST', body: { site_key: 's01', verdict: 'maybe' } })).json()).code, 'bad_verdict');
});

// ─── 5) 판정 ───

test('판정 — ok · bad(사유 · 메모) · 지우기, 사유는 bad 일 때만, 끝낸 회차는 받지 않는다', async () => {
  let seen = install({ admin: 'admin', items: [{ id: ITEM }] });
  await call(`/items/${ITEM}`, { method: 'POST', body: { verdict: 'bad', reason: 'opening', memo: ' 창이 왼쪽으로 ' } });
  let p = seen.patches[0].body;
  assert.deepEqual([p.verdict, p.reason, p.memo, p.judged_by], ['bad', 'opening', '창이 왼쪽으로', HQ]);
  assert.ok(Date.parse(p.judged_at) > 0);

  seen = install({ admin: 'admin', items: [{ id: ITEM }] });
  await call(`/items/${ITEM}`, { method: 'POST', body: { verdict: 'ok', reason: 'wall', memo: '좋음' } });
  p = seen.patches[0].body;
  assert.deepEqual([p.verdict, p.reason, p.memo], ['ok', null, '좋음'], 'ok 에는 사유를 남기지 않는다');

  seen = install({ admin: 'admin', items: [{ id: ITEM }] });
  await call(`/items/${ITEM}`, { method: 'POST', body: { verdict: null } });
  assert.deepEqual(seen.patches[0].body, { verdict: null, reason: null, memo: null, judged_by: null, judged_at: null });

  install({ admin: 'admin', items: [{ id: ITEM }] });
  assert.equal((await call(`/items/${ITEM}`, { method: 'POST', body: { verdict: 'maybe' } })).status, 400);
  assert.equal((await call(`/items/${ITEM}`, { method: 'POST', body: { verdict: 'bad', reason: 'ugly' } })).status, 400);
  install({ admin: 'admin', items: [{ id: ITEM }], run: runRow({ closed_at: '2026-12-03T00:00:00Z' }) });
  assert.equal((await (await call(`/items/${ITEM}`, { method: 'POST', body: { verdict: 'ok' } })).json()).code, 'run_closed');
});

// ─── 6) 회차 한 건 ───

test('회차 한 건 — 통과율 · 그림이 안 나온 건 · 사진별 집계, 회원 번호 · 버킷 경로가 응답에 없다', async () => {
  const base = { slot: 'base', label: '싱크대 · 1안', path: `${HQ}/${GEN}/a2.jpg`, passed: true, draws: 2, structure: { verdict: 'pass', issues: [] }, attempts: [{ n: 1, path: `${HQ}/${GEN}/a1.jpg`, verdict: 'fail', codes: ['moved'] }, { n: 2, path: `${HQ}/${GEN}/a2.jpg`, verdict: 'pass', codes: [] }] };
  const GEN2 = '33333333-3333-4333-8333-333333333333';
  install({
    admin: 'admin',
    items: [
      { id: ITEM, run_id: RUN, site_key: 's01', ref_key: 'r01', arm: 'main', generation_id: GEN, verdict: 'ok', reason: null, memo: null, judged_at: 't' },
      { id: 'i2', run_id: RUN, site_key: 's02', ref_key: 'r01', arm: 'main', generation_id: GEN2, verdict: null, reason: null, memo: null, judged_at: null },
    ],
    gens: [
      { id: GEN, status: 'done', progress: 100, step_label: '완료', error: null, category: 'sink', images: [base], wall_analysis: { site: 'finished', fusion: { style: { fronts: 'matte white' }, category_from: 'reference' } }, elapsed_ms: 90000 },
      { id: GEN2, status: 'failed', progress: 30, step_label: '생성 실패', error: 'x', category: 'sink', images: [], wall_analysis: null, elapsed_ms: null },
    ],
  });
  const res = await call(`/runs/${RUN}`);
  const text = await res.text();
  const j = JSON.parse(text);
  assert.deepEqual(j.summary, { total: 2, finished: 2, no_result: 1, judged: 1, ok: 1, bad: 0, per_site: { s01: { total: 1, ok: 1, bad: 0 }, s02: { total: 1, ok: 0, bad: 0 } } });
  const g = j.items[0].generation;
  assert.deepEqual(g.auto, { passed: true, verdict: 'pass', issues: [], rules: [], draws: 2, warns: [], cover: [], guidance: null });
  assert.deepEqual(g.attempts.map((a) => [a.n, a.verdict, a.codes]), [[1, 'fail', ['moved']], [2, 'pass', []]]);
  assert.ok(g.images[0].url.includes('/object/sign/') && g.attempts[0].url.includes('/object/sign/'));
  assert.deepEqual(j.photos.sites[0], { key: 's01', label: '주방 1', space: 'kitchen', categories: ['sink', 'island'], item: null, request: null, source: 'upload', url: `${SB}/storage/v1/object/sign/generations/gate/${RUN}/s01.jpg?token=t` });
  assert.ok(!text.includes('"path"'), '버킷 경로 칸 없음');
  assert.ok(!text.includes('user_id') && !text.includes('judged_by'));
});

// ─── 끝내기 · 지우기 ───

test('회차 지우기 — 끝낸 회차만, 관문 연출컷 · 그림 · 복사해 둔 사진을 같이 지운다 (다른 회차가 쓰는 사진은 남긴다)', async () => {
  install({ admin: 'admin' });
  assert.equal((await (await call(`/runs/${RUN}`, { method: 'DELETE' })).json()).code, 'run_open');
  const seen = install({
    admin: 'admin',
    run: runRow({ closed_at: '2026-12-03T00:00:00Z' }),
    items: [{ generation_id: GEN }],
    gens: [{ id: GEN, status: 'done', options: { gate: true }, images: [{ slot: 'base', path: `${HQ}/${GEN}/a1.jpg`, attempts: [{ n: 1, path: `${HQ}/${GEN}/a1.jpg` }] }, { slot: 'v1', path: `${HQ}/${GEN}/v1.jpg` }] }],
    otherRuns: [{ photos: { sites: [{ key: 's02', path: `gate/${RUN}/s02.jpg` }], refs: [] } }],
  });
  const j = await (await call(`/runs/${RUN}`, { method: 'DELETE' })).json();
  assert.equal(j.deleted, true);
  assert.deepEqual(seen.deletes, [GEN, 'run']);
  assert.deepEqual(seen.removed.sort(), [`${HQ}/${GEN}/a1.jpg`, `${HQ}/${GEN}/v1.jpg`, `gate/${RUN}/r01.jpg`, `gate/${RUN}/s01.jpg`].sort(), '다른 회차가 쓰는 s02 는 남긴다');
  // 도는 조합이 있으면 못 지운다
  install({ admin: 'admin', run: runRow({ closed_at: 'x' }), items: [{ generation_id: GEN }], gens: [{ id: GEN, status: 'rendering', options: { gate: true }, images: [] }] });
  assert.equal((await (await call(`/runs/${RUN}`, { method: 'DELETE' })).json()).code, 'run_busy');
});

// ─── 7) 관문 연출컷 보호 ───

test('관문 연출컷은 고객용 삭제 · 다시 생성 · 본사 시공사례 고르기에서 빠진다', async () => {
  const row = { id: GEN, user_id: HQ, status: 'done', category: 'sink', options: { mode: 'fusion', gate: true }, inputs: { room: { path: `gate/${RUN}/s01.jpg` } }, images: [{ slot: 'base', path: `${HQ}/${GEN}/a1.jpg` }], created_at: '2026-12-02T01:00:00Z' };
  const seen = install({ admin: 'admin', gens: [row] });
  const del = await worker.fetch(new Request(`https://api.test/api/generate/${GEN}`, { method: 'DELETE', headers: { Authorization: 'Bearer tok' } }), { ...ENV });
  assert.equal(del.status, 409);
  assert.equal((await del.json()).code, 'gate_row');
  assert.deepEqual([seen.deletes, seen.removed], [[], []], '사진 세트가 지워지지 않는다');

  const regen = await worker.fetch(
    new Request('https://api.test/api/generate', { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, body: JSON.stringify({ parent_id: GEN }) }),
    { ...ENV }
  );
  assert.equal(regen.status, 400);
  assert.equal((await regen.json()).code, 'gate_row');
  assert.deepEqual(seen.rpc, [], '차감 전에 거절');

  assert.equal(pickable(row), false);
  assert.equal(pickable({ ...row, options: {} }), true);
});

test('cleanGateParams — 모르는 모델은 기본 모델, 범위 밖 온도 · 오차는 버린다', () => {
  assert.equal(cleanGateParams({ structure_model: 'gpt-x' }, ENV).structure_model, 'claude-fable-5-2');
  assert.equal('temperature' in cleanGateParams({ temperature: 3 }, ENV), false);
  assert.deepEqual(cleanGateParams({ tol: { move: 0, wall: 2, frame: 0.1 } }, ENV).tol, { ...STRUCTURE_TOL, frame: 0.1 });
  assert.equal(cleanGateParams(null, { ...ENV, GUIDE_MODEL: 'claude-haiku-5-5' }).image_model, 'gemini-3-pro-image');
});

// ─── 창문 규칙 (2026-12-02 대표님) — 현장 사진에 고객 요청 글을 달아 가리는 갈래를 돌려 본다 ───

test('현장 사진의 요청 글 — 실서비스와 같은 다듬기로 사진에 달고, 조합을 띄우면 options.customer_request 로 간다', async () => {
  let seen = install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }) });
  const up = await call(`/runs/${RUN}/photos`, {
    method: 'POST',
    body: { role: 'site', base64: B64, mimeType: 'image/jpeg', space: 'dressroom', categories: ['wardrobe'], request: '창문을 가리고\n"벽 전체"로' },
  });
  assert.equal(up.status, 200);
  assert.equal(seen.patches[0].body.photos.sites[0].request, "창문을 가리고 / '벽 전체'로");
  // 글이 없거나 비면 칸을 달지 않는다
  seen = install({ admin: 'admin', run: runRow({ photos: { sites: [], refs: [] } }) });
  await call(`/runs/${RUN}/photos`, { method: 'POST', body: { role: 'site', base64: B64, mimeType: 'image/jpeg', categories: ['wardrobe'], request: '   ' } });
  assert.ok(!('request' in seen.patches[0].body.photos.sites[0]));

  seen = install({ admin: 'admin', run: runRow({ photos: { sites: [{ ...SITE, request: '창문을 가려 주세요' }, { ...SITE, key: 's02', path: `gate/${RUN}/s02.jpg` }], refs: [REF] } }) });
  const res = await call(`/runs/${RUN}/start`, {
    method: 'POST',
    body: { pairs: [{ site_key: 's01', ref_key: 'r01' }, { site_key: 's02', ref_key: 'r01' }] },
    env: { GENERATE_JOB: jobs(seen) },
  });
  assert.equal(res.status, 200);
  const gens = seen.inserts.filter((i) => i.table === 'generations').map((i) => i.row);
  assert.equal(gens[0].options.customer_request, '창문을 가려 주세요');
  assert.ok(!('customer_request' in gens[1].options));
  // 회차 한 건 — 사진마다 요청 글을 같이 보인다
  seen = install({ admin: 'admin', run: runRow({ photos: { sites: [{ ...SITE, request: '창문을 가려 주세요' }], refs: [REF] } }) });
  const one = await (await call(`/runs/${RUN}`)).json();
  assert.equal(one.photos.sites[0].request, '창문을 가려 주세요');
});

test('회차 한 건 — 자동 검수에 알림 · 가리기로 읽은 창 · 고객 안내를 같이 싣는다', async () => {
  const guidance = { v: 1, code: 'openings', cause: '결과에서 창문이나 문의 자리 · 크기가 원본과 달라졌습니다.', actions: [{ key: 'step_back', text: '물러나서' }], message: 'm' };
  const base = {
    slot: 'base',
    path: `${HQ}/g1/a1.jpg`,
    passed: false,
    draws: 3,
    guidance,
    structure: { verdict: 'fail', issues: [{ code: 'moved', id: 'w1' }], warns: [{ code: 'covered_ok', id: 'w2', kind: 'window', wall: 'target' }] },
  };
  install({
    admin: 'admin',
    items: [{ id: 'i1', run_id: RUN, site_key: 's01', ref_key: 'r01', arm: 'main', generation_id: 'g1', verdict: null }],
    gens: [{ id: 'g1', status: 'done', images: [base], wall_analysis: { fusion: { cover: ['w2'], style: { fronts: 'white' } } } }],
  });
  const one = await (await call(`/runs/${RUN}`)).json();
  const auto = one.items[0].generation.auto;
  assert.deepEqual([auto.cover, auto.warns.map((w) => w.code), auto.guidance.code], [['w2'], ['covered_ok'], 'openings']);
});

// ─── 2-나 — 계획대로 그리기 ───

const BOX = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const PLAN_ENTRY = (item, extra = {}) => ({
  v: FUSION_PLAN_VERSION,
  item,
  fingerprint: { v: 1, openings: [], corners: [], camera: 'center' },
  plan: { existing: [], keep: [], mode: 'new', replace_id: null, wall: 'back', zone: [{ name: 'run', poly: BOX(0.1, 0.3, 0.6, 0.8) }], fits: true, fit_code: 'ok', composition: item === 'tv' ? 'low' : null, reason: 'r' },
  check: { verdict: 'ok', code: 'ok', on_openings: [], kept: [], zone_area: 0.25 },
  ...extra,
});
const REF_STYLE_ANSWER = { category: 'none', fronts: 'matte warm white', accent: '', worktop: '', nearest_finish: 'none', seen_other: [], lighting: 'soft' };

test('2-나 — 대표님 ○ 받은 계획이 있는 사진은 계획을 싣고, 참고 사진 색은 회차에 한 번만 읽어 둔다 · TV장은 행 품목만 사진 후보로', async () => {
  const run = runRow({
    photos: { sites: [SITE, { ...SITE, key: 's02', space: 'living', categories: ['storage', 'study'], item: 'tv', path: `gate/${RUN}/s02.jpg` }], refs: [REF] },
    result: {
      plans: { s01: PLAN_ENTRY('sink'), s02: PLAN_ENTRY('tv') },
      plan_verdicts: { s01: { verdict: 'ok', memo: null }, s02: { verdict: 'ok', memo: null } },
    },
  });
  const seen = install({ admin: 'admin', run, realJpeg: true, claude: [REF_STYLE_ANSWER] });
  const res = await call(`/runs/${RUN}/start`, {
    method: 'POST',
    body: { pairs: [{ site_key: 's01', ref_key: 'r01' }, { site_key: 's02', ref_key: 'r01' }], variants: true },
    env: { GENERATE_JOB: jobs(seen) },
  });
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(seen.claude.length, 1, '같은 참고 사진은 한 번만 읽는다');
  const cachePatch = seen.patches.find((p) => p.table === 'runs' && p.body.result && p.body.result.ref_styles);
  assert.equal(cachePatch.body.result.ref_styles.r01.fronts, 'matte warm white');
  assert.ok(cachePatch.body.result.plans.s01, '회차 결과의 다른 칸은 그대로');
  const gens = seen.inserts.filter((i) => i.table === 'generations').map((i) => i.row);
  assert.deepEqual(gens.map((g) => g.category), ['sink', 'storage']);
  for (const g of gens) {
    assert.equal(g.options.variants, false, '계획대로 그리는 행은 1안만');
    assert.equal(g.options.ref_style.fronts, 'matte warm white');
    assert.ok(g.options.plan.zone.length);
  }
  assert.deepEqual([gens[0].options.plan.item, gens[1].options.plan.item, gens[1].options.plan.composition, gens[1].options.plan.space], ['sink', 'tv', 'low', 'living']);
});

test('2-나 — 계획은 있는데 ○ 가 아니면 · 안내로 끝난 계획이면 아무것도 띄우지 않는다', async () => {
  let seen = install({ admin: 'admin', run: runRow({ result: { plans: { s01: PLAN_ENTRY('sink') }, plan_verdicts: { s01: { verdict: 'bad' } } } }) });
  let res = await call(`/runs/${RUN}/start`, { method: 'POST', body: { pairs: [{ site_key: 's02', ref_key: 'r01' }, { site_key: 's01', ref_key: 'r01' }] }, env: { GENERATE_JOB: jobs(seen) } });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'plan_not_ok');
  assert.equal(seen.inserts.length, 0, '앞 조합도 띄우지 않는다');
  seen = install({ admin: 'admin', run: runRow({ result: { plans: { s01: PLAN_ENTRY('storage', { check: { verdict: 'no_fit', code: 'no_floor_space' } }) }, plan_verdicts: { s01: { verdict: 'ok' } } } }) });
  res = await call(`/runs/${RUN}/start`, { method: 'POST', body: { pairs: [{ site_key: 's01', ref_key: 'r01' }] }, env: { GENERATE_JOB: jobs(seen) } });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'plan_no_fit');
});

test('2-나 — retry_failed 면 실패한 관문 조합만 다시 띄운다 (옛 행 · 날 그림은 지우고 판정은 비운다), 아니면 그대로', async () => {
  const items = [{ id: ITEM, site_key: 's01', ref_key: 'r01', arm: 'main', generation_id: GEN }];
  let seen = install({ admin: 'admin', items, gens: [{ id: GEN, status: 'failed', user_id: HQ, options: { gate: true } }] });
  let res = await call(`/runs/${RUN}/start`, { method: 'POST', body: { pairs: [{ site_key: 's01', ref_key: 'r01' }] }, env: { GENERATE_JOB: jobs(seen) } });
  assert.equal((await res.json()).started[0].existed, true, '묻지 않으면 다시 띄우지 않는다');
  assert.equal(seen.jobs.length, 0);

  res = await call(`/runs/${RUN}/start`, { method: 'POST', body: { pairs: [{ site_key: 's01', ref_key: 'r01' }], retry_failed: true }, env: { GENERATE_JOB: jobs(seen) } });
  assert.equal(res.status, 200);
  assert.equal(seen.jobs.length, 1);
  assert.deepEqual(seen.deletes, [GEN]);
  assert.ok(seen.removed.includes(`${HQ}/${GEN}/a1-raw.jpg`));
  const patch = seen.patches.find((p) => p.table === 'items');
  assert.equal(patch.body.verdict, null);
  assert.notEqual(patch.body.generation_id, GEN);

  // 끝난(done) 조합은 retry_failed 여도 그대로
  seen = install({ admin: 'admin', items, gens: [{ id: GEN, status: 'done', user_id: HQ, options: { gate: true } }] });
  res = await call(`/runs/${RUN}/start`, { method: 'POST', body: { pairs: [{ site_key: 's01', ref_key: 'r01' }], retry_failed: true }, env: { GENERATE_JOB: jobs(seen) } });
  assert.equal((await res.json()).started[0].existed, true);
  assert.equal(seen.jobs.length, 0);
});

test('정리가 지운 동의 사본(withdrawn) — 구조 읽기 · 계획 · 조합 띄우기는 거절하고, 회차 한 건은 사진 없이 withdrawn 만 싣는다 (2026-12-10)', async () => {
  const GONE = { key: 's01', label: '주방 1', source: `consent:${GEN}`, categories: ['sink'], item: 'sink', space: 'kitchen', withdrawn: 'no_consent', withdrawn_at: '2026-12-10T18:30:00.000Z' };
  const run = runRow({ photos: { sites: [GONE, { ...SITE, key: 's02', path: `gate/${RUN}/s02.jpg` }], refs: [REF] } });
  const codes = [];
  for (const [path, body, extra] of [
    ['spread', { site_key: 's01' }, { run: runRow({ kind: 'spread', photos: run.photos }) }],
    ['plan', { site_key: 's01' }, {}],
    ['start', { pairs: [{ site_key: 's02', ref_key: 'r01' }, { site_key: 's01', ref_key: 'r01' }] }, {}],
  ]) {
    const seen = install({ admin: 'admin', realJpeg: true, run, ...extra });
    const r = await call(`/runs/${RUN}/${path}`, { method: 'POST', body, env: { GENERATE_JOB: jobs(seen) } });
    assert.equal(r.status, 400);
    codes.push((await r.json()).code);
    // 하나라도 지운 사진이면 아무 조합도 띄우지 않는다 · 사진을 읽지 않는다
    assert.deepEqual([seen.inserts.length, seen.jobs.length, seen.reads.length, seen.claude.length], [0, 0, 0, 0]);
  }
  assert.deepEqual(codes, ['photo_withdrawn', 'photo_withdrawn', 'photo_withdrawn']);

  install({ admin: 'admin', run });
  const j = await (await call(`/runs/${RUN}`)).json();
  assert.deepEqual(j.photos.sites[0], { key: 's01', label: '주방 1', space: 'kitchen', categories: ['sink'], item: 'sink', request: null, source: 'consent', url: null, withdrawn: true });
  assert.equal(j.photos.sites[1].withdrawn, undefined);
});

/**
 * 연출컷을 프로젝트 상담 단계 사진으로 잇기 (src/project-renders.js)
 *   POST /company/projects/:id/renders   본문 { generation_id }
 * 2026-12-07 대표님 「C · D › D2 프로젝트로 잇기」 · 상위 결정 ① (화소 검사 없이 5MB · JPEG/PNG 만).
 *
 * 고정하는 것
 *   1) 내 연출컷의 완성 컷 모두 + 방 사진이 내 업체 프로젝트의 상담 단계 사진으로 들어간다.
 *      형식은 바이트 머리로 정한다(확장자 · Content-Type 을 믿지 않는다). 화소는 보지 않는다
 *   2) 남의 연출컷 · 없는 연출컷은 같은 404. 다른 업체 · 휴지통 · 없는 프로젝트는 404. 등급 밖은 403 not_project_company
 *   3) 두 번 이으면 두 번째는 모두 exists. 지운 사진은 다시 넣는다
 *   4) 단계 한도(STAGE_UPLOADS_MAX)까지만 넣고 남은 수를 skipped.limit 으로 알린다
 *   5) 한 장이 안 돼도(읽기 실패 · 5MB 초과 · JPEG/PNG 아님 · 넣기 실패) 나머지는 들어간다 — 까닭은 items[].result
 *   6) 응답에 버킷 경로 · 서명 주소 · 고객 이름이 없다. 일지 render_attached 는 넣은 장수만
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { clearLiveCache } from '../src/project-live.js';
import { FILES_BUCKET, STAGE_UPLOADS_MAX } from '../src/company-project-files.js';
import { PHOTO_MAX_BYTES, PHOTO_MAX_PIXELS } from '../src/ledger/checks.js';
import { RENDER_SKIPS, imageMimeOf, renderItems, renderNote } from '../src/project-renders.js';
import { EVENT_LABEL, eventKind } from '../src/project-history.js';
import { HISTORY_LABEL } from '../src/company-project.js';
import { createFake, callWorker, objectsOf } from './helpers/distribution-fake.js';

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
  clearLiveCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const gid = (n) => `9e000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (d, h = 0) => `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`;
const NOW = Date.parse(at(7, 3));

const A = cid(1);
const B = cid(2);
const FREE = cid(3);
const STOPPED = cid(4);
const OWNER_A = uid(11);
const STAFF_A = uid(13);
const OWNER_B = uid(21);
const OWNER_FREE = uid(31);
const OWNER_STOPPED = uid(41);
const NOBODY = uid(90);
const P1 = rid(11);
const P_TRASH = rid(12);
const PB = rid(15);
const G1 = gid(1);
const G_OTHER = gid(2);
const G_EMPTY = gid(3);
const GEN_BUCKET = 'generations';

/** JPEG 머리 (FF D8 FF) — 크기 정보는 없다 */
function jpeg(size = 64) {
  const u8 = new Uint8Array(size);
  u8.set([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
  return u8;
}
/** PNG 머리 — 가로 · 세로를 적는다 */
function png(w = 4, h = 3) {
  const u8 = new Uint8Array(33);
  u8.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(u8.buffer);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return u8;
}
/** WebP 머리 (RIFF … WEBP) */
function webp() {
  const u8 = new Uint8Array(32);
  u8.set([0x52, 0x49, 0x46, 0x46, 24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
  return u8;
}

const pathOf = (owner, gen, name) => `${owner}/${gen}/${name}`;

/** 연출컷 한 줄 — 칸 base · v1 · v2 + 방 사진 */
const generation = (id, owner, { slots = ['base', 'v1', 'v2'], room = true } = {}) => ({
  id,
  user_id: owner,
  category: 'sink',
  status: 'done',
  images: slots.map((slot) => ({ slot, label: slot, path: pathOf(owner, id, `${slot}.png`), url: '' })),
  inputs: room ? { room: { path: pathOf(owner, id, 'room.jpg'), url: '', mime: 'image/jpeg' } } : {},
});

/** 버킷에 든 그림 — 확장자와 바이트를 일부러 어긋나게 둔다 (base.png 가 실제로는 JPEG) */
const objectsFor = (owner, id, over = {}) => ({
  [`${GEN_BUCKET}/${pathOf(owner, id, 'base.png')}`]: { bytes: jpeg(), type: 'image/png' },
  // 2K 컷 — 올리기 길의 화소 한도를 넘는다
  [`${GEN_BUCKET}/${pathOf(owner, id, 'v1.png')}`]: { bytes: png(2752, 1536), type: 'image/png' },
  [`${GEN_BUCKET}/${pathOf(owner, id, 'v2.png')}`]: { bytes: png(), type: 'application/octet-stream' },
  [`${GEN_BUCKET}/${pathOf(owner, id, 'room.jpg')}`]: { bytes: jpeg(), type: 'image/jpeg' },
  ...over,
});

function tables({ files = [], generations = [generation(G1, STAFF_A)] } = {}) {
  return {
    companies: [
      { id: A, kind: 'partner', name: '가나 팩토리', plan: 'agent', status: 'active' },
      { id: B, kind: 'partner', name: '다라 가구', plan: 'expert', status: 'active' },
      { id: FREE, kind: 'partner', name: '등급 없는 업체', plan: null, status: 'active' },
      { id: STOPPED, kind: 'partner', name: '멈춘 업체', plan: 'agent', status: 'suspended' },
    ],
    company_members: [
      { company_id: A, user_id: OWNER_A, role: 'owner', status: 'active' },
      { company_id: A, user_id: STAFF_A, role: 'staff', status: 'active' },
      { company_id: B, user_id: OWNER_B, role: 'owner', status: 'active' },
      { company_id: FREE, user_id: OWNER_FREE, role: 'owner', status: 'active' },
      { company_id: STOPPED, user_id: OWNER_STOPPED, role: 'owner', status: 'active' },
    ],
    profiles: [],
    customers: [{ id: rid(71), company_id: A, name: '김고객', phone: '010-0000-0000' }],
    projects: [
      { id: P1, company_id: A, customer_id: rid(71), title: '예시 주방', status: 'active', created_at: at(2), trashed_at: null },
      { id: P_TRASH, company_id: A, customer_id: null, title: '지운 프로젝트', status: 'active', created_at: at(2), trashed_at: at(5) },
      { id: PB, company_id: B, customer_id: null, title: '남의 프로젝트', status: 'active', created_at: at(2), trashed_at: null },
    ],
    generations: [...generations, generation(G_OTHER, OWNER_B), { ...generation(G_EMPTY, STAFF_A, { slots: [] }), status: 'failed' }],
    ...(files ? { project_files: files } : {}),
  };
}

const make = ({ objects, buckets = [FILES_BUCKET, GEN_BUCKET], before = null, ...opts } = {}) =>
  createFake({
    tables: tables(opts),
    nowMs: NOW,
    buckets,
    before,
    objects: objects || { ...objectsFor(STAFF_A, G1), ...objectsFor(OWNER_B, G_OTHER) },
  });
const attach = (fake, token, { id = P1, generation_id = G1, body } = {}) =>
  callWorker(worker, fake, `/company/projects/${id}/renders`, token, { method: 'POST', body: body === undefined ? { generation_id } : body });
const resultsOf = (r) => Object.fromEntries(r.json.data.items.map((i) => [i.key, i.result]));
const skips = (over = {}) => ({ ...Object.fromEntries(RENDER_SKIPS.map((k) => [k, 0])), ...over });
const filesOf = (fake) => objectsOf(fake, FILES_BUCKET);
const rowsOf = (fake) => fake.db.project_files || [];
const eventsOf = (fake) => fake.db.project_events.filter((e) => e.type === 'render_attached');
/** 이미 있는 단계 사진 줄 */
const fileRow = (n, { stage = 'consult', note = null, deleted = false } = {}) => ({
  id: rid(500 + n),
  company_id: A,
  project_id: P1,
  stage,
  path: `${A}/${P1}/${rid(900 + n)}.jpg`,
  note,
  created_by: OWNER_A,
  created_at: at(3),
  deleted_at: deleted ? at(4) : null,
  deleted_by: deleted ? OWNER_A : null,
});

test('잇기 — 완성 컷 모두 + 방 사진이 상담 단계 사진으로. 형식은 바이트 머리로, 화소는 보지 않는다', async () => {
  const fake = make();
  const r = await attach(fake, STAFF_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.data, {
    project_id: P1,
    generation_id: G1,
    stage: 'consult',
    max: STAGE_UPLOADS_MAX,
    added: 4,
    skipped: skips(),
    items: [
      { key: 'base', result: 'added' },
      { key: 'v1', result: 'added' },
      { key: 'v2', result: 'added' },
      { key: 'room', result: 'added' },
    ],
  });

  const rows = rowsOf(fake);
  assert.deepEqual(
    rows.map((x) => [x.company_id, x.project_id, x.stage, x.created_by, x.note]),
    ['base', 'v1', 'v2', 'room'].map((k) => [A, P1, 'consult', STAFF_A, `render:${G1}:${k}`])
  );
  // 확장자 · content-type 은 바이트 머리대로 — base.png 는 JPEG 였다
  const ext = (x) => x.path.slice(x.path.lastIndexOf('.') + 1);
  assert.deepEqual(rows.map(ext), ['jpg', 'png', 'png', 'jpg']);
  for (const x of rows) {
    assert.match(x.path, new RegExp(`^${A}/${P1}/[0-9a-f-]{36}\\.(jpg|png)$`));
    assert.equal(fake.objects[`${FILES_BUCKET}/${x.path}`].type, ext(x) === 'png' ? 'image/png' : 'image/jpeg');
  }
  assert.equal(filesOf(fake).length, 4);
  // 화소 한도를 넘는 2K 컷도 들어갔다 (올리기 길의 규칙은 여기 쓰지 않는다)
  assert.ok(2752 * 1536 > PHOTO_MAX_PIXELS);
  // 원본은 그대로 있다
  assert.equal(objectsOf(fake, GEN_BUCKET).length, 8);

  // 일지 — 넣은 장수와 대상뿐
  const [ev] = eventsOf(fake);
  assert.deepEqual(
    [ev.company_id, ev.project_id, ev.actor_user_id, ev.actor_kind, ev.subject_type, ev.subject_id, ev.payload],
    [A, P1, STAFF_A, 'member', 'generation', G1, { added: 4 }]
  );
  assert.equal(eventsOf(fake).length, 1);

  // 응답에 경로 · 주소 · 고객 이름이 없다
  const text = JSON.stringify(r.json);
  for (const bad of ['/storage/', 'sign', 'token=', '.png', '.jpg', STAFF_A, A, '김고객', '010-']) assert.equal(text.includes(bad), false, bad);
});

test('남의 연출컷 · 없는 연출컷 — 같은 404, 아무것도 넣지 않는다', async () => {
  const fake = make();
  const other = await attach(fake, STAFF_A, { generation_id: G_OTHER });
  const none = await attach(fake, STAFF_A, { generation_id: gid(99) });
  assert.equal(other.status, 404, JSON.stringify(other.json));
  assert.equal(none.status, 404);
  assert.deepEqual(other.json, none.json);
  // 같은 업체 대표라도 직원의 연출컷은 못 잇는다 (부른 사람의 것만)
  assert.equal((await attach(fake, OWNER_A)).status, 404);
  assert.deepEqual([rowsOf(fake).length, filesOf(fake).length, eventsOf(fake).length], [0, 0, 0]);
  // 남의 그림은 읽지도 않았다
  assert.equal(fake.calls.some((c) => c.table === `storage:${GEN_BUCKET}`), false);
});

test('다른 업체의 프로젝트 · 휴지통에 간 프로젝트 · 없는 프로젝트 — 404', async () => {
  const fake = make();
  for (const id of [PB, P_TRASH, rid(98)]) {
    const r = await attach(fake, STAFF_A, { id });
    assert.equal(r.status, 404, `${id} ${JSON.stringify(r.json)}`);
  }
  assert.deepEqual([rowsOf(fake).length, filesOf(fake).length], [0, 0]);
  assert.equal(fake.calls.some((c) => c.table === `storage:${GEN_BUCKET}`), false);
});

test('등급 밖 · 멈춘 업체는 403 not_project_company, 구성원이 아니면 403 not_member', async () => {
  const fake = make();
  for (const who of [OWNER_FREE, OWNER_STOPPED]) {
    const r = await attach(fake, who);
    assert.equal(r.status, 403, who);
    assert.equal(r.json.code, 'not_project_company');
  }
  const none = await attach(fake, NOBODY);
  assert.equal(none.status, 403);
  assert.equal(none.json.code, 'not_member');
  assert.equal((await attach(fake, null)).status, 401);
  assert.equal(rowsOf(fake).length, 0);
});

test('번호가 틀리면 422, 완성 컷이 없는 연출컷은 409 no_renders', async () => {
  const fake = make();
  assert.equal((await attach(fake, STAFF_A, { id: 'p-1' })).status, 422);
  for (const body of [{}, { generation_id: 'gen-1' }, { generation_id: 7 }]) {
    const r = await attach(fake, STAFF_A, { body });
    assert.equal(r.status, 422, JSON.stringify(body));
  }
  const empty = await attach(fake, STAFF_A, { generation_id: G_EMPTY });
  assert.equal(empty.status, 409, JSON.stringify(empty.json));
  assert.equal(empty.json.code, 'no_renders');
  assert.equal(rowsOf(fake).length, 0);
});

test('두 번 잇기 — 두 번째는 모두 exists, 줄 · 파일 · 일지가 늘지 않는다. 지운 사진은 다시 넣는다', async () => {
  const fake = make();
  assert.equal((await attach(fake, STAFF_A)).json.data.added, 4);
  const again = await attach(fake, STAFF_A);
  assert.equal(again.status, 200);
  assert.deepEqual([again.json.data.added, again.json.data.skipped], [0, skips({ exists: 4 })]);
  assert.deepEqual(resultsOf(again), { base: 'exists', v1: 'exists', v2: 'exists', room: 'exists' });
  assert.deepEqual([rowsOf(fake).length, filesOf(fake).length, eventsOf(fake).length], [4, 4, 1]);
  // 두 번째는 원본을 읽지도 않는다
  const reads = fake.calls.filter((c) => c.table === `storage:${GEN_BUCKET}`).length;
  assert.equal(reads, 4);

  // 한 장을 지우면(줄에 표시) 그 칸만 다시 들어간다
  const v1 = rowsOf(fake).find((x) => x.note === `render:${G1}:v1`);
  v1.deleted_at = at(7, 2);
  const third = await attach(fake, STAFF_A);
  assert.deepEqual(resultsOf(third), { base: 'exists', v1: 'added', v2: 'exists', room: 'exists' });
  assert.equal(rowsOf(fake).filter((x) => !x.deleted_at).length, 4);
});

test('한도 — 단계 사진이 차면 넣을 수 있는 만큼만, 남은 수는 skipped.limit. 다른 단계 · 지운 사진은 세지 않는다', async () => {
  const files = [
    ...Array.from({ length: STAGE_UPLOADS_MAX - 2 }, (_, i) => fileRow(i)),
    ...Array.from({ length: 5 }, (_, i) => fileRow(100 + i, { stage: 'measure' })),
    ...Array.from({ length: 5 }, (_, i) => fileRow(200 + i, { deleted: true })),
  ];
  const fake = make({ files });
  const r = await attach(fake, STAFF_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.data.added, r.json.data.skipped, r.json.data.max], [2, skips({ limit: 2 }), STAGE_UPLOADS_MAX]);
  assert.deepEqual(resultsOf(r), { base: 'added', v1: 'added', v2: 'limit', room: 'limit' });
  const consult = rowsOf(fake).filter((x) => x.stage === 'consult' && !x.deleted_at);
  assert.equal(consult.length, STAGE_UPLOADS_MAX);
  // 한도 때문에 못 넣은 것은 읽지도 않는다
  assert.equal(fake.calls.filter((c) => c.table === `storage:${GEN_BUCKET}`).length, 2);

  // 꽉 찬 뒤 — 이미 있는 것은 exists, 나머지는 limit, 일지는 늘지 않는다
  const full = await attach(fake, STAFF_A);
  assert.deepEqual(resultsOf(full), { base: 'exists', v1: 'exists', v2: 'limit', room: 'limit' });
  assert.equal(eventsOf(fake).length, 1);
  assert.deepEqual(eventsOf(fake)[0].payload, { added: 2 });
});

test('한 장이 안 돼도 나머지는 들어간다 — 읽기 실패 · 5MB 초과 · JPEG/PNG 아님을 나눠 알린다', async () => {
  const big = new Uint8Array(PHOTO_MAX_BYTES + 1);
  big.set([0xff, 0xd8, 0xff, 0xe0]);
  const gen = {
    ...generation(G1, STAFF_A, { slots: ['base', 'v1', 'v2', 'v3'] }),
  };
  // 다섯째 칸은 경로가 없다 · 여섯째 칸은 빈 파일
  gen.images.push({ slot: 'v4', label: 'v4', url: '' }, { slot: 'v5', label: 'v5', path: pathOf(STAFF_A, G1, 'v5.png') });
  const objects = {
    // base 는 버킷에 없다
    [`${GEN_BUCKET}/${pathOf(STAFF_A, G1, 'v1.png')}`]: { bytes: big, type: 'image/jpeg' },
    [`${GEN_BUCKET}/${pathOf(STAFF_A, G1, 'v2.png')}`]: { bytes: webp(), type: 'image/png' },
    [`${GEN_BUCKET}/${pathOf(STAFF_A, G1, 'v3.png')}`]: { bytes: png(), type: 'image/png' },
    [`${GEN_BUCKET}/${pathOf(STAFF_A, G1, 'v5.png')}`]: { bytes: new Uint8Array(0), type: 'image/png' },
    [`${GEN_BUCKET}/${pathOf(STAFF_A, G1, 'room.jpg')}`]: { bytes: jpeg(), type: 'image/jpeg' },
  };
  const fake = make({ generations: [gen], objects });
  const r = await attach(fake, STAFF_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(resultsOf(r), {
    base: 'unreadable',
    v1: 'too_large',
    v2: 'bad_type',
    v3: 'added',
    v4: 'unreadable',
    v5: 'unreadable',
    room: 'added',
  });
  assert.deepEqual([r.json.data.added, r.json.data.skipped], [2, skips({ unreadable: 3, too_large: 1, bad_type: 1 })]);
  assert.deepEqual(
    rowsOf(fake).map((x) => x.note),
    [`render:${G1}:v3`, `render:${G1}:room`]
  );
  assert.equal(filesOf(fake).length, 2);
  assert.deepEqual(eventsOf(fake)[0].payload, { added: 2 });

  // 버킷에 다시 생기면 다음 번에 그것만 들어간다
  fake.objects[`${GEN_BUCKET}/${pathOf(STAFF_A, G1, 'base.png')}`] = { bytes: jpeg(), type: 'image/jpeg' };
  const next = await attach(fake, STAFF_A);
  assert.equal(resultsOf(next).base, 'added');
  assert.equal(next.json.data.skipped.exists, 2);
});

test('넣다가 실패한 장은 failed — 올린 파일을 치우고 나머지는 들어간다', async () => {
  let n = 0;
  const fake = make({
    before: (method, table) => {
      if (method !== 'POST' || table !== 'project_files') return null;
      n += 1;
      return n === 2 ? new Response(JSON.stringify({ code: 'XX000', message: 'boom' }), { status: 500 }) : null;
    },
  });
  const r = await attach(fake, STAFF_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(resultsOf(r), { base: 'added', v1: 'failed', v2: 'added', room: 'added' });
  assert.deepEqual([r.json.data.added, r.json.data.skipped], [3, skips({ failed: 1 })]);
  assert.equal(rowsOf(fake).length, 3);
  // 주인 없는 파일을 남기지 않는다
  assert.deepEqual(filesOf(fake).sort(), rowsOf(fake).map((x) => x.path).sort());
  // 다시 누르면 남은 것만
  const again = await attach(fake, STAFF_A);
  assert.deepEqual(resultsOf(again), { base: 'exists', v1: 'added', v2: 'exists', room: 'exists' });
});

test('DB 0083 전 — 표나 버킷이 없으면 409 db_pending, 아무것도 남기지 않는다', async () => {
  const noTable = make({ files: null });
  const a = await attach(noTable, STAFF_A);
  assert.equal(a.status, 409, JSON.stringify(a.json));
  assert.equal(JSON.stringify(a.json).includes('db_pending'), true);
  assert.deepEqual(filesOf(noTable), []);

  const noBucket = make({ buckets: [GEN_BUCKET] });
  const b = await attach(noBucket, STAFF_A);
  assert.equal(b.status, 409, JSON.stringify(b.json));
  assert.equal(JSON.stringify(b.json).includes('db_pending'), true);
  assert.deepEqual([rowsOf(noBucket).length, eventsOf(noBucket).length], [0, 0]);
});

test('방 사진이 없는 연출컷 — 컷만 넣는다. 칸 이름이 없거나 겹치면 차례 번호', async () => {
  const gen = generation(G1, STAFF_A, { slots: ['base', 'v1'], room: false });
  const fake = make({ generations: [gen] });
  const r = await attach(fake, STAFF_A);
  assert.deepEqual(resultsOf(r), { base: 'added', v1: 'added' });

  const { items, cuts } = renderItems(
    { images: [{ slot: 'base', path: 'u/g/a.png' }, { path: 'u/g/b.png' }, { slot: 'base', path: 'u/g/c.png' }, null, { slot: 'room', path: 'u/g/d.png' }], inputs: { room: { path: 'u/g/room.jpg' } } },
    GEN_BUCKET
  );
  assert.equal(cuts, 4);
  assert.deepEqual(
    items.map((i) => [i.key, i.ref && i.ref.path]),
    [
      ['base', 'u/g/a.png'],
      ['2', 'u/g/b.png'],
      ['3', 'u/g/c.png'],
      ['5', 'u/g/d.png'],
      ['room', 'u/g/room.jpg'],
    ]
  );
  assert.equal(renderNote(G1, 'room'), `render:${G1}:room`);
  assert.ok(renderNote(G1, 'x'.repeat(20)).length <= 200);
});

test('형식 판정 — 바이트 머리만 본다 (크기 정보가 없어도 JPEG · PNG)', () => {
  assert.equal(imageMimeOf(jpeg()), 'image/jpeg');
  assert.equal(imageMimeOf(png()), 'image/png');
  assert.equal(imageMimeOf(webp()), null);
  assert.equal(imageMimeOf(new Uint8Array(4)), null);
  assert.equal(imageMimeOf(null), null);
});

test('일지 글 — render_attached 는 프로젝트 창 「일어난 일」에 나온다', async () => {
  assert.equal(EVENT_LABEL.render_attached, '연출컷을 상담 단계에 넣었습니다');
  assert.equal(HISTORY_LABEL.render_attached, EVENT_LABEL.render_attached);
  assert.deepEqual(eventKind({ type: 'render_attached', subject_type: 'generation', subject_id: G1, payload: { added: 2 } }), {
    kind: 'render_attached',
    ref: G1,
    go: null,
  });
});

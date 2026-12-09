/**
 * 프로젝트 색 (src/project-color.js) — 2026-12-08 대표님 「프로젝트 메뉴를 책갈피 형식으로」: 프로젝트마다 색 띠.
 *
 * 고정하는 것
 *   1) 색은 0 ~ 11. 새 프로젝트는 그 업체의 진행 중 · 보류 프로젝트가 가장 적게 쓰는 번호 (같으면 작은 번호)
 *   2) 끝난 · 그만둔 프로젝트 · 남의 업체 프로젝트는 세지 않는다. 열두 개가 다 쓰이면 가장 적게 쓴 번호를 다시 쓴다
 *   3) 목록 · 한 건에 color 가 실린다 (아직 안 정했으면 null), 목록에 color_ready
 *   4) 바꾸기 — PATCH /company/projects/:id/color, 대표 · 실장만. 남의 업체 것은 404, 틀린 값은 422
 *   5) DB 0103 전 — 프로젝트는 색 없이 만들어지고, 목록은 color 칸 없이 color_ready false, 바꾸기는 409 db_pending
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { COLOR_COUNT, isColor, nextColor, pickColor } from '../src/project-color.js';
import { createFake, callWorker } from './helpers/distribution-fake.js';

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const A = cid(1);
const B = cid(2);
const OWNER = uid(11);
const MANAGER = uid(12);
const STAFF = uid(13);
const OWNER_B = uid(21);
const CUS = rid(1);
const P1 = rid(11);
const P2 = rid(12);
const P3 = rid(13);
const PB = rid(15);

const project = (id, extra = {}) => ({
  id,
  company_id: A,
  customer_id: CUS,
  title: '예시',
  status: 'active',
  created_at: '2026-11-01T00:00:00Z',
  assignee_id: null,
  hold_until: null,
  status_note: null,
  status_at: null,
  ...extra,
});
function tables(projects) {
  return {
    companies: [
      { id: A, kind: 'partner', name: '가나 팩토리', plan: 'agent', status: 'active' },
      { id: B, kind: 'partner', name: '다라 가구', plan: 'expert', status: 'active' },
    ],
    company_members: [
      { company_id: A, user_id: OWNER, role: 'owner', status: 'active' },
      { company_id: A, user_id: MANAGER, role: 'manager', status: 'active' },
      { company_id: A, user_id: STAFF, role: 'staff', status: 'active' },
      { company_id: B, user_id: OWNER_B, role: 'owner', status: 'active' },
    ],
    customers: [{ id: CUS, company_id: A, name: '김고객', phone: '010-1111-2222' }],
    projects,
    profiles: [], // 구성원 이름 (목록이 읽는다)
  };
}
const BASE = () => [
  project(P1, { color: 0 }),
  project(P2, { color: 1 }),
  project(P3, { color: 2, status: 'closed' }), // 끝난 프로젝트 — 색을 내놓는다
  project(PB, { company_id: B, color: 2 }), // 남의 업체
];
const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };

async function withFetch(fake, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fake.fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}
const create = (fake, token = OWNER, title = '새 프로젝트') =>
  callWorker(worker, fake, '/company/projects', token, { method: 'POST', body: { title, customer_id: CUS } });
const patch = (fake, id, body, token = OWNER) =>
  callWorker(worker, fake, `/company/projects/${id}/color`, token, { method: 'PATCH', body });
const rowOf = (fake, id) => fake.db.projects.find((p) => p.id === id);

test('고르기 (순수) — 가장 적게 쓰인 번호, 같으면 작은 번호. 틀린 값은 세지 않는다', () => {
  assert.equal(COLOR_COUNT, 12);
  assert.equal(pickColor([]), 0);
  assert.equal(pickColor([0, 1, 2]), 3);
  assert.equal(pickColor([0, 2, 3]), 1);
  assert.equal(pickColor([null, undefined, 12, -1, 1.5, '0']), 0);
  const all = [...Array(12).keys()];
  assert.equal(pickColor(all), 0); // 다 쓰이면 가장 적게 쓴 것 (같으니 0)
  assert.equal(pickColor([...all, 0, 1, 2]), 3);
  assert.equal(pickColor([...all, ...all.filter((c) => c !== 7)]), 7);
  assert.deepEqual([0, 11, 12, -1, 1.5, null, '3'].map(isColor), [true, true, false, false, false, false, false]);
});

test('새 프로젝트 — 그 업체의 진행 중 · 보류가 안 쓰는 번호. 끝난 것 · 남의 업체 것은 세지 않는다', async () => {
  const fake = createFake({ tables: tables(BASE()) });
  const r = await create(fake);
  assert.equal(r.status, 201);
  assert.equal(rowOf(fake, r.json.data.project_id).color, 2); // 0 · 1 은 진행 중, 2 는 끝난 프로젝트 것이라 비어 있다
  const r2 = await create(fake);
  assert.equal(rowOf(fake, r2.json.data.project_id).color, 3);
  // 보류도 쓰고 있는 것으로 센다
  const held = createFake({ tables: tables([project(P1, { color: 0, status: 'on_hold' }), project(P2, { color: 1, status: 'cancelled' })]) });
  const r3 = await create(held);
  assert.equal(rowOf(held, r3.json.data.project_id).color, 1);
  // 남의 업체는 자기 것만 센다
  assert.equal(await withFetch(fake, () => nextColor(ENV, B)), 0);
});

test('열두 개가 다 쓰이면 — 가장 적게 쓴 번호를 다시 쓴다', async () => {
  const many = [...Array(12).keys()].map((c) => project(rid(100 + c), { color: c }));
  many.push(project(rid(200), { color: 0 }), project(rid(201), { color: 1 }));
  const fake = createFake({ tables: tables(many) });
  const r = await create(fake);
  assert.equal(rowOf(fake, r.json.data.project_id).color, 2);
});

test('목록 · 한 건 — color 가 실린다 (안 정했으면 null), 목록에 color_ready', async () => {
  const fake = createFake({ tables: tables([project(P1, { color: 5 }), project(P2, { color: null })]) });
  const list = await callWorker(worker, fake, '/company/projects', OWNER);
  assert.equal(list.status, 200);
  assert.equal(list.json.data.color_ready, true);
  assert.deepEqual(
    list.json.data.items.map((p) => [p.id, p.color]).sort(),
    [
      [P1, 5],
      [P2, null],
    ]
  );
  const one = await callWorker(worker, fake, `/company/projects/${P1}`, OWNER);
  assert.equal(one.status, 200);
  assert.equal(one.json.data.project.color, 5);
});

test('바꾸기 — 대표 · 실장만. 직원 403 · 남의 업체 404 · 틀린 값 422 · 없는 프로젝트 404', async () => {
  const fake = createFake({ tables: tables(BASE()) });
  const r = await patch(fake, P1, { color: 7 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.data, { project_id: P1, color: 7 });
  assert.equal(rowOf(fake, P1).color, 7);
  assert.equal((await patch(fake, P1, { color: 11 }, MANAGER)).status, 200);
  assert.equal(rowOf(fake, P1).color, 11);
  // 같은 색을 두 프로젝트가 써도 된다 (사람이 고른 것)
  assert.equal((await patch(fake, P2, { color: 11 })).status, 200);

  assert.equal((await patch(fake, P1, { color: 3 }, STAFF)).status, 403);
  assert.equal(rowOf(fake, P1).color, 11);
  assert.equal((await patch(fake, PB, { color: 3 })).status, 404); // 남의 업체
  assert.equal(rowOf(fake, PB).color, 2);
  assert.equal((await patch(fake, rid(999), { color: 3 })).status, 404);
  assert.equal((await patch(fake, 'x', { color: 3 })).status, 404);
  for (const bad of [{ color: 12 }, { color: -1 }, { color: '3' }, { color: 1.5 }, { color: null }, {}]) {
    const b = await patch(fake, P1, bad);
    assert.equal(b.status, 422, JSON.stringify(bad));
  }
  assert.equal(rowOf(fake, P1).color, 11);
});

test('DB 0103 전 — 프로젝트는 색 없이 만들어지고, 목록은 color 없이 color_ready false, 바꾸기는 409 db_pending', async () => {
  const fake = createFake({ tables: tables([project(P1), project(P2)]), color: false });
  const r = await create(fake);
  assert.equal(r.status, 201);
  assert.equal('color' in rowOf(fake, r.json.data.project_id), false);
  const list = await callWorker(worker, fake, '/company/projects', OWNER);
  assert.equal(list.status, 200);
  assert.equal(list.json.data.color_ready, false);
  assert.equal(list.json.data.items.length, 3);
  assert.equal(list.json.data.items.some((p) => 'color' in p), false);
  const one = await callWorker(worker, fake, `/company/projects/${P1}`, OWNER);
  assert.equal(one.status, 200);
  assert.equal('color' in one.json.data.project, false);
  const p = await patch(fake, P1, { color: 3 });
  assert.equal(p.status, 409);
  assert.equal(p.json.code, 'db_pending');
});

test('색을 못 골라도 프로젝트는 만든다 — 색 읽기가 실패하면 색 없이', async () => {
  const fake = createFake({
    tables: tables(BASE()),
    before: (method, table, params) =>
      method === 'GET' && table === 'projects' && params.get('select') === 'color'
        ? new Response(JSON.stringify({ message: 'temporary' }), { status: 503 })
        : null,
  });
  const r = await create(fake);
  assert.equal(r.status, 201);
  assert.equal(rowOf(fake, r.json.data.project_id).color, undefined);
});

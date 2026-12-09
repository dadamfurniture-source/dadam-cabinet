/**
 * 상담 요청 직접 추가 (src/consult-direct.js) — 2026-12-08 대표님 「전화 · 방문으로 받은 상담을 적으면 바로 프로젝트」.
 *
 * 고정하는 것
 *   1) POST /company/consult-requests — 고객 · 프로젝트(색 · 제목 「<이름> 고객 <첫 품목>」)와 상담 줄(intake · 품목 · 메모 · 적은 사람)이 함께 생긴다
 *   2) 대표 · 실장만. 틀린 경로 · 품목 · 이름은 422 이고 아무것도 생기지 않는다
 *   3) 같은 키로 다시 보내면 같은 프로젝트 · 같은 상담 줄 (두 번 생기지 않는다)
 *   4) 직접 적은 상담은 업체 상담 목록(받기 · 못 받음)과 본사 상담함에 나오지 않는다. 한 건 창 상담 칸에 intake
 *   5) PATCH /company/consults/:id { items } — 대표 · 실장 · 그 프로젝트 담당자. 남의 업체 · 프로젝트 없는 상담은 404
 *   6) DB 0103 전 — 프로젝트 · 고객만 생기고 consult_ready false, 목록은 예전 그대로
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { INTAKES, directTitle, itemsOf } from '../src/consult-direct.js';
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
const STAFF = uid(13);
const STAFF2 = uid(14);
const OWNER_B = uid(21);
const CUS = rid(1);

function tables(extra = {}) {
  return {
    companies: [
      { id: A, kind: 'partner', name: '가나 팩토리', plan: 'agent', status: 'active' },
      { id: B, kind: 'partner', name: '다라 가구', plan: 'expert', status: 'active' },
    ],
    company_members: [
      { company_id: A, user_id: OWNER, role: 'owner', status: 'active' },
      { company_id: A, user_id: STAFF, role: 'staff', status: 'active' },
      { company_id: A, user_id: STAFF2, role: 'staff', status: 'active' },
      { company_id: B, user_id: OWNER_B, role: 'owner', status: 'active' },
    ],
    customers: [{ id: CUS, company_id: A, name: '김고객', phone: '010-1111-2222' }],
    projects: [],
    consultations: [],
    consult_assignments: [],
    profiles: [],
    ...extra,
  };
}
const BODY = (extra = {}) => ({
  customer: { name: '박예시', phone: '010-0000-0000' },
  intake: 'visit',
  items: ['sink', 'wardrobe'],
  note: '주말 방문 희망',
  ...extra,
});
const add = (fake, body = BODY(), token = OWNER, headers = {}) =>
  callWorker(worker, fake, '/company/consult-requests', token, { method: 'POST', body, headers });
const get = (fake, path, token = OWNER) => callWorker(worker, fake, path, token);

test('순수 — 받은 경로 셋, 품목은 아는 것만 겹치지 않게, 제목은 「이름 고객 첫 품목」', () => {
  assert.deepEqual([...INTAKES], ['phone', 'visit', 'referral']);
  assert.deepEqual(itemsOf(['sink', 'wardrobe', 'sink']), ['sink', 'wardrobe']);
  for (const bad of [undefined, [], 'sink', ['sink', 'x'], [1]]) assert.throws(() => itemsOf(bad));
  assert.equal(directTitle('박예시', ['wardrobe', 'sink']), '박예시 고객 붙박이장');
});

test('적으면 — 고객 · 프로젝트 · 상담 줄이 함께 생긴다 (색 · 제목 · 받은 경로 · 품목 · 메모 · 적은 사람)', async () => {
  const fake = createFake({ tables: tables() });
  const r = await add(fake);
  assert.equal(r.status, 201);
  const d = r.json.data;
  assert.equal(d.reused, false);
  assert.equal(d.consult_ready, true);
  const project = fake.db.projects.find((p) => p.id === d.project_id);
  assert.equal(project.title, '박예시 고객 싱크대');
  assert.equal(project.company_id, A);
  assert.equal(project.color, 0);
  const customer = fake.db.customers.find((c) => c.id === d.customer_id);
  assert.deepEqual([customer.name, customer.phone, customer.company_id], ['박예시', '010-0000-0000', A]);
  const consult = fake.db.consultations.find((c) => c.id === d.consult_id);
  assert.deepEqual(
    {
      company_id: consult.company_id,
      project_id: consult.project_id,
      customer_id: consult.customer_id,
      status: consult.status,
      name: consult.name,
      phone: consult.phone,
      email: consult.email,
      title: consult.title,
      items: consult.furniture_categories,
      description: consult.description,
      intake: consult.intake,
      created_by: consult.created_by,
    },
    {
      company_id: A,
      project_id: d.project_id,
      customer_id: d.customer_id,
      status: 'confirmed',
      name: '박예시',
      phone: '010-0000-0000',
      email: '',
      title: '싱크대·붙박이장 상담',
      items: ['sink', 'wardrobe'],
      description: '주말 방문 희망',
      intake: 'visit',
      created_by: OWNER,
    }
  );
});

test('이 업체의 고객을 골라서도 — 이름 · 전화는 그 고객 것. 남의 업체 고객은 404', async () => {
  const fake = createFake({ tables: tables() });
  const r = await add(fake, { customer_id: CUS, intake: 'phone', items: ['shoerack'] });
  assert.equal(r.status, 201);
  const consult = fake.db.consultations[0];
  assert.deepEqual([consult.name, consult.phone, consult.intake, consult.description], ['김고객', '010-1111-2222', 'phone', null]);
  assert.equal(fake.db.projects[0].title, '김고객 고객 신발장');
  assert.equal(fake.db.customers.length, 1);
  const other = await add(fake, { customer_id: CUS, intake: 'phone', items: ['sink'] }, OWNER_B);
  assert.equal(other.status, 404);
  assert.equal(fake.db.projects.length, 1);
});

test('대표 · 실장만. 틀린 값은 422 이고 아무것도 생기지 않는다', async () => {
  const fake = createFake({ tables: tables() });
  assert.equal((await add(fake, BODY(), STAFF)).status, 403);
  for (const body of [
    BODY({ intake: 'web' }),
    BODY({ intake: undefined }),
    BODY({ items: [] }),
    BODY({ items: ['sofa'] }),
    BODY({ note: 'x'.repeat(301) }),
    BODY({ customer: { name: ' ' } }),
    BODY({ customer: { name: '박예시', phone: 'abc' } }),
    BODY({ customer_id: CUS }), // 둘 다 넣었다
  ]) {
    const r = await add(fake, body);
    assert.equal(r.status, 422, JSON.stringify(body));
  }
  assert.equal(fake.db.projects.length, 0);
  assert.equal(fake.db.consultations.length, 0);
  assert.equal(fake.db.customers.length, 1);
  const named = await add(fake, BODY({ customer: { name: '' } }));
  // 이름이 비면 제목이 아니라 이름 탓으로 알린다
  assert.equal(named.status, 422);
  assert.match(JSON.stringify(named.json), /customer\.name/);
});

test('같은 키로 다시 보내면 — 같은 프로젝트 · 같은 상담 줄', async () => {
  const fake = createFake({ tables: tables() });
  const key = { 'X-Idempotency-Key': 'k-direct-000000000001' };
  const a = await add(fake, BODY(), OWNER, key);
  const b = await add(fake, BODY(), OWNER, key);
  assert.equal(a.status, 201);
  assert.equal(b.status, 200);
  assert.equal(b.json.data.reused, true);
  assert.equal(b.json.data.project_id, a.json.data.project_id);
  assert.equal(b.json.data.consult_id, a.json.data.consult_id);
  assert.equal(fake.db.projects.length, 1);
  assert.equal(fake.db.consultations.length, 1);
  assert.equal(fake.db.customers.length, 2);
});

test('목록 가르기 — 업체 상담 목록에는 없고, 프로젝트 목록에 있고, 한 건 창 상담 칸에 받은 경로', async () => {
  const fake = createFake({ tables: tables() });
  const d = (await add(fake)).json.data;
  const consults = await get(fake, '/company/consults');
  assert.equal(consults.status, 200);
  assert.deepEqual(consults.json.data.items, []);
  const list = await get(fake, '/company/projects');
  assert.equal(list.status, 200);
  const row = list.json.data.items.find((p) => p.id === d.project_id);
  assert.equal(row.title, '박예시 고객 싱크대');
  const stage = await get(fake, `/company/projects/${d.project_id}/stages/consult`);
  assert.equal(stage.status, 200);
  const c = stage.json.data.consults[0];
  assert.deepEqual([c.id, c.intake, c.categories, c.description], [d.consult_id, 'visit', ['sink', 'wardrobe'], '주말 방문 희망']);
});

test('품목 고치기 — 대표 · 실장 · 그 프로젝트 담당자. 제목도 품목대로. 남의 업체 · 프로젝트 없는 상담은 404', async () => {
  const fake = createFake({ tables: tables() });
  const d = (await add(fake)).json.data;
  const patch = (id, body, token = OWNER) =>
    callWorker(worker, fake, `/company/consults/${id}`, token, { method: 'PATCH', body });
  const ok = await patch(d.consult_id, { items: ['fridge', 'sink', 'vanity'] });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.data, { id: d.consult_id, items: ['fridge', 'sink', 'vanity'] });
  const row = fake.db.consultations[0];
  assert.deepEqual(row.furniture_categories, ['fridge', 'sink', 'vanity']);
  assert.equal(row.title, '냉장고장·싱크대·화장대 상담');
  // 직원 — 담당자가 아니면 403, 담당자면 된다
  assert.equal((await patch(d.consult_id, { items: ['sink'] }, STAFF)).status, 403);
  fake.db.projects[0].assignee_id = STAFF;
  assert.equal((await patch(d.consult_id, { items: ['sink'] }, STAFF)).status, 200);
  assert.equal((await patch(d.consult_id, { items: ['sink'] }, STAFF2)).status, 403);
  // 틀린 값 · 남의 업체 · 프로젝트에 이어지지 않은 상담
  assert.equal((await patch(d.consult_id, { items: [] })).status, 422);
  assert.equal((await patch(d.consult_id, { items: ['sink'] }, OWNER_B)).status, 404);
  fake.db.consultations.push({ id: rid(90), company_id: A, project_id: null, status: 'pending', name: '', email: '', title: '상담', furniture_categories: [] });
  assert.equal((await patch(rid(90), { items: ['sink'] })).status, 404);
  assert.equal((await patch('nope', { items: ['sink'] })).status, 404);
});

test('DB 0103 전 — 프로젝트 · 고객만 생기고 consult_ready false. 목록 · 상담 칸은 예전 그대로 돈다', async () => {
  const fake = createFake({ tables: tables(), intake: false, color: false });
  const r = await add(fake);
  assert.equal(r.status, 201);
  assert.deepEqual([r.json.data.consult_id, r.json.data.consult_ready], [null, false]);
  assert.equal(fake.db.projects.length, 1);
  assert.equal(fake.db.consultations.length, 0);
  assert.equal((await get(fake, '/company/consults')).status, 200);
  const list = await get(fake, '/company/projects');
  assert.equal(list.status, 200);
  const stage = await get(fake, `/company/projects/${r.json.data.project_id}/stages/consult`);
  assert.equal(stage.status, 200);
  assert.deepEqual(stage.json.data.consults, []);
});

// 2026-12-09 점검 — 「직접 적은 상담이 본사 Slack 새 상담 알림으로 나가나」: 나가지 않는다. 그 까닭을 고정한다.
//   새 상담 알림(claim_consultation_notices, DB 0017)은 다담 본사(companies.kind = platform) 줄만 잡는다.
//   직접 적는 길은 프로젝트를 가질 수 있는 업체(다담 공장 hq · 협력업체)만 지나고, 줄은 늘 그 업체 것이다.
test('다담 본사(platform) 구성원은 직접 적지 못한다 — 직접 적은 줄은 늘 그 업체 줄이라 본사 새 상담 알림에 잡히지 않는다', async () => {
  const PLATFORM = cid(9);
  const HQF = cid(8);
  const P_OWNER = uid(91);
  const HQ_OWNER = uid(81);
  const fake = createFake({
    tables: tables({
      companies: [
        { id: A, kind: 'partner', name: '가나 팩토리', plan: 'agent', status: 'active' },
        { id: HQF, kind: 'hq', name: '다담 공장', plan: null, status: 'active' },
        { id: PLATFORM, kind: 'platform', name: '다담 본사', plan: null, status: 'active' },
      ],
      company_members: [
        { company_id: A, user_id: OWNER, role: 'owner', status: 'active' },
        { company_id: HQF, user_id: HQ_OWNER, role: 'owner', status: 'active' },
        { company_id: PLATFORM, user_id: P_OWNER, role: 'owner', status: 'active' },
      ],
    }),
  });
  const denied = await add(fake, BODY(), P_OWNER);
  assert.equal(denied.status, 403);
  assert.equal(denied.json.code, 'not_project_company');
  assert.equal(fake.db.consultations.length, 0);
  assert.equal(fake.db.projects.length, 0);

  for (const [token, company] of [[OWNER, A], [HQ_OWNER, HQF]]) {
    const r = await add(fake, BODY(), token);
    assert.equal(r.status, 201, token);
    const row = fake.db.consultations.find((c) => c.id === r.json.data.consult_id);
    assert.equal(row.company_id, company);
    assert.notEqual(row.company_id, PLATFORM);
    assert.ok(row.intake, '홈페이지 신청(intake null)과 갈린다');
  }
  assert.ok(!fake.db.consultations.some((c) => c.company_id === PLATFORM));
});

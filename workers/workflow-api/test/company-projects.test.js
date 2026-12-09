/**
 * 업체 고객 · 프로젝트 — src/company-projects.js 를 워커로 부른다.
 *   GET|POST /company/projects · PUT /designs/:designId/project
 *   PUT /company/projects/:id/assignee · GET /company/projects/:id/assignee-candidates (src/company-assignee.js, DB 0042)
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { canHoldProjects, COMPANY_PROJECTS_LIMIT, PROJECT_PLANS } from '../src/company-projects.js';
import { rankCandidates, CANDIDATE_DAYS } from '../src/company-assignee.js';
import { createFake, callWorker, writesOf } from './helpers/distribution-fake.js';
import { HQ as FACTORY } from './fixtures/company.js';

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const OWNER_A = uid(11);
const MANAGER_A = uid(12);
const STAFF_A = uid(13);
const STAFF_A2 = uid(14);
const OWNER_B = uid(21);
const OWNER_S = uid(51);
const OWNER_M = uid(52);
const PLATFORM_STAFF = uid(61);
const FACTORY_OWNER = uid(41);
const CUSTOMER = uid(31);
const ADMIN = uid(71);
const NOBODY = uid(90);

const PLATFORM = cid(100);
const A = cid(1); // Agent
const B = cid(2); // Expert
const S = cid(3); // 멈춘 협력업체
const M = cid(4); // Manager (DB 0047)

const CUS_A1 = rid(1);
const CUS_B1 = rid(2);
const PRJ_A1 = rid(11);
const PRJ_A2 = rid(12);
const PRJ_B1 = rid(13);
const PRJ_F1 = rid(14);
const D_A_STAFF = rid(21); // A 직원이 만든 A 설계
const D_A_ORDER = rid(22); // 수주가 생긴 A 설계
const D_HQ_CUSTOMER = rid(23); // 일반 고객이 만든 다담 공장 설계
const D_HQ_OWNER = rid(24); // 다담 공장 대표가 만든 설계

const at = (d) => `2026-10-${String(d).padStart(2, '0')}T09:00:00.000Z`;
/** 4차(완료 보고) 배포 뒤 — company-pipeline.js REPORT_FROM_MS 뒤의 완료 때 */
const AFTER_REPORT_FROM = '2026-12-04T01:00:00.000Z';

function tables() {
  return {
    companies: [
      { id: PLATFORM, kind: 'platform', name: '다담 본사', status: 'active' },
      { id: FACTORY, kind: 'hq', name: '다담 공장', status: 'active' },
      { id: A, kind: 'partner', name: '가나 인테리어', plan: 'agent', status: 'active' },
      { id: B, kind: 'partner', name: '다라 가구', plan: 'expert', status: 'active' },
      { id: S, kind: 'partner', name: '멈춘 가구', plan: 'expert', status: 'suspended' },
      { id: M, kind: 'partner', name: '사아 인테리어', plan: 'manager', status: 'active' },
    ],
    company_members: [
      { company_id: A, user_id: OWNER_A, role: 'owner', status: 'active' },
      { company_id: A, user_id: MANAGER_A, role: 'manager', status: 'active' },
      { company_id: A, user_id: STAFF_A, role: 'staff', status: 'active' },
      { company_id: A, user_id: STAFF_A2, role: 'staff', status: 'active' },
      { company_id: B, user_id: OWNER_B, role: 'owner', status: 'active' },
      { company_id: S, user_id: OWNER_S, role: 'owner', status: 'active' },
      { company_id: M, user_id: OWNER_M, role: 'owner', status: 'active' },
      { company_id: PLATFORM, user_id: PLATFORM_STAFF, role: 'owner', status: 'active' },
      { company_id: FACTORY, user_id: FACTORY_OWNER, role: 'owner', status: 'active' },
    ],
    customers: [
      { id: CUS_A1, company_id: A, user_id: null, name: '김고객', phone: '010-1111-2222' },
      { id: CUS_B1, company_id: B, user_id: null, name: '이고객', phone: null },
    ],
    projects: [
      {
        id: PRJ_A1,
        company_id: A,
        customer_id: CUS_A1,
        title: '싱크대',
        status: 'active',
        created_at: at(10),
        assignee_id: STAFF_A,
      },
      {
        id: PRJ_A2,
        company_id: A,
        customer_id: CUS_A1,
        title: '붙박이장',
        status: 'closed',
        created_at: at(20),
        closed_at: at(25),
      },
      {
        id: PRJ_B1,
        company_id: B,
        customer_id: CUS_B1,
        title: 'B 싱크대',
        status: 'active',
        created_at: at(15),
      },
      {
        id: PRJ_F1,
        company_id: FACTORY,
        customer_id: rid(3),
        title: '공장 상담',
        status: 'active',
        created_at: at(5),
      },
    ],
    designs: [
      { id: D_A_STAFF, company_id: A, user_id: STAFF_A, project_id: null },
      { id: D_A_ORDER, company_id: A, user_id: OWNER_A, project_id: PRJ_A1 },
      { id: D_HQ_CUSTOMER, company_id: FACTORY, user_id: CUSTOMER, project_id: null },
      { id: D_HQ_OWNER, company_id: FACTORY, user_id: FACTORY_OWNER, project_id: null },
      { id: rid(25), company_id: A, user_id: OWNER_A, project_id: PRJ_A2 },
      { id: rid(26), company_id: A, user_id: OWNER_A, project_id: PRJ_A2 },
    ],
    orders: [
      { id: rid(31), company_id: A, design_id: D_A_ORDER, project_id: PRJ_A1, status: 'confirmed' },
    ],
    profiles: [
      { id: OWNER_A, name: '가대표' },
      { id: MANAGER_A, name: '다실장' },
      { id: STAFF_A, name: '나직원' },
    ],
    design_schedules: [
      { id: rid(41), design_id: D_A_ORDER, type: 'installation', status: 'scheduled', scheduled_at: soon(2) },
      { id: rid(42), design_id: D_A_ORDER, type: 'delivery', status: 'scheduled', scheduled_at: soon(CANDIDATE_DAYS + 3) },
      { id: rid(43), design_id: D_A_ORDER, type: 'installation', status: 'cancelled', scheduled_at: soon(1) },
    ],
    // 단계 계산 (목록의 stage) — 시험마다 필요한 줄을 넣는다
    design_documents: [],
    generations: [],
  };
}

/** 지금부터 며칠 뒤 (일정 — 추천은 오늘부터 CANDIDATE_DAYS 일) */
function soon(days) {
  return new Date(Date.now() + days * 86400000).toISOString();
}

const fakeOf = (opts = {}) => createFake({ tables: tables(), admins: [ADMIN], ...opts });
const call = (fake, path, token, init) => callWorker(worker, fake, path, token, init);
const create = (fake, body, token = OWNER_A, headers = {}) =>
  call(fake, '/company/projects', token, { method: 'POST', body, headers });
const link = (fake, designId, body, token = OWNER_A) =>
  call(fake, `/designs/${designId}/project`, token, { method: 'PUT', body });

// ── 프로젝트를 가질 수 있는 업체 ──────────────────────────────────

test('프로젝트를 가지는 업체 — 다담 공장 · active 협력업체 Manager · Expert · Agent 만', () => {
  assert.deepEqual([...PROJECT_PLANS], ['manager', 'expert', 'agent']);
  assert.equal(canHoldProjects({ kind: 'hq', status: 'active' }), true);
  assert.equal(canHoldProjects({ kind: 'partner', plan: 'agent', status: 'active' }), true);
  assert.equal(canHoldProjects({ kind: 'partner', plan: 'expert', status: 'active' }), true);
  assert.equal(canHoldProjects({ kind: 'partner', plan: 'manager', status: 'active' }), true, 'Manager 부터 (DB 0047)');
  assert.equal(canHoldProjects({ kind: 'partner', plan: null, status: 'active' }), false);
  assert.equal(canHoldProjects({ kind: 'partner', plan: 'standard', status: 'active' }), false);
  assert.equal(canHoldProjects({ kind: 'partner', plan: 'expert', status: 'suspended' }), false);
  assert.equal(canHoldProjects({ kind: 'partner', plan: 'manager', status: 'suspended' }), false);
  assert.equal(canHoldProjects({ kind: 'platform', status: 'active' }), false);
  assert.equal(canHoldProjects(null), false);
});

// ── 목록 ──────────────────────────────────────────────────────

test('목록 — 구성원이 아니면 403 not_member, 다담 본사 · 멈춘 업체는 403 not_project_company', async () => {
  const fake = fakeOf();
  const none = await call(fake, '/company/projects', NOBODY);
  assert.equal(none.status, 403);
  assert.equal(none.json.code, 'not_member');
  for (const who of [PLATFORM_STAFF, OWNER_S]) {
    const r = await call(fake, '/company/projects', who);
    assert.equal(r.status, 403, who);
    assert.equal(r.json.code, 'not_project_company');
  }
});

test('목록 — 내 업체 프로젝트만 최신 순, 고객 이름 · 전화 · 이어진 설계 수, 직원도 본다', async () => {
  const fake = fakeOf();
  const r = await call(fake, '/company/projects', STAFF_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.headers.get('Cache-Control'), 'no-store, private');
  const d = r.json.data;
  assert.deepEqual(d.company, { id: A, name: '가나 인테리어', kind: 'partner', plan: 'agent' });
  assert.equal(d.can_manage, false, '직원은 만들지 못한다');
  assert.deepEqual(
    d.items.map((p) => [p.id, p.title, p.status, p.design_count]),
    [
      [PRJ_A2, '붙박이장', 'closed', 2],
      [PRJ_A1, '싱크대', 'active', 1],
    ]
  );
  assert.deepEqual(d.items[0].customer, { id: CUS_A1, name: '김고객', phone: '010-1111-2222', app: false });
  assert.equal(d.items[0].closed_at, at(25));
  // 휴지통 칸 묻기(project-live.js — select id,trashed_at)는 빼고 목록 읽기
  const list = fake.calls.find((c) => c.method === 'GET' && c.table === 'projects' && c.params.get('select') !== 'id,trashed_at');
  assert.equal(list.params.get('limit'), String(COMPANY_PROJECTS_LIMIT));
  const owner = await call(fake, '/company/projects', OWNER_A);
  assert.equal(owner.json.data.can_manage, true);
  // 다담 공장 · Expert 업체도
  const f = await call(fake, '/company/projects', FACTORY_OWNER);
  assert.deepEqual(
    f.json.data.items.map((p) => [p.id, p.customer]),
    [[PRJ_F1, null]]
  );
  const b = await call(fake, '/company/projects', OWNER_B);
  assert.deepEqual(b.json.data.items[0].customer, { id: CUS_B1, name: '이고객', phone: null, app: false });
});

test('목록 — 프로젝트마다 단계(고객 「내 프로젝트」와 같은 계산) · 최신 수주 (취소 수주 · 거둔 확인서 · 다른 업체 수주는 빼고)', async () => {
  const fake = fakeOf();
  const D_B = rid(27);
  fake.db.designs.push({ id: D_B, company_id: B, user_id: OWNER_B, project_id: PRJ_B1 });
  fake.db.design_documents.push(
    { id: rid(51), design_id: D_B, doc_type: 'customer_confirmation', status: 'issued' },
    { id: rid(52), design_id: D_A_STAFF, doc_type: 'customer_confirmation', status: 'revoked' }
  );
  fake.db.generations.push({ id: rid(61), project_id: PRJ_F1 });
  fake.db.orders.push(
    { id: rid(32), company_id: A, project_id: PRJ_A2, status: 'cancelled', order_no: 'X-1' },
    { id: rid(33), company_id: B, project_id: PRJ_A1, status: 'completed', order_no: 'X-2' }
  );
  const a = await call(fake, '/company/projects', OWNER_A);
  assert.equal(a.status, 200, JSON.stringify(a.json));
  assert.deepEqual(
    a.json.data.items.map((p) => [p.id, p.stage, p.order]),
    [
      [PRJ_A2, 'design', null],
      [PRJ_A1, 'order', { id: rid(31), order_no: null, status: 'confirmed' }],
    ]
  );
  const b = await call(fake, '/company/projects', OWNER_B);
  assert.deepEqual(b.json.data.items.map((p) => [p.stage, p.order]), [['quote', null]]);
  const f = await call(fake, '/company/projects', FACTORY_OWNER);
  assert.deepEqual(f.json.data.items.map((p) => [p.stage, p.order]), [['render', null]]);
  // 설치가 끝난 수주
  fake.db.orders.find((o) => o.id === rid(31)).status = 'completed';
  const done = await call(fake, '/company/projects', OWNER_A);
  assert.equal(done.json.data.items.find((p) => p.id === PRJ_A1).stage, 'installed');
  // 수주는 내 업체 것만 묻는다
  // 단계 계산의 수주 읽기 (다음 할 일 — company-pipeline.js — 은 취소 수주까지 따로 읽는다)
  const q = fake.calls
    .filter((c) => c.method === 'GET' && c.table === 'orders' && c.params.get('status'))
    .pop();
  assert.equal(q.params.get('company_id'), `eq.${A}`);
  assert.equal(q.params.get('status'), 'neq.cancelled');
});

test('Manager 업체도 프로젝트를 본다 · 만든다 (2026-11-08, DB 0047)', async () => {
  const fake = fakeOf();
  const list = await call(fake, '/company/projects', OWNER_M);
  assert.equal(list.status, 200, JSON.stringify(list.json));
  assert.deepEqual(list.json.data.company, { id: M, name: '사아 인테리어', kind: 'partner', plan: 'manager' });
  assert.deepEqual(list.json.data.items, []);
  const r = await create(fake, { title: '현관 신발장', customer: { name: '정고객', phone: '010-5555-6666' } }, OWNER_M);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(fake.db.projects.find((p) => p.id === r.json.data.project_id).company_id, M);
});

// ── 만들기 ─────────────────────────────────────────────────────

test('만들기 — 새 고객(이름 · 전화) + 프로젝트, 201 { project_id, customer_id }', async () => {
  const fake = fakeOf();
  const r = await create(fake, {
    title: '  거실장  ',
    customer: { name: ' 박고객 ', phone: ' 010-3333-4444 ' },
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const { project_id, customer_id } = r.json.data;
  const cus = fake.db.customers.find((c) => c.id === customer_id);
  assert.deepEqual([cus.company_id, cus.name, cus.phone], [A, '박고객', '010-3333-4444']);
  const prj = fake.db.projects.find((p) => p.id === project_id);
  assert.deepEqual(
    [prj.company_id, prj.customer_id, prj.title, prj.status],
    [A, customer_id, '거실장', 'active']
  );
  // 전화 없이도 — 실장도 만든다
  const m = await create(
    fake,
    { title: '신발장', customer: { name: '최고객', phone: '' } },
    MANAGER_A
  );
  assert.equal(m.status, 201);
  assert.equal(fake.db.customers.find((c) => c.id === m.json.data.customer_id).phone, null);
});

test('만들기 — 있는 고객(customer_id)에 새 프로젝트, 다른 업체 고객은 404', async () => {
  const fake = fakeOf();
  const r = await create(fake, { title: '두 번째', customer_id: CUS_A1 });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.customer_id, CUS_A1);
  assert.equal(fake.db.customers.length, 2, '고객 행은 새로 만들지 않는다');
  const other = await create(fake, { title: '남의 고객', customer_id: CUS_B1 });
  assert.equal(other.status, 404);
  assert.equal(writesOf(fake).filter((c) => c.table === 'projects').length, 1);
});

test('만들기 — 직원 403 not_manager, 다담 본사 · 멈춘 업체 403, 틀린 본문 422', async () => {
  const fake = fakeOf();
  const staff = await create(fake, { title: 'x', customer: { name: '고객' } }, STAFF_A);
  assert.equal(staff.status, 403);
  assert.equal(staff.json.code, 'not_manager');
  for (const who of [PLATFORM_STAFF, OWNER_S]) {
    const r = await create(fake, { title: 'x', customer: { name: '고객' } }, who);
    assert.equal(r.status, 403, who);
    assert.equal(r.json.code, 'not_project_company');
  }
  for (const [body, field] of [
    [null, undefined],
    [{ customer: { name: '고객' } }, 'title'],
    [{ title: '   ', customer: { name: '고객' } }, 'title'],
    [{ title: 'x'.repeat(101), customer: { name: '고객' } }, 'title'],
    [{ title: 'x' }, 'customer'],
    [{ title: 'x', customer_id: CUS_A1, customer: { name: '고객' } }, 'customer'],
    [{ title: 'x', customer_id: 'nope' }, 'customer_id'],
    [{ title: 'x', customer: '고객' }, 'customer'],
    [{ title: 'x', customer: { name: '' } }, 'customer.name'],
    [{ title: 'x', customer: { name: '가'.repeat(51) } }, 'customer.name'],
    [{ title: 'x', customer: { name: '고객', phone: '전화' } }, 'customer.phone'],
    [{ title: 'x', customer: { name: '고객', phone: 1012345678 } }, 'customer.phone'],
  ]) {
    const r = await create(fake, body);
    assert.equal(r.status, 422, JSON.stringify(body));
    if (field) assert.equal(r.json.details.field, field, JSON.stringify(body));
  }
  assert.equal(writesOf(fake).length, 0);
});

test('만들기 — 프로젝트를 못 만들면 이번에 만든 고객 행을 지운다', async () => {
  const fake = fakeOf({
    before: (method, table) =>
      method === 'POST' && table === 'projects'
        ? new Response(JSON.stringify({ message: 'boom' }), { status: 500 })
        : null,
  });
  const r = await create(fake, { title: 'x', customer: { name: '고객' } });
  assert.equal(r.status >= 500, true);
  assert.equal(fake.db.customers.length, 2, '만든 고객 행은 지웠다');
});

// ── 설계 잇기 ──────────────────────────────────────────────────

test('만들기 — 같은 X-Idempotency-Key 는 한 번만 (두 번째 200 · 같은 프로젝트 · 고객도 하나), 키 없으면 따로, 틀린 키 422', async () => {
  const fake = fakeOf();
  const body = { title: '거실장', customer: { name: '박고객', phone: '' } };
  const key = { 'X-Idempotency-Key': 'act:00000000-0000-4000-8000-000000000001' };
  const a = await create(fake, body, OWNER_A, key);
  assert.equal(a.status, 201, JSON.stringify(a.json));
  assert.equal(a.json.data.reused, false);
  const b = await create(fake, body, OWNER_A, key);
  assert.equal(b.status, 200);
  assert.deepEqual(b.json.data, { ...a.json.data, reused: true });
  assert.equal(fake.db.projects.filter((p) => p.title === '거실장').length, 1);
  assert.equal(fake.db.customers.filter((c) => c.name === '박고객').length, 1);
  // 다른 업체는 같은 키도 따로
  const other = await create(fake, { title: '거실장', customer_id: CUS_B1 }, OWNER_B, key);
  assert.equal(other.status, 201);
  // 키가 없으면 예전처럼 부를 때마다
  await create(fake, body);
  assert.equal(fake.db.projects.filter((p) => p.title === '거실장' && p.company_id === A).length, 2);
  const bad = await create(fake, body, OWNER_A, { 'X-Idempotency-Key': 'bad key!' });
  assert.equal(bad.status, 422);
});

test('잇기 — 대표가 같은 업체 프로젝트에 잇고 풀기, 같은 값이면 쓰지 않는다', async () => {
  const fake = fakeOf();
  const r = await link(fake, D_A_STAFF, { project_id: PRJ_A1 });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.data, { design_id: D_A_STAFF, project_id: PRJ_A1 });
  assert.equal(fake.db.designs.find((d) => d.id === D_A_STAFF).project_id, PRJ_A1);
  const before = writesOf(fake).length;
  const same = await link(fake, D_A_STAFF, { project_id: PRJ_A1 });
  assert.equal(same.status, 200);
  assert.equal(writesOf(fake).length, before, '같은 프로젝트면 쓰지 않는다');
  const off = await link(fake, D_A_STAFF, { project_id: null });
  assert.equal(off.status, 200);
  assert.equal(fake.db.designs.find((d) => d.id === D_A_STAFF).project_id, null);
});

test('잇기 — 설계를 만든 직원은 되고, 다른 직원 · 다른 업체는 403', async () => {
  const fake = fakeOf();
  const maker = await link(fake, D_A_STAFF, { project_id: PRJ_A1 }, STAFF_A);
  assert.equal(maker.status, 200);
  const other = await link(fake, D_A_STAFF, { project_id: PRJ_A2 }, STAFF_A2);
  assert.equal(other.status, 403);
  assert.equal(other.json.code, 'not_linker');
  const b = await link(fake, D_A_STAFF, { project_id: PRJ_A2 }, OWNER_B);
  assert.equal(b.status, 403);
  assert.equal(fake.db.designs.find((d) => d.id === D_A_STAFF).project_id, PRJ_A1);
});

test('잇기 — 다른 업체 프로젝트 · 없는 프로젝트 404, 수주가 생긴 설계 409 has_order', async () => {
  const fake = fakeOf();
  const cross = await link(fake, D_A_STAFF, { project_id: PRJ_B1 });
  assert.equal(cross.status, 404);
  const gone = await link(fake, D_A_STAFF, { project_id: rid(99) });
  assert.equal(gone.status, 404);
  const ordered = await link(fake, D_A_ORDER, { project_id: PRJ_A2 });
  assert.equal(ordered.status, 409);
  assert.equal(ordered.json.code, 'has_order');
  const unlink = await link(fake, D_A_ORDER, { project_id: null });
  assert.equal(unlink.status, 409, '풀기도 수주 전까지만');
  assert.equal(writesOf(fake).length, 0);
});

test('잇기 — 다담 공장 설계: 대표 · 관리자만, 설계를 만든 일반 고객은 403', async () => {
  const fake = fakeOf();
  const customer = await link(fake, D_HQ_CUSTOMER, { project_id: PRJ_F1 }, CUSTOMER);
  assert.equal(customer.status, 403);
  assert.equal(customer.json.code, 'not_linker');
  const owner = await link(fake, D_HQ_OWNER, { project_id: PRJ_F1 }, FACTORY_OWNER);
  assert.equal(owner.status, 200);
  const admin = await link(fake, D_HQ_CUSTOMER, { project_id: PRJ_F1 }, ADMIN);
  assert.equal(admin.status, 200);
  assert.equal(fake.db.designs.find((d) => d.id === D_HQ_CUSTOMER).project_id, PRJ_F1);
});

test('잇기 — expect_project_id: 그 사이 바뀌었으면 409 stale (쓰지 않음), 이미 바라는 프로젝트면 200, 틀린 값 422', async () => {
  const fake = fakeOf();
  const ok = await link(fake, D_A_STAFF, { project_id: PRJ_A1, expect_project_id: null });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  // 끊겨 다시 보낸 승인 — 이미 PRJ_A1 이라 그대로 성공
  const again = await link(fake, D_A_STAFF, { project_id: PRJ_A1, expect_project_id: null });
  assert.equal(again.status, 200);
  // 카드는 「안 이은 설계」로 봤는데 지금은 PRJ_A1 — 풀지 않는다
  const before = writesOf(fake).length;
  const stale = await link(fake, D_A_STAFF, { project_id: null, expect_project_id: null });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, 'stale');
  assert.equal(writesOf(fake).length, before);
  assert.equal(fake.db.designs.find((d) => d.id === D_A_STAFF).project_id, PRJ_A1);
  const bad = await link(fake, D_A_STAFF, { project_id: null, expect_project_id: 'x' });
  assert.equal(bad.status, 422);
});

test('설계 목록 — 내 업체 설계만 최근 고친 순, 이은 프로젝트 · 수주 여부, 직원도 본다 · 다담 본사는 403', async () => {
  const fake = fakeOf();
  fake.db.designs.forEach((d, i) => {
    d.name = '설계 ' + (i + 1);
    d.updated_at = at(10 + i);
  });
  const r = await call(fake, '/company/designs', STAFF_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const items = r.json.data.items;
  assert.ok(items.every((d) => fake.db.designs.find((x) => x.id === d.id).company_id === A));
  assert.deepEqual(
    items.map((d) => d.id),
    [rid(26), rid(25), D_A_ORDER, D_A_STAFF]
  );
  assert.deepEqual(items.find((d) => d.id === D_A_ORDER), {
    id: D_A_ORDER,
    name: '설계 2',
    project_id: PRJ_A1,
    created_at: null,
    updated_at: at(11),
    has_order: true,
  });
  assert.equal(items.find((d) => d.id === D_A_STAFF).has_order, false);
  const platform = await call(fake, '/company/designs', PLATFORM_STAFF);
  assert.equal(platform.status, 403);
});

test('잇기 — 틀린 본문 422, 없는 설계 404', async () => {
  const fake = fakeOf();
  for (const body of [null, {}, { project_id: 'nope' }, { project_id: 7 }]) {
    const r = await link(fake, D_A_STAFF, body);
    assert.equal(r.status, 422, JSON.stringify(body));
    assert.equal(r.json.details.field, 'project_id');
  }
  assert.equal((await link(fake, rid(98), { project_id: PRJ_A1 })).status, 404);
  assert.equal((await link(fake, 'not-a-uuid', { project_id: PRJ_A1 })).status, 404);
});

// ── 담당자 (DB 0042, 2026-11-06 작업 분배 ①~④) ─────────────────────────────

test('목록 — 담당자 · 지금 구성원(역할 → 이름 차례), 직원도 본다', async () => {
  const fake = fakeOf();
  const r = await call(fake, '/company/projects', STAFF_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const d = r.json.data;
  assert.equal(d.assignee_ready, true);
  assert.deepEqual(d.members.map((m) => [m.user_id, m.name, m.role]), [
    [OWNER_A, '가대표', 'owner'],
    [MANAGER_A, '다실장', 'manager'],
    [STAFF_A, '나직원', 'staff'],
    [STAFF_A2, null, 'staff'],
  ]);
  const by = Object.fromEntries(d.items.map((p) => [p.id, p.assignee]));
  assert.deepEqual(by[PRJ_A1], { user_id: STAFF_A, name: '나직원', role: 'staff' });
  assert.equal(by[PRJ_A2], null);
});

test('목록 — DB 0042 전이면 담당자 없이 (assignee_ready false)', async () => {
  const fake = fakeOf({
    before: (method, table, params) =>
      method === 'GET' && table === 'projects' && String(params.get('select') || '').includes('assignee_id')
        ? new Response(JSON.stringify({ code: '42703', message: 'column projects.assignee_id does not exist' }), { status: 400, headers: { 'Content-Type': 'application/json' } })
        : null,
  });
  const r = await call(fake, '/company/projects', OWNER_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.assignee_ready, false);
  assert.ok(r.json.data.items.every((p) => p.assignee === null));
});

test('담당자 정하기 — 대표 · 실장만, 지금 구성원만, 같으면 그대로, 본 담당자가 바뀌었으면 409 stale, 비우기', async () => {
  const fake = fakeOf();
  const put = (id, body, token = OWNER_A) => call(fake, `/company/projects/${id}/assignee`, token, { method: 'PUT', body });
  const ok = await put(PRJ_A2, { assignee_id: MANAGER_A });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.data.assignee_id, MANAGER_A);
  const row = fake.db.projects.find((p) => p.id === PRJ_A2);
  assert.deepEqual([row.assignee_id, row.assigned_by], [MANAGER_A, OWNER_A]);

  const staff = await put(PRJ_A2, { assignee_id: STAFF_A }, STAFF_A);
  assert.deepEqual([staff.status, staff.json.code], [403, 'not_manager']);
  const outsider = await put(PRJ_A2, { assignee_id: OWNER_B });
  assert.deepEqual([outsider.status, outsider.json.details && outsider.json.details.code], [422, 'not_member']);
  const other = await put(PRJ_B1, { assignee_id: OWNER_A });
  assert.equal(other.status, 404, '남의 업체 프로젝트');
  const bad = await put(PRJ_A2, { assignee: MANAGER_A });
  assert.equal(bad.status, 422);

  const writes = fake.calls.filter((c) => c.method === 'PATCH' && c.table === 'projects').length;
  const same = await put(PRJ_A2, { assignee_id: MANAGER_A, expect_assignee_id: null }, MANAGER_A);
  assert.equal(same.status, 200, '이미 그 사람이면 그대로 성공');
  assert.equal(fake.calls.filter((c) => c.method === 'PATCH' && c.table === 'projects').length, writes, '쓰지 않는다');
  const stale = await put(PRJ_A2, { assignee_id: STAFF_A, expect_assignee_id: null });
  assert.deepEqual([stale.status, stale.json.code], [409, 'stale']);
  const moved = await put(PRJ_A2, { assignee_id: STAFF_A, expect_assignee_id: MANAGER_A });
  assert.equal(moved.status, 200);
  const cleared = await put(PRJ_A2, { assignee_id: null });
  assert.equal(cleared.status, 200);
  assert.equal(fake.db.projects.find((p) => p.id === PRJ_A2).assignee_id, null);
});

test('담당자 후보 — 진행 중 담당이 적은 사람 → 이레 안 일정이 적은 사람 → 이름(없으면 뒤), 대표 · 실장만', async () => {
  const fake = fakeOf();
  const r = await call(fake, `/company/projects/${PRJ_A2}/assignee-candidates`, MANAGER_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const d = r.json.data;
  assert.deepEqual([d.project_id, d.assignee_id, d.days], [PRJ_A2, null, CANDIDATE_DAYS]);
  assert.deepEqual(d.candidates.map((c) => [c.user_id, c.active_projects, c.week_schedules]), [
    [OWNER_A, 0, 0],
    [MANAGER_A, 0, 0],
    [STAFF_A2, 0, 0],
    [STAFF_A, 1, 1],
  ]);
  const staff = await call(fake, `/company/projects/${PRJ_A2}/assignee-candidates`, STAFF_A);
  assert.deepEqual([staff.status, staff.json.code], [403, 'not_manager']);
});

test('추천 차례 (순수) — 담당 수 → 일정 수 → 이름', () => {
  const members = [
    { user_id: 'u1', name: '다', role: 'staff' },
    { user_id: 'u2', name: '가', role: 'staff' },
    { user_id: 'u3', name: '나', role: 'owner' },
  ];
  const projects = [{ id: 'p1', assignee_id: 'u2' }, { id: 'p2', assignee_id: 'u1' }];
  const designs = [{ id: 'd1', project_id: 'p1' }, { id: 'd2', project_id: 'p2' }];
  const schedules = [{ design_id: 'd1' }, { design_id: 'd1' }];
  assert.deepEqual(rankCandidates(members, projects, schedules, designs).map((c) => [c.user_id, c.active_projects, c.week_schedules]), [
    ['u3', 0, 0],
    ['u1', 1, 0],
    ['u2', 1, 2],
  ]);
});

// ── 지금 단계 · 다음 할 일 (pipeline.js 판정 · company-pipeline.js 가 값을 모은다 — 2026-11-21 「프로젝트 한 길」) ──

/** 그 프로젝트 줄의 [step, next.key, next.go] + next · role */
async function flowOf(fake, token, id) {
  const r = await call(fake, '/company/projects', token);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const p = r.json.data.items.find((x) => x.id === id);
  const n = p.next || null;
  return { brief: [p.step, n && n.key, n && n.go], next: n, role: r.json.data.role };
}
const draftRow = (company_id, id, extra = {}) => ({
  company_id,
  id,
  created_by: null,
  updated_at: at(20),
  discarded_at: null,
  summary: {},
  ...extra,
});

test('목록 — 지금 단계 step · 다음 할 일 next · 내 직책 role: 설계 전 → 플래너 초안 → 앱으로 보낸 설계', async () => {
  const fake = fakeOf();
  let f = await flowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.equal(f.role, 'owner');
  assert.deepEqual(f.brief, ['consult', 'design_start', `planner?project=${PRJ_F1}`]);
  assert.deepEqual(Object.keys(f.next).sort(), ['allowed', 'go', 'key', 'label', 'since', 'wait']);
  assert.equal(f.next.label, '설계 시작');
  // 플래너에 저장만 했다 — 요약의 projectId 로 잇는다 (가장 최근에 고친 초안, 버린 것 · 다른 업체 것은 빼고)
  fake.db.planner_drafts.push(
    draftRow(FACTORY, 'd-0', { created_by: FACTORY_OWNER, summary: { projectId: PRJ_F1 } }),
    draftRow(FACTORY, 'd-1', { created_by: FACTORY_OWNER, updated_at: at(21), summary: { projectId: PRJ_F1 } }),
    draftRow(FACTORY, 'd-gone', { updated_at: at(28), discarded_at: at(28), summary: { projectId: PRJ_F1 } }),
    draftRow(A, 'd-other', { updated_at: at(29), summary: { projectId: PRJ_F1 } })
  );
  f = await flowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual(f.brief, ['design', 'design', 'planner?draft=d-1']);
  // 앱으로 보냈다 — 설계가 프로젝트에 이어졌다 → 견적 내기 (그 설계의 원본 초안으로)
  fake.db.designs.push({
    id: rid(71),
    company_id: FACTORY,
    user_id: FACTORY_OWNER,
    project_id: PRJ_F1,
    source: 'planner-lite',
    source_ref: 'd-0',
  });
  f = await flowOf(fake, FACTORY_OWNER, PRJ_F1);
  // 품목이 둘이다 (2026-11-23 품목 줄) — d-0 은 보냈고 d-1 은 아직 그리는 중. 둘 다 「설계」 단계라 가장 최근에 만진 d-1 의 「설계 이어서」가 프로젝트의 다음 할 일이다
  //   (예전에는 「견적 내기」가 엉뚱하게 d-1 을 열었다). d-0 의 「견적 내기」는 품목 줄에 있다
  assert.deepEqual(f.brief, ['design', 'design', 'planner?draft=d-1']);
  // 요약에 프로젝트가 없어도 보낸 설계의 원본(source_ref)으로 초안을 찾는다 — 이 기능 전에 보낸 설계
  for (const d of fake.db.planner_drafts) d.summary = {};
  f = await flowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual(f.brief, ['design', 'quote', 'planner?draft=d-0']);
  // 끝난 프로젝트 — 끝, 할 일 없음
  const closed = await flowOf(fake, OWNER_A, PRJ_A2);
  assert.deepEqual(closed.brief, ['done', null, null]);
});

// ── 품목 줄 (2026-11-23 대표님 「워크플로우를 현재 변경된 프로젝트 지정에 맞게 변경」 — 단계 = 가장 늦은 품목, 견적 · 계약은 품목마다) ──
/** 그 프로젝트의 줄 — 목록 응답 그대로 */
async function rowOf(fake, token, id) {
  const r = await call(fake, '/company/projects', token);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.data.items.find((x) => x.id === id);
}
/** 고객 확인서(견적) 한 장 — 그 설계의 것 */
const quoteDoc = (id, designId, extra = {}) => ({
  id,
  design_id: designId,
  doc_type: 'customer_confirmation',
  status: 'issued',
  decision: null,
  decided_at: null,
  first_viewed_at: null,
  view_count: 0,
  expires_at: '2099-01-01T00:00:00Z',
  superseded_by: null,
  created_at: at(11),
  ...extra,
});
const itemBrief = (p) => (p.items || []).map((x) => [x.label, x.step, x.next && x.next.key, x.next && x.next.go]);

test('품목 줄 — 품목이 하나면 예전 그대로이고 items 에 한 줄, 품목이 없으면 items 칸이 없다', async () => {
  const fake = fakeOf();
  assert.equal('items' in (await rowOf(fake, FACTORY_OWNER, PRJ_F1)), false);
  fake.db.planner_drafts.push(draftRow(FACTORY, 'd-sink', { item: 'sink', name: '예시 주방 · 싱크대', created_by: FACTORY_OWNER, created_at: at(10), summary: { projectId: PRJ_F1 } }));
  const p = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual([p.step, p.next.key, p.next.go], ['design', 'design', 'planner?draft=d-sink']);
  assert.equal('item' in p.next, false, '품목이 하나면 다음 할 일에 품목 이름을 붙이지 않는다');
  assert.deepEqual(p.items, [
    { key: 'draft:d-sink', label: '싱크대', step: 'design', step_label: '설계', next: p.next, draft_id: 'd-sink', design_id: null, order_id: null },
  ]);
});

test('품목 줄 — 싱크대는 생산 중 · 붙박이장은 아직 설계: 프로젝트는 「설계」, 다음 할 일은 붙박이장 것, 품목마다 제 다음 할 일', async () => {
  const fake = fakeOf();
  const D_SINK = rid(171);
  const DOC = rid(172);
  const O_SINK = rid(173);
  fake.db.planner_drafts.push(
    draftRow(FACTORY, 'd-sink', { item: 'sink', name: '예시 주방 · 싱크대', created_by: FACTORY_OWNER, created_at: at(10), updated_at: at(12), summary: { projectId: PRJ_F1 } }),
    draftRow(FACTORY, 'd-ward', { item: 'wardrobe', name: '예시 주방 · 붙박이장 안방', created_by: FACTORY_OWNER, created_at: at(15), updated_at: at(16), summary: { projectId: PRJ_F1 } })
  );
  fake.db.designs.push({ id: D_SINK, company_id: FACTORY, user_id: FACTORY_OWNER, project_id: PRJ_F1, name: '예시 주방 · 싱크대', source: 'planner-lite', source_ref: 'd-sink', created_at: at(12) });
  fake.db.design_documents.push(quoteDoc(DOC, D_SINK, { created_at: at(13), decision: 'approved', decided_at: at(14) }));
  fake.db.orders.push({ id: O_SINK, company_id: FACTORY, project_id: PRJ_F1, design_id: D_SINK, document_id: DOC, order_no: 'SO-1', status: 'in_production', ordered_at: at(14), created_at: at(14) });

  const p = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  // 가장 늦은 품목 = 붙박이장(설계). 예전에는 수주 하나만 따라가 「생산 · 배송으로 넘기기」였고 붙박이장은 보이지 않았다
  assert.deepEqual([p.step, p.next.key, p.next.go, p.next.item], ['design', 'design', 'planner?draft=d-ward', '붙박이장 안방']);
  assert.deepEqual(itemBrief(p), [
    // 싱크대 설계에 설치 일정이 아직 없다 — 「설치로 넘기기」 앞에 「설치일 정하기」 (2026-12-04 4차)
    ['싱크대', 'make', 'install_date', `order:${O_SINK}`],
    ['붙박이장 안방', 'design', 'design', 'planner?draft=d-ward'],
  ]);
  assert.deepEqual(p.items.map((x) => [x.draft_id, x.design_id, x.order_id]), [
    ['d-sink', D_SINK, O_SINK],
    ['d-ward', null, null],
  ]);
  // 싱크대 설치 일정을 잡았다(취소한 일정 · 실측 일정은 세지 않는다) — 이제 「설치로 넘기기」
  fake.db.design_schedules.push(
    { id: rid(178), design_id: D_SINK, type: 'installation', status: 'cancelled', scheduled_at: at(30) },
    { id: rid(179), design_id: D_SINK, type: 'measurement', status: 'scheduled', scheduled_at: at(30) }
  );
  assert.deepEqual(itemBrief(await rowOf(fake, FACTORY_OWNER, PRJ_F1))[0], ['싱크대', 'make', 'install_date', `order:${O_SINK}`]);
  fake.db.design_schedules.push({ id: rid(180), design_id: D_SINK, type: 'installation', status: 'scheduled', scheduled_at: at(31) });
  assert.deepEqual(itemBrief(await rowOf(fake, FACTORY_OWNER, PRJ_F1))[0], ['싱크대', 'make', 'deliver', `order:${O_SINK}`]);

  // 붙박이장도 보내고 견적을 냈다 (답 기다림) — 프로젝트는 「견적」, 싱크대는 그대로 생산
  const D_WARD = rid(174);
  const DOC_W = rid(175);
  fake.db.designs.push({ id: D_WARD, company_id: FACTORY, user_id: FACTORY_OWNER, project_id: PRJ_F1, name: '예시 주방 · 붙박이장 안방', source: 'planner-lite', source_ref: 'd-ward', created_at: at(17) });
  fake.db.design_documents.push(quoteDoc(DOC_W, D_WARD, { created_at: at(18) }));
  let q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual([q.step, q.next.key, q.next.wait, q.next.item], ['quote', 'customer', true, '붙박이장 안방']);
  // 승인 — 붙박이장의 「계약 만들기」가 그 견적으로 뜬다 (예전에는 수주가 하나라도 있으면 줄에서 사라졌다)
  fake.db.design_documents.find((d) => d.id === DOC_W).decision = 'approved';
  fake.db.design_documents.find((d) => d.id === DOC_W).decided_at = at(19);
  q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual([q.step, q.next.key, q.next.act], ['quote', 'order', { kind: 'order', document_id: DOC_W }]);

  // 붙박이장 수주가 생겼다(접수) — 단계가 뒤로 가지 않는다: 프로젝트는 더 늦은 붙박이장의 「계약」, 싱크대의 배송은 품목 줄에 그대로
  const O_WARD = rid(176);
  fake.db.orders.push({ id: O_WARD, company_id: FACTORY, project_id: PRJ_F1, design_id: D_WARD, document_id: DOC_W, order_no: 'SO-2', status: 'confirmed', ordered_at: at(20), created_at: at(20) });
  q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual([q.step, q.next.key, q.next.go], ['contract', 'deposit', `order:${O_WARD}`]);
  assert.deepEqual(itemBrief(q), [
    ['싱크대', 'make', 'deliver', `order:${O_SINK}`],
    ['붙박이장 안방', 'contract', 'deposit', `order:${O_WARD}`],
  ]);
  // 계약금은 수주마다 묻는다 — 품목마다의 수주를 한 번에
  const asked = fake.calls.filter((c) => c.table === 'order_payments' && c.method === 'GET').map((c) => c.params.get('order_id'));
  assert.ok(asked.some((v) => v.includes(O_WARD)), JSON.stringify(asked));

  // 싱크대가 먼저 끝났다 — 프로젝트는 끝나지 않는다 (붙박이장이 남았다). 예전에는 프로젝트 전체가 「끝」이 되고 다음 할 일이 사라졌다
  Object.assign(fake.db.orders.find((o) => o.id === O_SINK), { status: 'completed', delivered_at: at(21), completed_at: AFTER_REPORT_FROM });
  q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual([q.step, q.next.key, q.next.go], ['contract', 'deposit', `order:${O_WARD}`]);
  // 끝난 싱크대 — 설치 완료 보고가 없으면 그 품목 줄에 「완료 보고」 (2026-12-04 4차), 보고가 있으면 할 일 없음
  assert.deepEqual(itemBrief(q)[0], ['싱크대', 'done', 'report', `order:${O_SINK}`]);
  fake.db.order_reports.push({ id: rid(181), company_id: FACTORY, order_id: O_SINK, kind: 'install_done', note: null, photos: [], created_at: at(22) });
  q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual(itemBrief(q)[0], ['싱크대', 'done', null, null]);
  // 끝난 싱크대에 안 받은 잔금 줄 — 그 품목 줄에 「잔금 입금 적기」
  fake.db.order_payments.push({ id: rid(177), order_id: O_SINK, stage: 'balance', paid_on: null });
  q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual(itemBrief(q)[0], ['싱크대', 'done', 'balance', `order:${O_SINK}`]);
  assert.equal(q.next.key, 'deposit', '프로젝트의 다음 할 일은 늦은 품목 것 그대로');

  // 붙박이장까지 끝나면 프로젝트가 끝 — 남은 잔금이 다음 할 일
  Object.assign(fake.db.orders.find((o) => o.id === O_WARD), { status: 'completed', delivered_at: at(23), completed_at: AFTER_REPORT_FROM });
  q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual([q.step, q.next.key, q.next.item], ['done', 'balance', '싱크대']);
  // 붙박이장은 아직 설치 완료 보고가 없다 — 그 품목 줄에 「완료 보고」
  assert.deepEqual(itemBrief(q)[1], ['붙박이장 안방', 'done', 'report', `order:${O_WARD}`]);
});

test('품목 줄 — 계약금은 프로젝트 기준: 다른 품목이 계약금을 받았으면 이 품목 줄에 「계약금 입금 적기」가 뜨지 않는다 (2026-12-10 결정 r2)', async () => {
  const fake = fakeOf();
  const D_SINK = rid(191);
  const D_WARD = rid(192);
  const O_SINK = rid(193);
  const O_WARD = rid(194);
  fake.db.planner_drafts.push(
    draftRow(FACTORY, 'd-sink', { item: 'sink', name: '예시 주방 · 싱크대', created_by: FACTORY_OWNER, created_at: at(10), updated_at: at(12), summary: { projectId: PRJ_F1 } }),
    draftRow(FACTORY, 'd-ward', { item: 'wardrobe', name: '예시 주방 · 붙박이장 안방', created_by: FACTORY_OWNER, created_at: at(15), updated_at: at(16), summary: { projectId: PRJ_F1 } })
  );
  fake.db.designs.push(
    { id: D_SINK, company_id: FACTORY, user_id: FACTORY_OWNER, project_id: PRJ_F1, name: '예시 주방 · 싱크대', source: 'planner-lite', source_ref: 'd-sink', created_at: at(12) },
    { id: D_WARD, company_id: FACTORY, user_id: FACTORY_OWNER, project_id: PRJ_F1, name: '예시 주방 · 붙박이장 안방', source: 'planner-lite', source_ref: 'd-ward', created_at: at(17) }
  );
  fake.db.design_documents.push(
    quoteDoc(rid(195), D_SINK, { created_at: at(13), decision: 'approved', decided_at: at(14) }),
    quoteDoc(rid(196), D_WARD, { created_at: at(18), decision: 'approved', decided_at: at(19) })
  );
  fake.db.orders.push(
    { id: O_SINK, company_id: FACTORY, project_id: PRJ_F1, design_id: D_SINK, document_id: rid(195), order_no: 'SO-1', status: 'confirmed', ordered_at: at(14), created_at: at(14) },
    { id: O_WARD, company_id: FACTORY, project_id: PRJ_F1, design_id: D_WARD, document_id: rid(196), order_no: 'SO-2', status: 'confirmed', ordered_at: at(20), created_at: at(20) }
  );
  // 계약금 줄이 둘 다 아직 — 두 품목 모두 「계약금 입금 적기」
  fake.db.order_payments.push(
    { id: rid(197), order_id: O_SINK, stage: 'deposit', paid_on: null },
    { id: rid(198), order_id: O_WARD, stage: 'deposit', paid_on: null }
  );
  let q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual(itemBrief(q), [
    ['싱크대', 'contract', 'deposit', `order:${O_SINK}`],
    ['붙박이장 안방', 'contract', 'deposit', `order:${O_WARD}`],
  ]);
  // 싱크대에만 계약금이 들어왔다 — 프로젝트 기준이라 붙박이장 줄도 「생산 시작」 (예전에는 붙박이장 줄에 「계약금 입금 적기」가 남았다)
  fake.db.order_payments.find((p) => p.order_id === O_SINK).paid_on = '2026-10-11';
  q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual(itemBrief(q), [
    ['싱크대', 'contract', 'produce', `order:${O_SINK}`],
    ['붙박이장 안방', 'contract', 'produce', `order:${O_WARD}`],
  ]);
  assert.equal(q.next.key, 'produce');
  assert.equal(q.deposit_paid, true);
  // 싱크대가 생산 중으로 넘어가도 (계약금 줄은 접수 수주만 묻는 첫 물음에서 빠진다) 붙박이장은 그대로 「생산 시작」
  fake.db.orders.find((o) => o.id === O_SINK).status = 'in_production';
  q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual(itemBrief(q)[1], ['붙박이장 안방', 'contract', 'produce', `order:${O_WARD}`]);
  // 계약금을 받은 수주가 취소되면 프로젝트 기준에서도 빠진다 — 붙박이장은 다시 「계약금 입금 적기」
  fake.db.orders.find((o) => o.id === O_SINK).status = 'cancelled';
  q = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual(itemBrief(q)[1], ['붙박이장 안방', 'contract', 'deposit', `order:${O_WARD}`]);
});

test('품목 줄 — 같은 품목이 둘이면 이름으로 가르고(없으면 번호), 대표 승인이 걸린 품목이 있으면 그것부터', async () => {
  const fake = fakeOf();
  fake.db.planner_drafts.push(
    draftRow(FACTORY, 'd-w1', { item: 'wardrobe', name: '손으로 적은 옛 이름', created_by: FACTORY_OWNER, created_at: at(10), summary: { projectId: PRJ_F1 } }),
    draftRow(FACTORY, 'd-w2', { item: 'wardrobe', name: '예시 · 붙박이장', created_by: FACTORY_OWNER, created_at: at(11), summary: { projectId: PRJ_F1 } }),
    draftRow(FACTORY, 'd-w3', { item: 'wardrobe', name: '예시 · 붙박이장 작은방', created_by: FACTORY_OWNER, created_at: at(12), updated_at: at(25), summary: { projectId: PRJ_F1 } })
  );
  let p = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual(p.items.map((x) => x.label), ['붙박이장', '붙박이장 2', '붙박이장 작은방']);
  // 모두 「설계」 — 가장 최근에 만진 줄(작은방)이 다음 할 일
  assert.deepEqual([p.step, p.next.go, p.next.item], ['design', 'planner?draft=d-w3', '붙박이장 작은방']);

  // 첫 품목에 수주가 있고 대표 승인이 걸렸다 — 어느 품목이든 승인이 먼저다
  const D1 = rid(181);
  const DOC1 = rid(182);
  const O1 = rid(183);
  fake.db.designs.push({ id: D1, company_id: FACTORY, user_id: FACTORY_OWNER, project_id: PRJ_F1, name: '손으로 적은 옛 이름', source: 'planner-lite', source_ref: 'd-w1', created_at: at(13) });
  fake.db.design_documents.push(quoteDoc(DOC1, D1, { created_at: at(13), decision: 'approved', decided_at: at(14) }));
  fake.db.orders.push({ id: O1, company_id: FACTORY, project_id: PRJ_F1, design_id: D1, document_id: DOC1, order_no: 'SO-9', status: 'in_production', ordered_at: at(14), created_at: at(14) });
  fake.db.order_events.push({ id: rid(184), company_id: FACTORY, order_id: O1, kind: 'status', state: 'pending', created_at: at(15) });
  p = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual([p.step, p.next.key, p.next.go, p.next.item], ['design', 'approve', `order:${O1}`, '붙박이장']);
});

test('품목 줄 — 예전 상세설계의 설계 둘(1안 · 2안)은 품목으로 세지 않는다 (예전 판정 그대로)', async () => {
  const fake = fakeOf();
  fake.db.designs.push(
    { id: rid(191), company_id: FACTORY, user_id: FACTORY_OWNER, project_id: PRJ_F1, name: '주방 1안', source: null, source_ref: null, created_at: at(10) },
    { id: rid(192), company_id: FACTORY, user_id: FACTORY_OWNER, project_id: PRJ_F1, name: '주방 2안', source: null, source_ref: null, created_at: at(11) }
  );
  const p = await rowOf(fake, FACTORY_OWNER, PRJ_F1);
  assert.deepEqual([p.step, p.next.key, p.next.go, 'items' in p], ['design', 'quote', 'p-design', false]);
});

test('목록 — 견적: 가장 새 살아 있는 확인서로 (밀린 판 · 거둔 것 뺌) 답 기다림 → 승인이면 계약 만들기 → 그 수주가 취소됐으면 다시 못 만든다', async () => {
  const fake = fakeOf();
  const D_B = rid(27);
  fake.db.designs.push({ id: D_B, company_id: B, user_id: OWNER_B, project_id: PRJ_B1 });
  const doc = (id, extra) => ({
    id,
    design_id: D_B,
    doc_type: 'customer_confirmation',
    status: 'issued',
    decision: null,
    decided_at: null,
    first_viewed_at: null,
    view_count: 0,
    expires_at: '2099-01-01T00:00:00Z',
    superseded_by: null,
    created_at: at(11),
    ...extra,
  });
  fake.db.design_documents.push(
    doc(rid(51), { status: 'superseded', superseded_by: rid(52), created_at: at(10) }),
    doc(rid(52), { status: 'viewed', view_count: 2, first_viewed_at: at(12), created_at: at(11) }),
    doc(rid(53), { status: 'revoked', created_at: at(13) })
  );
  let f = await flowOf(fake, OWNER_B, PRJ_B1);
  assert.deepEqual(f.brief, ['quote', 'customer', 'p-quote']);
  assert.deepEqual([f.next.wait, f.next.views, f.next.since], [true, 2, at(11)]);
  // 고객 승인 — 그 문서로 계약(수주)을 만든다
  Object.assign(fake.db.design_documents.find((d) => d.id === rid(52)), {
    status: 'approved',
    decision: 'approved',
    decided_at: at(14),
  });
  f = await flowOf(fake, OWNER_B, PRJ_B1);
  assert.deepEqual(f.brief, ['quote', 'order', 'p-quote']);
  assert.deepEqual(f.next.act, { kind: 'order', document_id: rid(52) });
  // 확인서에 고객 금액(totals.total)이 있으면 「계약 만들기」에 같이 싣는다 — 확인 창이 금액을 적는다 (2026-12-07 6차 리허설 D7)
  fake.db.design_documents.find((d) => d.id === rid(52)).totals = { subtotal: 1255800, vat: 125580, total: 1381380 };
  f = await flowOf(fake, OWNER_B, PRJ_B1);
  assert.deepEqual(f.next.act, { kind: 'order', document_id: rid(52), total: 1381380 });
  delete fake.db.design_documents.find((d) => d.id === rid(52)).totals;
  // 승인 뒤 새 판을 냈으면(밀림) 새 판이 기준이다
  fake.db.design_documents.find((d) => d.id === rid(52)).superseded_by = rid(54);
  fake.db.design_documents.push(doc(rid(54), { created_at: at(15) }));
  f = await flowOf(fake, OWNER_B, PRJ_B1);
  assert.deepEqual(f.brief, ['quote', 'customer', 'p-quote']);
  fake.db.design_documents.pop();
  fake.db.design_documents.find((d) => d.id === rid(52)).superseded_by = null;
  // 그 문서의 수주가 취소됐다 — 문서 하나에 수주 하나
  fake.db.orders.push({ id: rid(34), company_id: B, project_id: PRJ_B1, document_id: rid(52), status: 'cancelled' });
  f = await flowOf(fake, OWNER_B, PRJ_B1);
  assert.deepEqual(f.brief, ['quote', 'order_dead', 'p-contract']);
  assert.equal(f.next.wait, true);
});

test('목록 — 계약 → 생산 → 설치 → 끝: 계약금(수금 기록의 계약금 줄) · 대표 승인 기다림 · 처리 중 A/S', async () => {
  const fake = fakeOf();
  const O = rid(31);
  const go = `order:${O}`;
  // 접수 — 계약금 줄이 없거나 아직이면 입금 적기 (대표 · 실장), 직원은 할 수 없다고만 알린다
  let f = await flowOf(fake, OWNER_A, PRJ_A1);
  assert.deepEqual(f.brief, ['contract', 'deposit', go]);
  assert.equal(f.next.allowed, true);
  let s = await flowOf(fake, STAFF_A, PRJ_A1);
  assert.deepEqual([s.role, s.next.key, s.next.allowed], ['staff', 'deposit', false]);
  fake.db.order_payments.push({ id: rid(81), order_id: O, stage: 'deposit', paid_on: null });
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['contract', 'deposit', go]);
  // 중도금 · 잔금 줄은 보지 않는다
  fake.db.order_payments.push({ id: rid(82), order_id: O, stage: 'balance', paid_on: '2026-10-12' });
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['contract', 'deposit', go]);
  // 계약금 입금 — 팩토리는 생산 시작 (직원도)
  fake.db.order_payments[0].paid_on = '2026-10-11';
  s = await flowOf(fake, STAFF_A, PRJ_A1);
  assert.deepEqual([...s.brief, s.next.allowed], ['contract', 'produce', go, true]);
  // 계약금을 받았다 — 줄에 deposit_paid (화면이 그 줄에는 보류 · 그만둠 단추를 내지 않는다). 받기 전에는 칸이 없다
  const paidRow = (await call(fake, '/company/projects', OWNER_A)).json.data.items.find((p) => p.id === PRJ_A1);
  assert.equal(paidRow.deposit_paid, true);
  // 계약금은 접수 상태 수주만 묻는다
  const asked = fake.calls.filter((c) => c.method === 'GET' && c.table === 'order_payments').pop();
  assert.equal(asked.params.get('order_id'), `in.(${O})`);
  assert.equal(asked.params.get('stage'), 'eq.deposit');
  assert.equal(asked.params.get('select'), 'order_id,paid_on', '금액은 읽지 않는다');
  // 대표 승인이 걸려 있다 — 대표는 승인 · 반려, 그 밖은 기다림
  fake.db.order_events.push({ id: rid(83), company_id: A, order_id: O, kind: 'revert', state: 'pending', created_at: at(16) });
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['contract', 'approve', go]);
  s = await flowOf(fake, MANAGER_A, PRJ_A1);
  assert.deepEqual([s.next.key, s.next.wait], ['approval', true]);
  fake.db.order_events[0].state = 'approved';
  // 생산 중 → 배송 → 완료
  const order = fake.db.orders.find((o) => o.id === O);
  order.status = 'in_production';
  assert.deepEqual((await flowOf(fake, STAFF_A, PRJ_A1)).brief, ['make', 'deliver', go]);
  // 접수를 지난 수주의 계약금도 본다 — 받은 줄만, 금액 없이
  const later = (await call(fake, '/company/projects', OWNER_A)).json.data.items.find((p) => p.id === PRJ_A1);
  assert.equal(later.deposit_paid, true);
  const askedPaid = fake.calls
    .filter((c) => c.method === 'GET' && c.table === 'order_payments' && c.params.get('paid_on') === 'not.is.null')
    .pop();
  assert.deepEqual(
    [askedPaid.params.get('order_id'), askedPaid.params.get('stage'), askedPaid.params.get('select')],
    [`in.(${O})`, 'eq.deposit', 'order_id']
  );
  // 계약금 줄을 지우면(받지 않았다) 칸이 없다 — 수주가 취소돼도 마찬가지
  const kept = fake.db.order_payments.slice();
  fake.db.order_payments = kept.filter((p) => p.stage !== 'deposit');
  assert.equal('deposit_paid' in (await call(fake, '/company/projects', OWNER_A)).json.data.items.find((p) => p.id === PRJ_A1), false);
  fake.db.order_payments = kept;
  // 설치 중 — 완료는 일어난 일로 저절로 된다 (2026-12-08 대표님): 설치 완료 보고 → 잔금 입금 → (둘 다 끝났으면) 예전 단추
  order.status = 'delivered';
  assert.deepEqual((await flowOf(fake, STAFF_A, PRJ_A1)).brief, ['install', 'report', go]);
  fake.db.order_reports.push({ id: rid(86), order_id: O, company_id: A, kind: 'install_done' });
  fake.db.order_payments.push({ id: rid(87), order_id: O, stage: 'balance', paid_on: null });
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['install', 'balance', go]);
  fake.db.order_payments.pop();
  assert.deepEqual((await flowOf(fake, STAFF_A, PRJ_A1)).brief, ['install', 'complete', go]);
  fake.db.order_reports.pop();
  order.status = 'completed';
  // 4차 배포 전에 완료된 수주는 「완료 보고」를 묻지 않는다 (대표님 12-04 「이제부터 완료된 것만」) — 예전처럼 잔금 쪽
  order.completed_at = at(30);
  assert.notEqual(((await flowOf(fake, OWNER_A, PRJ_A1)).next || {}).key, 'report');
  order.completed_at = AFTER_REPORT_FROM;
  // 완료 — 설치 완료 보고가 없으면 「완료 보고」가 먼저 (2026-12-04 4차 — 대표 · 실장 · 그 프로젝트 담당자).
  //   안 받은 잔금 줄이 있어도 보고가 먼저다
  let rp = await flowOf(fake, OWNER_A, PRJ_A1);
  assert.deepEqual([...rp.brief, rp.next.label, rp.next.allowed], ['done', 'report', go, '완료 보고', true]);
  rp = await flowOf(fake, STAFF_A, PRJ_A1);
  assert.deepEqual([rp.next.key, rp.next.allowed], ['report', true], '직원이라도 그 프로젝트 담당자면 보고한다');
  const project = fake.db.projects.find((x) => x.id === PRJ_A1);
  project.assignee_id = null;
  rp = await flowOf(fake, STAFF_A, PRJ_A1);
  assert.deepEqual([rp.next.key, rp.next.allowed], ['report', false], '담당자가 아닌 직원은 할 수 없다고만');
  project.assignee_id = STAFF_A;
  fake.db.order_payments.push({ id: rid(88), order_id: O, stage: 'balance', paid_on: null });
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['done', 'report', go]);
  fake.db.order_payments.pop();
  const askedReport = fake.calls.filter((c) => c.method === 'GET' && c.table === 'order_reports').pop();
  assert.deepEqual(
    [askedReport.params.get('order_id'), askedReport.params.get('kind'), askedReport.params.get('select')],
    [`in.(${O})`, 'eq.install_done', 'order_id'],
    '완료된 수주의 설치 완료 보고만, 있나만 묻는다'
  );
  // A/S 완료 보고는 세지 않는다 — 설치 완료 보고가 있어야 예전 그대로
  fake.db.order_reports.push({ id: rid(89), company_id: A, order_id: O, kind: 'as_done', note: null, photos: [], created_at: at(17) });
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['done', 'report', go]);
  fake.db.order_reports.push({ id: rid(90), company_id: A, order_id: O, kind: 'install_done', note: null, photos: [], created_at: at(17) });
  // 완료 — 잔금 줄(rid 82)은 이미 받았다 → 할 일 없음. 잔금은 완료된 수주만, 금액 없이 묻는다
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['done', null, null]);
  const askedBalance = fake.calls
    .filter((c) => c.method === 'GET' && c.table === 'order_payments' && c.params.get('stage') === 'eq.balance')
    .pop();
  assert.equal(askedBalance.params.get('order_id'), `in.(${O})`);
  assert.equal(askedBalance.params.get('stage'), 'eq.balance');
  assert.equal(askedBalance.params.get('select'), 'order_id,paid_on', '금액은 읽지 않는다');
  // 안 받은 잔금 줄이 하나라도 있으면 「잔금 입금 적기」 (대표 · 실장) — 단계는 그대로 끝
  fake.db.order_payments.push({ id: rid(87), order_id: O, stage: 'balance', paid_on: null });
  let b = await flowOf(fake, OWNER_A, PRJ_A1);
  assert.deepEqual([...b.brief, b.next.label, b.next.allowed], ['done', 'balance', go, '잔금 입금 적기', true]);
  b = await flowOf(fake, STAFF_A, PRJ_A1);
  assert.deepEqual([b.next.key, b.next.allowed], ['balance', false]);
  fake.db.order_payments.pop();
  // 처리 중 A/S — 팩토리는 그 접수로 (끝난 접수 · 다른 업체 것은 세지 않는다)
  fake.db.as_requests.push(
    { id: rid(84), company_id: A, order_id: O, state: 'done' },
    { id: rid(85), company_id: B, order_id: O, state: 'requested' }
  );
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['done', null, null]);
  fake.db.as_requests.push({ id: rid(86), company_id: A, order_id: O, state: 'received' });
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['done', 'as', 'p-as']);
});

test('목록 — 생산 중인데 끝나지 않은 작업이 없으면 「작업 배정」(작업자를 쓰는 팩토리), 설치 일정이 없으면 「설치일 정하기」 (2026-12-04 4차)', async () => {
  const fake = fakeOf();
  const O = rid(31);
  const go = `order:${O}`;
  const order = fake.db.orders.find((o) => o.id === O);
  order.status = 'in_production';
  fake.db.work_jobs = [];
  // Agent 팩토리 · 작업이 없다 — 작업 배정 (대표 · 실장). 가는 곳은 수주 창, act 는 작업 배정 칸 표시
  let f = await flowOf(fake, OWNER_A, PRJ_A1);
  assert.deepEqual([...f.brief, f.next.label, f.next.allowed, f.next.act], ['make', 'assign_work', go, '작업 배정', true, { kind: 'work' }]);
  f = await flowOf(fake, STAFF_A, PRJ_A1);
  assert.deepEqual([f.next.key, f.next.allowed], ['assign_work', false]);
  const asked = fake.calls.filter((c) => c.method === 'GET' && c.table === 'work_jobs');
  assert.deepEqual(
    asked.slice(-2).map((c) => [c.params.get('company_id'), c.params.get('status'), c.params.get('select')]),
    [
      [`eq.${A}`, 'not.in.(done,closed,cancelled)', 'project_id'],
      [`eq.${A}`, 'not.in.(done,closed,cancelled)', 'order_id'],
    ],
    '내 업체의 끝나지 않은 작업만, 있나만 묻는다'
  );
  assert.deepEqual(asked.slice(-2).map((c) => c.params.get('project_id') || c.params.get('order_id')), [`in.(${PRJ_A1})`, `in.(${O})`]);
  // 끝난 · 마감 · 취소 작업 · 다른 업체 작업은 세지 않는다
  fake.db.work_jobs.push(
    { id: rid(91), company_id: A, project_id: PRJ_A1, kind: 'cutting', status: 'done' },
    { id: rid(92), company_id: A, project_id: PRJ_A1, kind: 'edge', status: 'closed' },
    { id: rid(93), company_id: A, project_id: PRJ_A1, kind: 'assembly', status: 'cancelled' },
    { id: rid(94), company_id: B, project_id: PRJ_A1, kind: 'assembly', status: 'open' }
  );
  assert.equal((await flowOf(fake, OWNER_A, PRJ_A1)).next.key, 'assign_work');
  // 그 수주의 일정 작업(설치 — 프로젝트 칸이 비어 있다)이 진행 중이면 배정된 것으로 본다 → 설치로 넘기기
  fake.db.work_jobs.push({ id: rid(95), company_id: A, project_id: null, order_id: O, schedule_id: rid(41), kind: 'install', status: 'filled' });
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['make', 'deliver', go]);
  fake.db.work_jobs.pop();
  // 프로젝트 작업이 열려 있어도 같다
  fake.db.work_jobs.push({ id: rid(96), company_id: A, project_id: PRJ_A1, kind: 'cutting', status: 'open' });
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['make', 'deliver', go]);
  // 설치 일정(취소 아닌 installation)이 없으면 「설치로 넘기기」 앞에 「설치일 정하기」 (대표 · 실장)
  fake.db.design_schedules = fake.db.design_schedules.filter((x) => !(x.type === 'installation' && x.status !== 'cancelled'));
  f = await flowOf(fake, OWNER_A, PRJ_A1);
  assert.deepEqual([...f.brief, f.next.label, f.next.allowed], ['make', 'install_date', go, '설치일 정하기', true]);
  f = await flowOf(fake, STAFF_A, PRJ_A1);
  assert.deepEqual([f.next.key, f.next.allowed], ['install_date', false]);
  // 작업 배정이 설치일보다 먼저
  fake.db.work_jobs.pop();
  assert.equal((await flowOf(fake, OWNER_A, PRJ_A1)).next.key, 'assign_work');
  // Expert 팩토리는 작업을 묻지 않는다 — 예전 그대로 (설치일 · 설치로 넘기기)
  fake.db.companies.find((c) => c.id === A).plan = 'expert';
  const before = fake.calls.filter((c) => c.table === 'work_jobs').length;
  assert.equal((await flowOf(fake, OWNER_A, PRJ_A1)).next.key, 'install_date');
  assert.equal(fake.calls.filter((c) => c.table === 'work_jobs').length, before, 'Expert 는 work_jobs 를 읽지 않는다');
});

test('목록 — 작업 표를 못 읽으면(0064 · 0065 전) 「작업 배정」을 내지 않는다 (예전 그대로)', async () => {
  const fake = fakeOf();
  fake.db.orders.find((o) => o.id === rid(31)).status = 'in_production';
  // work_jobs 를 넣지 않은 가짜 DB 는 「없는 표」로 답한다
  assert.deepEqual((await flowOf(fake, OWNER_A, PRJ_A1)).brief, ['make', 'deliver', `order:${rid(31)}`]);
});

test('목록 — 영업 사원(Manager 업체): 제작 의뢰 보내기 → 본사 추천 → 팩토리 고르기 · 팩토리가 받은 의뢰 프로젝트는 생산', async () => {
  const fake = fakeOf();
  const PRJ_M = rid(91);
  const D_M = rid(92);
  const O_M = rid(93);
  fake.db.projects.push({ id: PRJ_M, company_id: M, customer_id: null, title: '신발장', status: 'active', created_at: at(9) });
  fake.db.designs.push({ id: D_M, company_id: M, user_id: OWNER_M, project_id: PRJ_M });
  fake.db.orders.push({ id: O_M, company_id: M, design_id: D_M, project_id: PRJ_M, status: 'confirmed' });
  fake.db.order_payments.push({ id: rid(94), order_id: O_M, stage: 'deposit', paid_on: '2026-10-10' });
  assert.deepEqual((await flowOf(fake, OWNER_M, PRJ_M)).brief, ['contract', 'request', 'p-make']);
  const req = { id: rid(95), company_id: M, project_id: PRJ_M, status: 'submitted', status_at: at(11), created_at: at(11) };
  fake.db.production_requests.push(req, {
    id: rid(96),
    company_id: M,
    project_id: PRJ_M,
    status: 'cancelled', // 거둔 의뢰는 보지 않는다
    status_at: at(12),
    created_at: at(12),
  });
  let f = await flowOf(fake, OWNER_M, PRJ_M);
  // 제작이 시작되기(accepted) 전에는 계약 단계 (2026-12-05 리허설 F35)
  assert.deepEqual([...f.brief, f.next.wait], ['contract', 'hq', 'p-make', true]);
  req.status = 'recommended';
  assert.deepEqual((await flowOf(fake, OWNER_M, PRJ_M)).brief, ['contract', 'choose', 'p-make']);
  req.status = 'chosen';
  f = await flowOf(fake, OWNER_M, PRJ_M);
  assert.deepEqual([...f.brief, f.next.wait], ['contract', 'factory', 'p-make', true]);
  req.status = 'accepted';
  // 받은 팩토리가 이끈다 (DB 0097) — 생산 단추 대신 설치 날부터 (수주 창), 설치 일정이 있으면 팩토리 단계를 글로
  assert.deepEqual((await flowOf(fake, OWNER_M, PRJ_M)).brief, ['make', 'install_date', `order:${O_M}`]);
  fake.db.design_schedules.push({ id: rid(97), design_id: D_M, type: 'installation', status: 'scheduled', scheduled_at: at(20) });
  f = await flowOf(fake, OWNER_M, PRJ_M);
  assert.deepEqual([...f.brief, f.next.wait], ['make', 'factory_ready', `order:${O_M}`, true]);
  Object.assign(req, { work_stage: 'shipped', stage_at: at(13) });
  f = await flowOf(fake, OWNER_M, PRJ_M);
  assert.deepEqual([...f.brief, f.next.wait, f.next.since], ['install', 'factory_shipped', `order:${O_M}`, true, at(13)]);
  // 0097 전 (진행 단계 칸 없음) — 예전 그대로 「생산 시작」
  const before = fakeOf({ stage: false });
  before.db.projects.push(...fake.db.projects.filter((p) => p.id === PRJ_M));
  before.db.designs.push(...fake.db.designs.filter((d) => d.id === D_M));
  before.db.orders.push(...fake.db.orders.filter((o) => o.id === O_M));
  before.db.order_payments.push(...fake.db.order_payments.filter((x) => x.order_id === O_M));
  before.db.production_requests.push({ id: rid(95), company_id: M, project_id: PRJ_M, status: 'accepted', status_at: at(11), created_at: at(11) });
  assert.deepEqual((await flowOf(before, OWNER_M, PRJ_M)).brief, ['make', 'produce', `order:${O_M}`]);
  delete req.work_stage;
  delete req.stage_at;

  // 팩토리(B — Expert)가 그 의뢰를 받아 생긴 프로젝트 — 상담이 아니라 생산, 베껴 온 초안을 연다
  Object.assign(req, { factory_company_id: B, factory_project_id: PRJ_B1, factory_draft_id: 'pr-1' });
  fake.db.planner_drafts.push(draftRow(B, 'pr-1'));
  f = await flowOf(fake, OWNER_B, PRJ_B1);
  assert.deepEqual(f.brief, ['make', 'factory_design', 'planner?draft=pr-1']);
  // 팩토리는 자기가 낸 의뢰를 묻지 않는다 (받은 것만), 영업 사원은 받은 것을 묻지 않는다
  const asks = () =>
    fake.calls
      .filter((c) => c.method === 'GET' && c.table === 'production_requests')
      .map((c) => [c.params.get('company_id'), c.params.get('factory_company_id')]);
  fake.calls.length = 0;
  await flowOf(fake, OWNER_B, PRJ_B1);
  // 받은 것을 두 번 — 다음 할 일(company-pipeline.js) · 출처(project-source.js, 2026-12-07)
  assert.deepEqual(asks(), [[null, `eq.${B}`], [null, `eq.${B}`]]);
  fake.calls.length = 0;
  await flowOf(fake, OWNER_M, PRJ_M);
  assert.deepEqual(asks(), [[`eq.${M}`, null]]);
});

test('목록 — hold_ready: 보류 칸(DB 0078)이 있으면 true', async () => {
  const r = await call(fakeOf(), '/company/projects', OWNER_A);
  assert.equal(r.json.data.hold_ready, true);
});

test('목록 — 보류: 단계는 멈춘 자리 그대로 · 다음 할 일 없음 · 줄에 다시 볼 날과 메모 (진행 중인 줄에는 그 칸이 없다)', async () => {
  const fake = fakeOf();
  const list = async () => (await call(fake, '/company/projects', OWNER_A)).json.data.items;
  let row = (await list()).find((p) => p.id === PRJ_A1);
  assert.equal('hold_until' in row, false);
  assert.equal('status_note' in row, false);
  Object.assign(fake.db.projects.find((p) => p.id === PRJ_A1), {
    status: 'on_hold',
    hold_until: '2099-12-05',
    status_note: '이사 날짜 미정',
    status_at: at(22),
  });
  row = (await list()).find((p) => p.id === PRJ_A1);
  assert.deepEqual(
    [row.status, row.step, row.next, row.hold_until, row.status_note, row.status_at],
    ['on_hold', 'contract', null, '2099-12-05', '이사 날짜 미정', at(22)]
  );
  // 그만둔 프로젝트는 끝 — 메모는 실린다
  Object.assign(fake.db.projects.find((p) => p.id === PRJ_A1), { status: 'cancelled', hold_until: null });
  row = (await list()).find((p) => p.id === PRJ_A1);
  assert.deepEqual([row.status, row.step, row.next, row.hold_until, row.status_note], ['cancelled', 'done', null, null, '이사 날짜 미정']);
});

test('목록 — 다음 할 일 값을 못 모아도 목록은 그대로 준다 (step · next 없이 — 화면은 stage 로 그린다)', async () => {
  const fake = fakeOf({
    before: (method, table) =>
      table === 'order_events'
        ? new Response(JSON.stringify({ code: 'XX000', message: 'boom' }), { status: 500 })
        : null,
  });
  const realError = console.error;
  const logs = [];
  console.error = (...a) => logs.push(a.join(' '));
  try {
    const r = await call(fake, '/company/projects', OWNER_A);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const p = r.json.data.items.find((x) => x.id === PRJ_A1);
    assert.equal(p.stage, 'order');
    assert.equal('step' in p, false);
    assert.equal('next' in p, false);
    assert.ok(logs.some((l) => l.includes('pipeline failed')));
  } finally {
    console.error = realError;
  }
});

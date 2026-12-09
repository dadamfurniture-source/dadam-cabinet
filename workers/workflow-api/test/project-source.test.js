/**
 * 프로젝트 출처 (src/project-source.js — 2026-12-07 「연출컷 상담 / 영업 제작 의뢰 구분」).
 *   GET /company/projects 의 줄마다 source 'render' | 'sales' — 출처가 없으면 칸 자체가 없다.
 *
 * 고정하는 것
 *   1) render = 그 프로젝트에 이어진 상담(또는 그 원래 상담)에 연출컷이 있다 · sales = 받은 제작 의뢰로 생긴 프로젝트 ·
 *      둘 다이면 sales · 그 밖은 칸 없음. 돌려보낸 상담은 세지 않는다
 *   2) 자기 업체 것만 — 남의 업체의 상담 · 제작 의뢰가 우리 프로젝트 번호를 가리켜도 출처가 붙지 않는다
 *   3) 프로젝트 수만큼 묻지 않는다 (한 번에 읽는다)
 *   4) 표가 없거나 읽지 못하면 출처 없이 예전 그대로 나간다 (목록이 깨지지 않는다)
 *   5) 영업 사원 업체(Manager 등급)는 받은 의뢰를 묻지 않는다
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { PROJECT_SOURCES, projectSourcesOf, renderConsultsOf, assignmentSourcesOf } from '../src/project-source.js';
import { createFake, callWorker, withFetch, ENV } from './helpers/distribution-fake.js';
import { HQ as FACTORY } from './fixtures/company.js';

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const A = cid(1); // 팩토리 (Agent)
const B = cid(2); // 다른 팩토리 (Expert)
const M = cid(4); // 영업 사원 업체 (Manager 등급)
const OWNER_A = uid(11);
const OWNER_B = uid(21);
const OWNER_M = uid(52);

const P_RENDER = rid(11); // A — 본사가 배정한 상담(원래 상담에 연출컷)을 이은 프로젝트
const P_OWN = rid(12); // A — 상담 줄 자체에 연출컷이 있는 프로젝트
const P_SALES = rid(13); // A — 받은 제작 의뢰로 생긴 프로젝트
const P_BOTH = rid(14); // A — 받은 제작 의뢰로 생겼고 연출컷 상담도 이어졌다
const P_PLAIN = rid(15); // A — 업체가 직접 만든 프로젝트
const P_PHONE = rid(16); // A — 연출컷 없는 상담을 이은 프로젝트
const P_BACK = rid(17); // A — 돌려보낸 연출컷 상담만 있는 프로젝트
const P_B = rid(18); // B 의 프로젝트
const P_M = rid(19); // M — 제작 의뢰를 낸 프로젝트

const C_RENDER = rid(31); // 본사 상담 — 연출컷으로 들어왔다
const C_PHONE = rid(32); // 본사 상담 — 연출컷 없음
const GEN = rid(91);

const at = (d) => `2026-10-${String(d).padStart(2, '0')}T09:00:00.000Z`;
const project = (id, company_id, day, title) => ({ id, company_id, customer_id: null, title, status: 'active', created_at: at(day) });
const consult = (id, extra = {}) => ({
  id,
  name: '가짜',
  email: 'x@example.test',
  company_id: null,
  project_id: null,
  origin_consultation_id: null,
  generation_id: null,
  status: 'in_progress',
  created_at: at(1),
  ...extra,
});
const request = (id, extra = {}) => ({
  id,
  company_id: M,
  project_id: null,
  status: 'accepted',
  status_at: at(5),
  created_at: at(4),
  factory_company_id: null,
  factory_project_id: null,
  ...extra,
});

function tables() {
  return {
    companies: [
      { id: FACTORY, kind: 'hq', name: '다담 공장', status: 'active' },
      { id: A, kind: 'partner', name: '가나 팩토리', plan: 'agent', status: 'active' },
      { id: B, kind: 'partner', name: '다라 가구', plan: 'expert', status: 'active' },
      { id: M, kind: 'partner', name: '사아 영업', plan: 'manager', status: 'active' },
    ],
    company_members: [
      { company_id: A, user_id: OWNER_A, role: 'owner', status: 'active' },
      { company_id: B, user_id: OWNER_B, role: 'owner', status: 'active' },
      { company_id: M, user_id: OWNER_M, role: 'owner', status: 'active' },
    ],
    projects: [
      project(P_RENDER, A, 11, '연출컷 상담'),
      project(P_OWN, A, 12, '연출컷 상담 (자기 줄)'),
      project(P_SALES, A, 13, '받은 제작 의뢰'),
      project(P_BOTH, A, 14, '의뢰 + 상담'),
      project(P_PLAIN, A, 15, '직접 만든 프로젝트'),
      project(P_PHONE, A, 16, '전화 상담'),
      project(P_BACK, A, 17, '돌려보낸 상담'),
      project(P_B, B, 18, 'B 프로젝트'),
      project(P_M, M, 19, '영업 프로젝트'),
    ],
    consultations: [
      consult(C_RENDER, { generation_id: GEN, status: 'assigned' }),
      consult(C_PHONE, { status: 'assigned' }),
      // A 가 받은 사본들
      consult(rid(41), { company_id: A, project_id: P_RENDER, origin_consultation_id: C_RENDER }),
      consult(rid(42), { company_id: A, project_id: P_OWN, generation_id: GEN }),
      consult(rid(43), { company_id: A, project_id: P_BOTH, origin_consultation_id: C_RENDER }),
      consult(rid(44), { company_id: A, project_id: P_PHONE, origin_consultation_id: C_PHONE }),
      consult(rid(45), { company_id: A, project_id: P_BACK, origin_consultation_id: C_RENDER, status: 'returned' }),
      // 남의 업체(B)의 사본이 A 의 프로젝트 번호를 달고 있다 — A 의 출처가 되지 않는다
      consult(rid(46), { company_id: B, project_id: P_PLAIN, origin_consultation_id: C_RENDER }),
      // 영업 사원 업체에 이어진 연출컷 상담은 없다 (의뢰를 낸 프로젝트)
    ],
    production_requests: [
      request(rid(51), { project_id: P_M, factory_company_id: A, factory_project_id: P_SALES }),
      request(rid(52), { factory_company_id: A, factory_project_id: P_BOTH }),
      // 남의 팩토리(B)가 받은 의뢰가 A 의 프로젝트 번호를 달고 있다 — A 의 출처가 되지 않는다
      request(rid(53), { factory_company_id: B, factory_project_id: P_PHONE }),
    ],
    customers: [],
    designs: [],
    orders: [],
    profiles: [],
    design_schedules: [],
    design_documents: [],
    generations: [],
  };
}

const fakeOf = (opts = {}) => createFake({ tables: tables(), ...opts });
const list = (fake, token) => callWorker(worker, fake, '/company/projects', token);
const sourcesOf = (items) => Object.fromEntries(items.map((p) => [p.id, p.source === undefined ? null : p.source]));
const gets = (fake, table) => fake.calls.filter((c) => c.method === 'GET' && c.table === table);

test('값 — 출처는 render · sales · direct(직접 적은 상담 — 2026-12-08)', () => {
  assert.deepEqual([...PROJECT_SOURCES], ['render', 'sales', 'direct']);
});

test('목록 — 연출컷 상담은 render, 받은 제작 의뢰는 sales, 둘 다이면 sales, 그 밖은 칸이 없다', async () => {
  const r = await list(fakeOf(), OWNER_A);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const items = r.json.data.items;
  assert.deepEqual(sourcesOf(items), {
    [P_RENDER]: 'render', // 원래 상담에 연출컷
    [P_OWN]: 'render', // 상담 줄 자체에 연출컷
    [P_SALES]: 'sales',
    [P_BOTH]: 'sales', // 프로젝트 줄이 의뢰를 받으면서 생겼다
    [P_PLAIN]: null, // 남의 업체 사본이 번호만 달았다
    [P_PHONE]: null, // 연출컷 없는 상담 · 남의 팩토리 의뢰가 번호만 달았다
    [P_BACK]: null, // 돌려보낸 상담
  });
  // 값이 없으면 null 이 아니라 칸 자체가 없다
  for (const id of [P_PLAIN, P_PHONE, P_BACK]) assert.equal('source' in items.find((p) => p.id === id), false, id);
  // 싣는 것은 낱말 하나 — 상담 · 연출컷 · 의뢰 번호는 나가지 않는다
  const text = JSON.stringify(r.json.data);
  for (const no of [C_RENDER, GEN, rid(41), rid(51), 'generation_id', 'origin_consultation_id']) assert.equal(text.includes(no), false, no);
});

test('자기 업체 것만 — 다른 업체는 그 프로젝트의 출처를 보지 못하고, 읽을 때도 자기 업체로 좁힌다', async () => {
  const fake = fakeOf();
  const r = await list(fake, OWNER_B);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  // B 의 목록에는 B 의 프로젝트만 — A 의 상담 · 의뢰가 섞이지 않는다
  assert.deepEqual(sourcesOf(r.json.data.items), { [P_B]: null });
  for (const c of gets(fake, 'consultations').filter((x) => x.params.get('project_id')))
    assert.equal(c.params.get('company_id'), `eq.${B}`, c.query);
  for (const c of gets(fake, 'production_requests').filter((x) => x.params.get('factory_project_id')))
    assert.equal(c.params.get('factory_company_id'), `eq.${B}`, c.query);
});

test('영업 사원 업체(Manager 등급) — 받은 의뢰를 묻지 않는다, 의뢰를 낸 프로젝트에는 출처가 없다', async () => {
  const fake = fakeOf();
  const r = await list(fake, OWNER_M);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(sourcesOf(r.json.data.items), { [P_M]: null });
  assert.equal(gets(fake, 'production_requests').some((c) => c.params.get('factory_company_id')), false);
});

test('프로젝트 수만큼 묻지 않는다 — 프로젝트가 늘어도 출처를 읽는 횟수는 같다', async () => {
  const asks = async (extra) => {
    const t = tables();
    for (let i = 0; i < extra; i++) {
      const id = rid(1000 + i);
      t.projects.push(project(id, A, 20, `더한 프로젝트 ${i}`));
      t.consultations.push(consult(rid(2000 + i), { company_id: A, project_id: id, origin_consultation_id: C_RENDER }));
    }
    const fake = createFake({ tables: t });
    const r = await list(fake, OWNER_A);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.items.filter((p) => p.source === 'render').length, 2 + extra);
    return {
      // 프로젝트에 이은 상담 · 그 원래 상담
      linked: gets(fake, 'consultations').filter((c) => c.params.get('project_id') && c.params.get('project_id').startsWith('in.')).length,
      origins: gets(fake, 'consultations').filter((c) => c.params.get('select') === 'id,generation_id').length,
      born: gets(fake, 'production_requests').filter((c) => c.params.get('factory_project_id')).length,
    };
  };
  const few = await asks(0);
  const many = await asks(60);
  assert.deepEqual(few, { linked: 1, origins: 1, born: 1 });
  assert.deepEqual(many, few);
});

test('표가 없거나 읽지 못하면 — 목록은 출처 없이 예전 그대로 나간다', async () => {
  const strip = (items) =>
    items.map((row) => {
      const rest = { ...row };
      delete rest.source;
      return rest;
    });
  const ok = (await list(fakeOf(), OWNER_A)).json.data;
  const missing = () =>
    new Response(JSON.stringify({ code: '42P01', message: 'relation "public.production_requests" does not exist' }), { status: 404 });
  const boom = () => new Response(JSON.stringify({ code: 'XX000', message: 'boom' }), { status: 500 });
  const cases = [
    // 상담을 못 읽는다 — 출처 전체가 빠진다 (반쪽 답을 내지 않는다)
    ['상담 500', (m, t, p) => (t === 'consultations' && p.get('project_id') && p.get('project_id').startsWith('in.') ? boom() : null), {}],
    ['원래 상담 500', (m, t, p) => (t === 'consultations' && p.get('select') === 'id,generation_id' ? boom() : null), {}],
    ['받은 의뢰 500', (m, t, p) => (t === 'production_requests' && p.get('factory_project_id') ? boom() : null), {}],
    // 받은 의뢰 칸이 아직 없다(DB 적용 전) — 상담 쪽 출처는 그대로
    [
      '받은 의뢰 표 없음',
      (m, t, p) => (t === 'production_requests' && p.get('factory_project_id') ? missing() : null),
      { [P_RENDER]: 'render', [P_OWN]: 'render', [P_BOTH]: 'render' },
    ],
  ];
  for (const [name, before, want] of cases) {
    const r = await list(fakeOf({ before }), OWNER_A);
    assert.equal(r.status, 200, name);
    assert.deepEqual(strip(r.json.data.items), strip(ok.items), name);
    const got = Object.fromEntries(r.json.data.items.filter((p) => p.source).map((p) => [p.id, p.source]));
    assert.deepEqual(got, want, name);
  }
});

test('함수 — 번호가 아닌 값 · 빈 목록은 읽지 않고 빈 것, 실패해도 던지지 않는다', async () => {
  const fake = fakeOf();
  await withFetch(fake, async () => {
    assert.equal((await projectSourcesOf(ENV, { companyId: A, projectIds: [] })).size, 0);
    assert.equal((await projectSourcesOf(ENV, { companyId: 'x', projectIds: [P_SALES] })).size, 0);
    assert.equal((await projectSourcesOf(ENV, { companyId: A, projectIds: [null, 'x', undefined] })).size, 0);
    assert.equal((await renderConsultsOf(ENV, [null, 'x'])).size, 0);
    assert.equal((await assignmentSourcesOf(ENV, { companyIds: [A], assignmentIds: [] })).size, 0);
    assert.equal(fake.calls.length, 0, '읽지 않는다');
    // 연출컷으로 들어온 본사 상담만
    assert.deepEqual([...(await renderConsultsOf(ENV, [C_RENDER, C_PHONE, C_RENDER]))], [C_RENDER]);
    // 그 업체의 프로젝트 번호만 준 대로 — 주지 않은 프로젝트는 답에 없다
    assert.deepEqual([...(await projectSourcesOf(ENV, { companyId: A, projectIds: [P_SALES, P_PLAIN] }))], [[P_SALES, 'sales']]);
  });
  const broken = fakeOf({ before: () => new Response(JSON.stringify({ code: 'XX000', message: 'boom' }), { status: 500 }) });
  await withFetch(broken, async () => {
    assert.equal((await projectSourcesOf(ENV, { companyId: A, projectIds: [P_SALES] })).size, 0);
    assert.equal((await renderConsultsOf(ENV, [C_RENDER])).size, 0);
    assert.equal((await assignmentSourcesOf(ENV, { companyIds: [A], assignmentIds: [rid(61)] })).size, 0);
  });
});

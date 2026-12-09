/**
 * 받은 일 (src/company-inbox.js) — 프로젝트 관리 대시보드 맨 위 「새로 생긴 일」의 할 일 묶음 · 소식.
 *
 * 고정하는 것
 *   1) 할 일 묶음 — 직책 · 업체 종류마다: 대표 = 상담 · 제작 의뢰 답 · 수주 요청 · A/S · 받을 돈,
 *      실장 = 수주 요청 빼고, 직원 = 없음. 영업 사원 업체(Manager 등급) = 팩토리 고르기 · 받을 돈
 *   2) 소식 — 지난 14일, 새 것부터 20줄. 고객 이름 · 전화 · 금액 없음, 다른 업체 것 없음
 *   3) 구성원이 아니면 403, 캐시하지 않는다
 *   4) 소식의 출처 source (project-source.js, 2026-12-07) — 연출컷 상담 render · 영업 사원 제작 의뢰 sales, 그 밖은 칸이 없다
 * 시험 데이터는 모두 가짜다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { NEWS_DAYS, NEWS_LIMIT, NEWS_LABEL, TODO_LABEL } from '../src/company-inbox.js';
import { createFake, withFake, SB } from './helpers/push-fake.js';

const ENV = { SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: 'service' };
const id = (p, i) => `${p}000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const F = id('c0', 1); // 팩토리 (Agent)
const M = id('c0', 2); // 영업 사원 업체 (Manager 등급)
const X = id('c0', 3); // 다른 팩토리
const OWNER = id('a0', 1);
const MANAGER = id('a0', 2);
const STAFF = id('a0', 3);
const M_OWNER = id('a0', 4);
const P = (i) => id('0e', i);
const D = (i) => id('0d', i);
const O = (i) => id('0a', i);
const kst = (s) => Date.parse(`${s}+09:00`);
const AT = kst('2026-11-21T10:00:00');
const ago = (days, hours = 0) => new Date(AT - days * 86400000 - hours * 3600000).toISOString();

function tables() {
  return {
    companies: [
      { id: F, kind: 'partner', name: '가나 팩토리', plan: 'agent', status: 'active' },
      { id: M, kind: 'partner', name: '다라 영업', plan: 'manager', status: 'active' },
      { id: X, kind: 'partner', name: '남의 팩토리', plan: 'expert', status: 'active' },
    ],
    company_members: [
      { company_id: F, user_id: OWNER, role: 'owner', status: 'active' },
      { company_id: F, user_id: MANAGER, role: 'manager', status: 'active' },
      { company_id: F, user_id: STAFF, role: 'staff', status: 'active' },
      { company_id: M, user_id: M_OWNER, role: 'owner', status: 'active' },
    ],
    projects: [
      { id: P(1), company_id: F, title: '예시 주방', created_at: ago(20) },
      { id: P(2), company_id: F, title: '예시 붙박이장', created_at: ago(10) },
      { id: P(5), company_id: M, title: '영업 신발장', created_at: ago(5) },
      { id: P(9), company_id: X, title: '남의 프로젝트', created_at: ago(1) },
    ],
    designs: [
      { id: D(1), company_id: F, project_id: P(1), updated_at: ago(3) },
      { id: D(2), company_id: F, project_id: null, updated_at: ago(2) },
      { id: D(9), company_id: X, project_id: P(9), updated_at: ago(1) },
    ],
    design_documents: [
      // 3일 전 보냄 · 2일 전 처음 열어 봄 · 어제 승인
      { id: id('08', 1), design_id: D(1), doc_type: 'customer_confirmation', status: 'approved', decision: 'approved', created_at: ago(3), first_viewed_at: ago(2), decided_at: ago(1), customer_name: '김고객' },
      // 프로젝트에 잇지 않은 설계 — 6시간 전 수정 요청
      { id: id('08', 2), design_id: D(2), doc_type: 'customer_confirmation', status: 'rejected', decision: 'rejected', created_at: ago(30), first_viewed_at: ago(29), decided_at: ago(0, 6) },
      { id: id('08', 3), design_id: D(1), doc_type: 'customer_confirmation', status: 'revoked', created_at: ago(1) }, // 거둔 것
      { id: id('08', 4), design_id: D(1), doc_type: 'work_order', status: 'issued', created_at: ago(1) }, // 견적이 아니다
      { id: id('08', 9), design_id: D(9), doc_type: 'customer_confirmation', status: 'issued', created_at: ago(1) }, // 남의 것
    ],
    orders: [
      { id: O(1), company_id: F, project_id: P(1), status: 'delivered', ordered_at: ago(0, 20), delivered_at: ago(0, 2), completed_at: null, contract_amount: 5000000 },
      { id: O(2), company_id: F, project_id: P(2), status: 'completed', ordered_at: ago(40), delivered_at: ago(20), completed_at: ago(4) },
      { id: O(9), company_id: X, project_id: P(9), status: 'confirmed', ordered_at: ago(1) },
    ],
    order_payments: [
      { id: id('01', 1), order_id: O(1), stage: 'deposit', amount: 300000, due_on: '2026-11-20', paid_on: null },
      { id: id('01', 2), order_id: O(1), stage: 'balance', amount: 200000, due_on: '2026-11-21', paid_on: null },
      { id: id('01', 3), order_id: O(1), stage: 'interim', amount: 900000, due_on: '2026-11-30', paid_on: null }, // 아직 아님
      { id: id('01', 9), order_id: O(9), stage: 'deposit', amount: 777000, due_on: '2026-11-01', paid_on: null }, // 남의 것
    ],
    consult_assignments: [
      { id: id('02', 1), company_id: F, state: 'assigned', assigned_at: ago(0, 5) },
      { id: id('02', 2), company_id: F, state: 'assigned', assigned_at: ago(0, 1) },
      { id: id('02', 3), company_id: F, state: 'accepted', assigned_at: ago(2) },
      { id: id('02', 4), company_id: F, state: 'expired', assigned_at: ago(30) }, // 14일 밖
      { id: id('02', 9), company_id: X, state: 'assigned', assigned_at: ago(0, 1) },
    ],
    // 상담 — 출처(project-source.js)가 읽는다. 시험마다 필요한 줄을 넣는다
    consultations: [],
    order_events: [
      { id: id('04', 1), company_id: F, order_id: O(1), kind: 'revert', state: 'pending', created_at: ago(0, 3) },
      { id: id('04', 2), company_id: F, order_id: O(2), kind: 'revert', state: 'approved', created_at: ago(6), decided_at: ago(5) },
      { id: id('04', 3), company_id: F, order_id: O(2), kind: 'revive', state: 'rejected', created_at: ago(40), decided_at: ago(39) },
      { id: id('04', 9), company_id: X, order_id: O(9), kind: 'revert', state: 'pending', created_at: ago(1) },
    ],
    as_requests: [
      { id: id('05', 1), company_id: F, order_id: O(2), state: 'requested', created_at: ago(0, 4) },
      { id: id('05', 2), company_id: F, order_id: O(2), state: 'received', created_at: ago(8) },
      { id: id('05', 9), company_id: X, order_id: O(9), state: 'requested', created_at: ago(1) },
    ],
    production_requests: [
      // 영업 사원이 낸 의뢰 — 추천 도착 · 팩토리(F)가 받음 · 거둠
      { id: id('06', 1), company_id: M, project_id: P(5), status: 'recommended', round: 1, status_at: ago(0, 7), factory_company_id: null },
      { id: id('06', 2), company_id: M, project_id: null, status: 'accepted', round: 1, status_at: ago(2), factory_company_id: F, factory_project_id: P(2) },
      { id: id('06', 3), company_id: M, project_id: P(5), status: 'cancelled', round: 1, status_at: ago(1), factory_company_id: null },
      // F 를 고른 의뢰 — 아직 답 기다림
      { id: id('06', 4), company_id: M, project_id: null, status: 'chosen', round: 2, status_at: ago(0, 8), factory_company_id: F },
      // F 를 골랐다가 거둔 의뢰
      { id: id('06', 5), company_id: M, project_id: null, status: 'cancelled', round: 1, status_at: ago(0, 9), factory_company_id: F },
    ],
    // 프로젝트 일지 (DB 0078) — 시험마다 필요한 줄을 넣는다
    project_events: [],
    // 일정 표 — 「설치 날 고객 확인」 할 일이 읽는다 (시험마다 필요한 줄을 넣는다)
    design_schedules: [],
    // 소식을 본 때 (DB 0078) — 실장은 어제 봤다, 남의 업체 줄은 섞이지 않는다
    inbox_seen: [
      { user_id: MANAGER, company_id: F, seen_at: ago(1) },
      { user_id: MANAGER, company_id: X, seen_at: ago(0, 1) },
    ],
    production_recommendations: [
      { id: id('07', 4), request_id: id('06', 4), company_id: F, round: 2, chosen: true, chosen_at: ago(0, 8), expires_at: new Date(AT + 16 * 3600000).toISOString(), response: null },
      { id: id('07', 5), request_id: id('06', 5), company_id: F, round: 1, chosen: true, chosen_at: ago(0, 9), expires_at: new Date(AT + 15 * 3600000).toISOString(), response: null },
      { id: id('07', 2), request_id: id('06', 2), company_id: F, round: 1, chosen: true, chosen_at: ago(3), expires_at: ago(2), response: 'accepted' },
    ],
  };
}

const USERS = { t_owner: { id: OWNER }, t_manager: { id: MANAGER }, t_staff: { id: STAFF }, t_m: { id: M_OWNER }, t_nobody: { id: id('a9', 1) } };
const world = (t = tables()) => createFake({ tables: t, users: USERS, nowMs: AT });

async function call(fake, token) {
  const realNow = Date.now;
  Date.now = () => AT;
  try {
    return await withFake(fake, async () => {
      const res = await worker.fetch(new Request('https://api.test/company/inbox', { headers: { Authorization: `Bearer ${token}` } }), ENV, { waitUntil() {} });
      const text = await res.text();
      return { status: res.status, json: text ? JSON.parse(text) : null, cache: res.headers.get('Cache-Control') };
    });
  } finally {
    Date.now = realNow;
  }
}

test('이름 — 할 일 일곱 · 소식 글이 모두 있다, 14일 · 20줄', () => {
  assert.deepEqual(Object.keys(TODO_LABEL), ['consult', 'offer', 'choose', 'start', 'approval', 'as', 'due', 'install_confirm', 'install_change']);
  assert.equal(TODO_LABEL.install_confirm, '설치 날 고객 확인');
  for (const v of Object.values(NEWS_LABEL)) assert.ok(typeof v === 'string' && v);
  assert.deepEqual([NEWS_DAYS, NEWS_LIMIT], [14, 20]);
});

test('팩토리 대표 — 할 일 묶음: 기한이 있는 것(제작 의뢰 답 · 상담)이 이른 것부터, 그다음 수주 요청 · A/S · 받을 돈', async () => {
  const r = await call(world(), 't_owner');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.cache, 'no-store, private');
  const d = r.json.data;
  assert.equal(d.role, 'owner');
  assert.deepEqual(d.todo, [
    // 기한이 이른 것부터 — 제작 의뢰 답(16시간 뒤)이 상담(19시간 뒤)보다 먼저다. 거둔 의뢰 · 이미 답한 의뢰는 세지 않는다
    { kind: 'offer', label: '제작 의뢰 답하기', count: 1, go: 'p-make', due: new Date(AT + 16 * 3600000).toISOString() },
    // 가장 이른 배정(5시간 전) + 24시간
    { kind: 'consult', label: '새 상담 받기', count: 2, go: 'p-consult', due: new Date(Date.parse(ago(0, 5)) + 24 * 3600000).toISOString() },
    { kind: 'approval', label: '수주 요청 승인 · 반려', count: 1, go: 'p-contract' },
    { kind: 'as', label: 'A/S 접수 받기', count: 1, go: 'p-as' },
    { kind: 'due', label: '받을 돈 확인', count: 2, go: 'p-collect', late: 1, total: 500000 },
  ]);
});

test('팩토리 실장은 수주 요청 없이, 직원은 할 일 묶음이 없다 (받을 돈 · 상담을 읽지도 않는다) — 소식은 누구나', async () => {
  const m = (await call(world(), 't_manager')).json.data;
  assert.deepEqual(m.todo.map((t) => t.kind), ['offer', 'consult', 'as', 'due']);
  const fake = world();
  const s = (await call(fake, 't_staff')).json.data;
  assert.equal(s.role, 'staff');
  assert.deepEqual(s.todo, []);
  // 직원은 받을 돈 · 답할 제작 의뢰(답 기다림)를 읽지 않는다 — 새 제작 의뢰가 왔다는 소식만 (2026-12-03)
  assert.equal(fake.calls.rest.some((c) => c.path === 'order_payments'), false);
  assert.equal(fake.calls.rest.some((c) => c.path === 'production_recommendations' && c.query.includes('response=is.null')), false);
  assert.ok(s.news.length > 0);
  assert.ok(s.news.some((n) => n.kind === 'request_offered' && n.label === '새 제작 의뢰가 왔습니다' && n.go === 'p-make'));
  assert.equal(JSON.stringify(s).includes('total'), false);
});

test('소식 — 지난 14일, 새 것부터. 프로젝트 이름만 싣는다 (고객 이름 · 금액 없음, 남의 업체 것 없음)', async () => {
  const d = (await call(world(), 't_owner')).json.data;
  assert.deepEqual(
    d.news.map((n) => [n.kind, n.go, n.project && n.project.title]),
    [
      ['consult_assigned', 'p-consult', null], // 1시간 전
      ['order_delivered', 'p-install', '예시 주방'], // 2시간 전
      ['as_requested', 'p-as', '예시 붙박이장'], // 4시간 전
      ['consult_assigned', 'p-consult', null], // 5시간 전
      ['quote_rejected', 'p-quote', null], // 6시간 전 — 프로젝트에 잇지 않은 설계
      ['request_offered', 'p-make', null], // 8시간 전 — 영업 사원이 우리를 골랐다 (프로젝트는 받은 뒤에 생긴다)
      ['request_offered', 'p-make', null], // 9시간 전
      ['order_created', 'p-contract', '예시 주방'], // 20시간 전
      ['quote_approved', 'p-quote', '예시 주방'], // 1일 전
      ['consult_assigned', 'p-consult', null], // 2일 전 (받은 상담)
      ['quote_viewed', 'p-quote', '예시 주방'],
      ['request_received', 'p-make', '예시 붙박이장'], // 2일 전 — 받은 제작 의뢰
      ['quote_sent', 'p-quote', '예시 주방'], // 3일 전
      ['request_offered', 'p-make', null], // 3일 전 — 그 뒤 받은 의뢰
      ['order_completed', 'p-install', '예시 붙박이장'], // 4일 전
      ['approval_approved', 'p-contract', '예시 붙박이장'], // 5일 전
      ['as_requested', 'p-as', '예시 붙박이장'], // 8일 전
    ]
  );
  for (let i = 1; i < d.news.length; i++) assert.ok(d.news[i - 1].at >= d.news[i].at, '새 것부터');
  assert.equal(d.news[0].label, '새 상담이 배정됐습니다');
  assert.deepEqual(Object.keys(d.news[0]).sort(), ['at', 'go', 'kind', 'label', 'project']);
  const text = JSON.stringify(d);
  for (const no of ['김고객', '남의 프로젝트', '5000000', '777000', 'contract_amount']) assert.ok(!text.includes(no), no);
});

test('소식은 20줄까지', async () => {
  const t = tables();
  for (let i = 0; i < 30; i++) t.consult_assignments.push({ id: id('12', i), company_id: F, state: 'accepted', assigned_at: ago(1, i) });
  const d = (await call(world(t), 't_owner')).json.data;
  assert.equal(d.news.length, NEWS_LIMIT);
});

test('영업 사원 업체(Manager 등급) 대표 — 팩토리 고르기 · 제작 의뢰 소식, 배정 상담 · A/S 는 묻지 않는다', async () => {
  const fake = world();
  const d = (await call(fake, 't_m')).json.data;
  assert.deepEqual(d.todo, [{ kind: 'choose', label: '팩토리 고르기', count: 1, go: 'p-make' }]);
  assert.deepEqual(
    d.news.map((n) => [n.kind, n.project && n.project.title]),
    [
      ['request_recommended', '영업 신발장'],
      ['request_accepted', null],
    ]
  );
  const asked = fake.calls.rest.map((c) => c.table);
  for (const no of ['consult_assignments', 'as_requests', 'production_recommendations']) assert.equal(asked.includes(no), false, no);
});

test('영업 사원 대표 — 제작 대기 + 계약금 들어옴이면 「제작 시작(계약금 완료)」, 계약금 전 · 직원은 세지 않는다 (2026-12-03 2차)', async () => {
  const t = tables();
  const HELD_PAID = id('06', 7);
  const HELD_UNPAID = id('06', 8);
  t.projects.push({ id: P(7), company_id: M, title: '영업 주방', created_at: ago(3) }, { id: P(8), company_id: M, title: '영업 욕실', created_at: ago(3) });
  t.orders.push(
    { id: O(7), company_id: M, project_id: P(7), status: 'confirmed', ordered_at: ago(1) },
    { id: O(8), company_id: M, project_id: P(8), status: 'confirmed', ordered_at: ago(1) }
  );
  t.order_payments.push(
    { id: id('01', 7), order_id: O(7), stage: 'deposit', amount: 1, due_on: '2026-11-20', paid_on: '2026-11-20' },
    { id: id('01', 8), order_id: O(8), stage: 'deposit', amount: 1, due_on: '2026-12-30', paid_on: null }
  );
  t.production_requests.push(
    { id: HELD_PAID, company_id: M, project_id: P(7), design_id: null, draft_id: null, status: 'held', round: 1, status_at: ago(0, 3), factory_company_id: F },
    { id: HELD_UNPAID, company_id: M, project_id: P(8), design_id: null, draft_id: null, status: 'held', round: 1, status_at: ago(0, 2), factory_company_id: F }
  );
  const d = (await call(world(t), 't_m')).json.data;
  assert.deepEqual(d.todo.map((x) => [x.kind, x.label, x.count, x.go]), [
    ['choose', '팩토리 고르기', 1, 'p-make'],
    ['start', '제작 시작(계약금 완료)', 1, 'p-make'],
  ]);
});

test('구성원이 아니면 403 not_member · 토큰이 없으면 401, 쓰는 요청이 없다', async () => {
  const fake = world();
  const none = await call(fake, 't_nobody');
  assert.equal(none.status, 403);
  assert.equal(none.json.code, 'not_member');
  await call(fake, 't_owner');
  assert.equal(fake.calls.rest.some((c) => c.method !== 'GET'), false);
  const anon = await withFake(world(), async () => (await worker.fetch(new Request('https://api.test/company/inbox'), ENV, { waitUntil() {} })).status);
  assert.equal(anon, 401);
});

// ── 계정마다 읽음 (2026-11-21 뒤 공정 1차 — DB 0078 inbox_seen) ──

async function seen(fake, token, body) {
  const realNow = Date.now;
  Date.now = () => AT;
  try {
    return await withFake(fake, async () => {
      const res = await worker.fetch(
        new Request('https://api.test/company/inbox/seen', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
        ENV,
        { waitUntil() {} }
      );
      const text = await res.text();
      return { status: res.status, json: text ? JSON.parse(text) : null };
    });
  } finally {
    Date.now = realNow;
  }
}

test('읽음 — 받은 일에 이 계정이 본 때(seen_at)가 실린다: 없으면 null, 내 업체 · 내 줄만', async () => {
  const fake = world();
  assert.equal((await call(fake, 't_owner')).json.data.seen_at, null);
  assert.equal((await call(fake, 't_manager')).json.data.seen_at, ago(1));
  assert.equal((await call(fake, 't_staff')).json.data.seen_at, null);
  // 읽기는 쓰지 않는다
  assert.equal(fake.calls.rest.filter((c) => c.method !== 'GET').length, 0);
});

test('읽음 적기 — 처음이면 한 줄 넣고, 있으면 앞으로만 고친다. 앞날은 지금으로 당긴다', async () => {
  const fake = world();
  const at = ago(0, 2);
  // 대표 — 처음
  let r = await seen(fake, 't_owner', { at });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.data, { seen_at: at });
  assert.deepEqual(
    fake.db.inbox_seen.filter((x) => x.user_id === OWNER).map((x) => [x.company_id, x.seen_at]),
    [[F, at]]
  );
  assert.equal((await call(fake, 't_owner')).json.data.seen_at, at);
  // 옛 값을 보내면 그대로 둔다 (다른 기기가 늦게 보냈다)
  r = await seen(fake, 't_owner', { at: ago(3) });
  assert.deepEqual(r.json.data, { seen_at: at });
  assert.equal(fake.db.inbox_seen.find((x) => x.user_id === OWNER).seen_at, at);
  // 더 새 값은 고친다 — 한 줄 그대로
  r = await seen(fake, 't_owner', { at: ago(0, 1) });
  assert.deepEqual(r.json.data, { seen_at: ago(0, 1) });
  assert.equal(fake.db.inbox_seen.filter((x) => x.user_id === OWNER).length, 1);
  // 실장 — 이미 줄이 있다. 앞날은 지금으로
  r = await seen(fake, 't_manager', { at: new Date(AT + 3600000).toISOString() });
  assert.deepEqual(r.json.data, { seen_at: new Date(AT).toISOString() });
  assert.deepEqual(
    fake.db.inbox_seen
      .filter((x) => x.user_id === MANAGER)
      .map((x) => x.company_id + ' ' + x.seen_at)
      .sort(),
    [F + ' ' + new Date(AT).toISOString(), X + ' ' + ago(0, 1)].sort() // 남의 업체 줄은 건드리지 않는다
  );
});

test('읽음 적기 — 시각이 아니면 422, 구성원이 아니면 403', async () => {
  const fake = world();
  for (const body of [{}, { at: 12 }, { at: 'yesterday' }, { at: '' }]) {
    assert.equal((await seen(fake, 't_owner', body)).status, 422, JSON.stringify(body));
  }
  assert.equal((await seen(fake, 't_nobody', { at: ago(0, 1) })).status, 403);
  assert.equal(fake.db.inbox_seen.length, 2);
});

// ── 소식에 일지를 얹는다 (2026-11-21 뒤 공정 1차 — 누가 · 일지에만 있는 일) ──

test('소식 — 일지가 있으면 「누가」가 붙고, 보류 · 생산 시작 · 계약금 같은 일이 줄로 나온다 (자주 일어나는 일 · 14일 밖은 빼고)', async () => {
  const t = tables();
  t.profiles = [
    { id: OWNER, name: '가대표' },
    { id: STAFF, name: '나직원' },
  ];
  const e = (type, at, extra = {}) => ({
    id: id('0f', Math.floor(Math.random() * 9000) + 1),
    company_id: F,
    project_id: P(1),
    actor_user_id: OWNER,
    actor_kind: 'member',
    type,
    subject_type: null,
    subject_id: null,
    from_status: null,
    to_status: null,
    payload: {},
    created_at: at,
    ...extra,
  });
  t.project_events = [
    // 뽑은 줄과 같은 일 — 누가만 붙는다 (O(1) 배송 · 2시간 전)
    e('order_status', ago(0, 2), { subject_id: O(1), to_status: 'delivered', actor_user_id: STAFF }),
    // 일지에만 있는 일
    e('status_changed', ago(0, 3), { project_id: P(2), subject_id: P(2), to_status: 'on_hold' }),
    e('order_status', ago(1), { subject_id: O(1), to_status: 'in_production' }),
    e('payment_paid', ago(0, 10), { subject_id: id('01', 1), payload: { stage: 'deposit', paid_on: '2026-11-21', order_id: O(1) } }),
    // 소식에는 내지 않는 일 · 14일 밖 · 남의 업체
    e('design_sent', ago(0, 1), { subject_id: D(1) }),
    e('assignee_changed', ago(0, 1), { subject_id: P(1), payload: { assigned: true } }),
    e('status_changed', ago(30), { subject_id: P(1), to_status: 'on_hold' }),
    e('status_changed', ago(0, 1), { company_id: X, project_id: P(9), subject_id: P(9), to_status: 'cancelled' }),
  ];
  const r = await call(world(t), 't_staff');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const news = r.json.data.news;
  const who = (n) => (n.who ? n.who.kind + ':' + n.who.name : null);
  const pick = (kind) => news.filter((n) => n.kind === kind).map((n) => [n.label, n.project && n.project.title, who(n)]);
  // 배송 — 줄은 하나 그대로, 누가가 붙었다
  assert.deepEqual(pick('order_delivered'), [['설치로 넘어갔습니다', '예시 주방', 'member:나직원']]);
  // 일지에만 있는 일
  assert.deepEqual(pick('project_held'), [['프로젝트를 보류했습니다', '예시 붙박이장', 'member:가대표']]);
  assert.deepEqual(pick('order_started'), [['생산을 시작했습니다', '예시 주방', 'member:가대표']]);
  assert.deepEqual(pick('deposit_paid'), [['계약금이 들어왔습니다', '예시 주방', 'member:가대표']]);
  // 내지 않는 것
  for (const kind of ['design_sent', 'assignee_set', 'project_cancelled']) assert.deepEqual(pick(kind), [], kind);
  // 새 것부터 · 금액과 고객 이름은 없다
  assert.deepEqual([...news].map((n) => n.at), [...news].map((n) => n.at).sort().reverse());
  assert.equal(JSON.stringify(news).includes('300000'), false);
  // 일지가 없던 일(견적 승인)은 지금처럼 누가 없이
  assert.equal(who(news.find((n) => n.kind === 'quote_approved')), null);
});

test('소식 — 둘째 묶음: 제작 의뢰 · A/S 의 일지는 뽑은 줄과 짝지어 줄이 늘지 않는다. 의뢰 보내기 · 일정 잡음은 줄로, 날짜 바꿈 · 설계 시작은 내지 않는다', async () => {
  const t = tables();
  t.profiles = [
    { id: OWNER, name: '가대표' },
    { id: M_OWNER, name: '라영업' },
  ];
  const e = (company, project, type, at, extra = {}) => ({
    id: id('0f', Math.floor(Math.random() * 9000) + 1),
    company_id: company,
    project_id: project,
    actor_user_id: null,
    actor_kind: 'member',
    type,
    subject_type: null,
    subject_id: null,
    from_status: null,
    to_status: null,
    payload: {},
    created_at: at,
    ...extra,
  });
  t.project_events = [
    // 영업 사원 업체 — 의뢰 id('06', 1): 보냄 → 본사 추천 (뽑은 줄과 같은 일)
    e(M, P(5), 'request_created', ago(0, 9), { subject_id: id('06', 1), actor_user_id: M_OWNER }),
    e(M, P(5), 'request_recommended', ago(0, 7), { subject_id: id('06', 1), actor_kind: 'admin', actor_user_id: id('a9', 9) }),
    e(M, P(5), 'schedule_added', ago(0, 5), { subject_id: id('0b', 1), actor_user_id: M_OWNER, payload: { type: 'installation' } }),
    e(M, P(5), 'schedule_changed', ago(0, 4), { subject_id: id('0b', 1), actor_user_id: M_OWNER, to_status: 'scheduled', payload: { type: 'installation', moved: true } }),
    e(M, P(5), 'design_started', ago(0, 3), { subject_id: 'd-test-0001', actor_user_id: M_OWNER }),
    // 연출컷을 상담 단계에 넣은 것 — 프로젝트 창에만 낸다 (2026-12-07)
    e(M, P(5), 'render_attached', ago(0, 2), { subject_type: 'generation', subject_id: id('09', 1), actor_user_id: M_OWNER, payload: { added: 2 } }),
    // 받은 팩토리 — 받은 의뢰 id('06', 2) · 고객의 A/S 접수 id('05', 1) (뽑은 줄과 같은 일)
    e(F, P(2), 'request_received', ago(2), { subject_id: id('06', 2), actor_user_id: OWNER }),
    e(F, P(2), 'as_requested', ago(0, 4), { subject_id: id('05', 1), actor_kind: 'customer', actor_user_id: id('a9', 8) }),
  ];
  const who = (n) => (n.who ? n.who.kind + ':' + n.who.name : null);
  const m = (await call(world(t), 't_m')).json.data;
  assert.deepEqual(
    m.news.map((n) => [n.kind, n.label, who(n)]),
    [
      ['schedule_set_installation', '설치 일정을 잡았습니다', 'member:라영업'], // 5시간 전
      ['request_recommended', '본사 추천이 도착했습니다', null], // 7시간 전 — 글이 이미 본사라고 말한다
      ['request_sent', '제작 의뢰를 보냈습니다', 'member:라영업'], // 9시간 전
      ['request_accepted', '팩토리가 제작 의뢰를 받았습니다', null], // 2일 전 — 일지가 없던 일
    ]
  );
  const f = (await call(world(t), 't_owner')).json.data;
  const pick = (kind) => f.news.filter((n) => n.kind === kind).map((n) => who(n));
  assert.deepEqual(pick('request_received'), ['member:가대표']);
  assert.deepEqual(pick('as_requested'), ['customer:null', null], '4시간 전 접수에만 일지가 있다');
  assert.equal(f.news.length, 17, '줄 수는 그대로 (뽑은 줄 14 + 새 제작 의뢰 3)');
});

test('할 일 — 설치 날 고객 확인: 앞으로 7일 안의 설치 일정 가운데 확인 표시가 없는 것, 대표 · 실장에게만 (가장 이른 설치 날이 기한)', async () => {
  const at = (days) => new Date(AT + days * 86400000).toISOString();
  const S = (i, extra = {}) => ({
    id: id('0b', i),
    design_id: D(1),
    type: 'installation',
    status: 'scheduled',
    scheduled_at: at(3),
    customer_confirmed_at: null,
    ...extra,
  });
  const t = tables();
  t.design_schedules = [
    S(1), // 3일 뒤 · 확인 전 → 센다
    S(2, { scheduled_at: at(1), status: 'confirmed' }), // 내일 · 확인 전 → 센다 (가장 이르다)
    S(3, { customer_confirmed_at: at(-1) }), // 확인했다
    S(4, { scheduled_at: at(10) }), // 7일 밖
    S(5, { scheduled_at: at(-1) }), // 지난 일정
    S(6, { status: 'cancelled' }), // 취소
    S(7, { type: 'delivery' }), // 납품은 묻지 않는다
    S(8, { design_id: D(9) }), // 남의 업체 설계
  ];
  const pick = async (token) =>
    (await call(world(t), token)).json.data.todo.find((x) => x.kind === 'install_confirm') || null;
  assert.deepEqual(await pick('t_owner'), {
    kind: 'install_confirm',
    label: '설치 날 고객 확인',
    count: 2,
    go: 'p-install',
    due: at(1),
  });
  assert.equal((await pick('t_manager')).count, 2);
  assert.equal(await pick('t_staff'), null);
  // 모두 확인했으면 할 일이 없다
  t.design_schedules = [S(3, { customer_confirmed_at: at(-1) })];
  assert.equal(await pick('t_owner'), null);
});

test('할 일 — 설치 날 변경 요청: 고객이 바꿔 달라고 한 열린 설치 일정, 대표 · 실장에게만 (DB 0082 전이면 없다)', async () => {
  const at = (days) => new Date(AT + days * 86400000).toISOString();
  const S = (i, extra = {}) => ({
    id: id('0c', i),
    design_id: D(1),
    type: 'installation',
    status: 'scheduled',
    scheduled_at: at(20),
    customer_confirmed_at: null,
    customer_change_requested_at: null,
    ...extra,
  });
  const t = tables();
  t.design_schedules = [
    S(1, { customer_change_requested_at: at(-1) }), // 20일 뒤 · 요청 → 센다 (7일 밖이어도)
    S(2, { scheduled_at: at(5), customer_change_requested_at: at(0) }), // 5일 뒤 · 요청 → 센다 (가장 이르다)
    S(3), // 요청 없음
    S(4, { status: 'cancelled', customer_change_requested_at: at(-1) }), // 취소
    S(5, { status: 'completed', customer_change_requested_at: at(-1) }), // 끝남
    S(6, { design_id: D(9), customer_change_requested_at: at(-1) }), // 남의 업체 설계
  ];
  const pick = async (token, w = world(t)) =>
    (await call(w, token)).json.data.todo.find((x) => x.kind === 'install_change') || null;
  assert.deepEqual(await pick('t_owner'), {
    kind: 'install_change',
    label: '설치 날 변경 요청',
    count: 2,
    go: 'p-install',
    due: at(5),
  });
  assert.equal((await pick('t_manager')).count, 2);
  assert.equal(await pick('t_staff'), null);
});

test('할 일 — 휴지통에 넣은 프로젝트(DB 0096)의 설치 일정은 「설치 날 고객 확인」 · 「설치 날 변경 요청」에 세지 않는다. 되살리면 다시 센다', async () => {
  const at = (days) => new Date(AT + days * 86400000).toISOString();
  const S = (i, extra = {}) => ({
    id: id('0d', 100 + i),
    design_id: D(1),
    type: 'installation',
    status: 'scheduled',
    scheduled_at: at(3),
    customer_confirmed_at: null,
    customer_change_requested_at: null,
    ...extra,
  });
  const t = tables();
  t.design_schedules = [
    S(1), // 프로젝트 1 의 설계 · 확인 전
    S(2, { scheduled_at: at(2), customer_change_requested_at: at(-1) }), // 프로젝트 1 의 설계 · 변경 요청
    S(3, { design_id: D(2), scheduled_at: at(5) }), // 프로젝트에 잇지 않은 설계 · 확인 전
    S(4, { design_id: D(2), scheduled_at: at(6), customer_change_requested_at: at(-1) }), // 프로젝트에 잇지 않은 설계 · 변경 요청
  ];
  const fake = world(t);
  const pick = async () => {
    const todo = (await call(fake, 't_owner')).json.data.todo;
    return ['install_confirm', 'install_change'].map((k) => {
      const x = todo.find((y) => y.kind === k);
      return x ? [x.count, x.due] : null;
    });
  };
  assert.deepEqual(await pick(), [[4, at(2)], [2, at(2)]]);
  // 프로젝트 1 을 휴지통에 — 그 설계의 일정은 빠지고, 프로젝트 없는 설계의 일정만 남는다
  fake.db.projects.find((x) => x.id === P(1)).trashed_at = at(0);
  assert.deepEqual(await pick(), [[2, at(5)], [1, at(6)]]);
  fake.db.projects.find((x) => x.id === P(1)).trashed_at = null;
  assert.deepEqual(await pick(), [[4, at(2)], [2, at(2)]]);
});

// ── 출처 (project-source.js, 2026-12-07 「연출컷 상담 / 영업 제작 의뢰 구분」) ──

const C = (i) => id('0c', i);
/** 연출컷으로 들어온 상담 C(1) · 연출컷 없는 상담 C(2), F 가 받아 P(1) 에 이은 사본 C(11) */
function sourceTables() {
  const t = tables();
  t.consultations = [
    { id: C(1), company_id: null, project_id: null, origin_consultation_id: null, generation_id: id('09', 1), status: 'assigned' },
    { id: C(2), company_id: null, project_id: null, origin_consultation_id: null, generation_id: null, status: 'assigned' },
    { id: C(11), company_id: F, project_id: P(1), origin_consultation_id: C(1), generation_id: null, status: 'in_progress' },
  ];
  t.consult_assignments[0].consultation_id = C(2); // 5시간 전
  t.consult_assignments[1].consultation_id = C(1); // 1시간 전
  return t;
}
const sourcesOf = (d) => d.news.map((n) => [n.kind, n.project && n.project.title, n.source === undefined ? null : n.source]);

test('소식 출처 — 프로젝트 줄은 그 프로젝트의 출처, 새 상담은 연출컷으로 들어왔으면 render, 새 제작 의뢰는 sales. 그 밖은 칸이 없다', async () => {
  const fake = world(sourceTables());
  const d = (await call(fake, 't_owner')).json.data;
  assert.deepEqual(sourcesOf(d), [
    ['consult_assigned', null, 'render'], // 연출컷으로 들어온 상담
    ['order_delivered', '예시 주방', 'render'], // 그 상담을 이은 프로젝트
    ['as_requested', '예시 붙박이장', 'sales'], // 받은 제작 의뢰로 생긴 프로젝트
    ['consult_assigned', null, null], // 연출컷 없는 상담
    ['quote_rejected', null, null], // 프로젝트에 잇지 않은 설계
    ['request_offered', null, 'sales'],
    ['request_offered', null, 'sales'],
    ['order_created', '예시 주방', 'render'],
    ['quote_approved', '예시 주방', 'render'],
    ['consult_assigned', null, null], // 배정 줄에 상담 번호가 없다
    ['quote_viewed', '예시 주방', 'render'],
    ['request_received', '예시 붙박이장', 'sales'],
    ['quote_sent', '예시 주방', 'render'],
    ['request_offered', null, 'sales'],
    ['order_completed', '예시 붙박이장', 'sales'],
    ['approval_approved', '예시 붙박이장', 'sales'],
    ['as_requested', '예시 붙박이장', 'sales'],
  ]);
  // 값이 없으면 null 이 아니라 칸 자체가 없다
  assert.equal('source' in d.news[3], false);
  assert.deepEqual(Object.keys(d.news[0]).sort(), ['at', 'go', 'kind', 'label', 'project', 'source']);
  // 싣는 것은 낱말 하나 — 상담 · 연출컷 · 의뢰 번호는 나가지 않는다
  const text = JSON.stringify(d.news);
  for (const no of [C(1), C(11), id('09', 1), id('06', 2)]) assert.equal(text.includes(no), false, no);
  // 줄 수만큼 묻지 않는다 — 상담 표는 세 번(새 상담 · 프로젝트에 이은 상담 · 그 원래 상담), 받은 의뢰는 한 번
  const asked = fake.calls.rest.filter((c) => c.method === 'GET');
  assert.equal(asked.filter((c) => c.path === 'consultations').length, 3);
  assert.equal(asked.filter((c) => c.path === 'production_requests' && c.query.includes('factory_project_id=in.')).length, 1);
  // 자기 업체 것만 읽는다
  for (const c of asked.filter((x) => x.path === 'consultations' && x.query.includes('project_id=in.')))
    assert.ok(c.query.includes(`company_id=eq.${F}`), c.query);
  for (const c of asked.filter((x) => x.path === 'production_requests' && x.query.includes('factory_project_id=in.')))
    assert.ok(c.query.includes(`factory_company_id=eq.${F}`), c.query);
});

test('소식 출처 — 남의 업체의 상담 · 제작 의뢰가 우리 프로젝트 번호를 가리켜도 출처가 붙지 않는다, 돌려보낸 상담도 아니다', async () => {
  const t = tables();
  t.consultations = [
    { id: C(1), company_id: null, project_id: null, origin_consultation_id: null, generation_id: id('09', 1), status: 'assigned' },
    // 남의 팩토리(X)의 사본이 우리 프로젝트 P(1) 번호를 달고 있다
    { id: C(12), company_id: X, project_id: P(1), origin_consultation_id: C(1), generation_id: null, status: 'in_progress' },
    // 우리가 돌려보낸 사본
    { id: C(13), company_id: F, project_id: P(1), origin_consultation_id: C(1), generation_id: null, status: 'returned' },
  ];
  // 남의 팩토리(X)가 받은 의뢰가 우리 프로젝트 P(1) 번호를 달고 있다
  t.production_requests.push({ id: id('06', 9), company_id: M, project_id: null, status: 'accepted', round: 1, status_at: ago(20), factory_company_id: X, factory_project_id: P(1) });
  const d = (await call(world(t), 't_owner')).json.data;
  const mine = d.news.filter((n) => n.project && n.project.title === '예시 주방');
  assert.ok(mine.length > 0);
  for (const n of mine) assert.equal('source' in n, false, n.kind);
});

test('소식 출처 — 상담 표를 못 읽어도 소식은 그대로 나간다 (출처만 빠진다)', async () => {
  const plain = (await call(world(tables()), 't_owner')).json.data;
  const fake = createFake({
    tables: sourceTables(),
    users: USERS,
    nowMs: AT,
    failDb: (method, path) => (method === 'GET' && path === 'consultations' ? 500 : null),
  });
  const r = await call(fake, 't_owner');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const strip = (news) =>
    news.map((row) => {
      const rest = { ...row };
      delete rest.source;
      return rest;
    });
  assert.deepEqual(strip(r.json.data.news), strip(plain.news));
  // 읽지 않고 아는 것(새 제작 의뢰)만 남는다
  assert.deepEqual([...new Set(r.json.data.news.filter((n) => n.source).map((n) => n.kind))], ['request_offered']);
  assert.deepEqual(r.json.data.todo, plain.todo);
});

test('소식 출처 — 영업 사원 업체는 받은 의뢰를 묻지 않고, 자기가 낸 의뢰의 소식에는 출처가 없다', async () => {
  const fake = world(sourceTables());
  const d = (await call(fake, 't_m')).json.data;
  assert.deepEqual(sourcesOf(d), [
    ['request_recommended', '영업 신발장', null],
    ['request_accepted', null, null],
  ]);
  assert.equal(fake.calls.rest.some((c) => c.path === 'production_requests' && c.query.includes('factory_project_id')), false);
});

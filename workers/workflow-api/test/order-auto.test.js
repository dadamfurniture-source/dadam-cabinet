/**
 * 계약 만들기(계약 금액 · 수금 일정 두 줄) · 일어난 일로 수주 상태 넘기기 (src/orders.js · src/order-auto.js).
 * 2026-12-08 대표님 「계약 만들기」 창 · 「상태 = 일어난 일로 자동 — 설치 날 → 설치 중 · 설치 완료 보고 + 잔금 → 완료」.
 *
 * 고정하는 것
 *   1) 계약 금액 — 안 보내면 확인서 합계, 다른 금액은 대표 · 실장만, 모양이 틀리면 422
 *   2) 새 수주의 수금 일정 — 계약금 절반(원 아래 버림 · 오늘) · 잔금 나머지(설치일, 없으면 오늘), 같은 문서로 다시 불러도 두 번 넣지 않는다
 *   3) 설치 완료 보고 + 잔금 → 완료 — 보고 뒤 · 수금 뒤 어느 쪽이 나중이든, 돈이 남았으면 「설치 중」까지 · 남은 돈만큼 잔금 일정
 *   4) 설치 날 → 설치 중 — 오늘 · 지난 설치 일정의 생산 중 수주만, 앞날 · 받은 팩토리가 이끄는 수주는 그대로
 * 시계에 기대지 않는다 — 오늘은 NOW 로 적어 넘긴다. 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { createOrderFromDocument } from '../src/orders.js';
import { completeIfDone, isInstallMoveTime, runInstallDayMove } from '../src/order-auto.js';
import { ENV, createFake, callWorker, withFetch } from './helpers/distribution-fake.js';

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const HQ = cid(9);
const A = cid(1); // 스스로 생산하는 팩토리 (Agent)
const M = cid(2); // 영업 사원 업체
const OWNER = uid(11);
const STAFF = uid(12);
const M_OWNER = uid(21);
const P1 = rid(1);
const D1 = rid(11);
const DOC = rid(21);
const O1 = rid(31);
const S1 = rid(41);
const PAY_D = rid(51);
const PAY_B = rid(52);
const NOW = Date.parse('2026-12-09T03:00:00Z'); // 한국 12-09 낮 12시
const PHOTO = `${A}/${O1}/${rid(61)}.jpg`;

/** order: 이미 있는 수주의 칸(없으면 수주 없음) · install: 설치 일정 시각(null 이면 없음) · paid: 받은 줄 */
function tables({ order = null, install = '2026-12-20T01:00:00.000Z', payments = [], reports = [], company = A, total = 1100001 } = {}) {
  return {
    companies: [
      { id: HQ, kind: 'hq', name: '본사', plan: null, status: 'active' },
      { id: A, kind: 'partner', name: '가나 팩토리', plan: 'agent', status: 'active' },
      { id: M, kind: 'partner', name: '다라 영업', plan: 'manager', status: 'active' },
    ],
    company_members: [
      { company_id: A, user_id: OWNER, role: 'owner', status: 'active' },
      { company_id: A, user_id: STAFF, role: 'staff', status: 'active' },
      { company_id: M, user_id: M_OWNER, role: 'owner', status: 'active' },
    ],
    projects: [{ id: P1, company_id: company, title: '예시 주방', status: 'active', assignee_id: null, trashed_at: null, created_at: '2026-12-01T00:00:00Z' }],
    designs: [{ id: D1, company_id: company, project_id: P1, user_id: company === A ? OWNER : M_OWNER, title: '예시 주방' }],
    design_documents: [
      { id: DOC, design_id: D1, snapshot_id: null, doc_type: 'customer_confirmation', decision: 'approved', customer_name: '고객', totals: { subtotal: 1000001, vat: 100000, total } },
    ],
    design_schedules: install ? [{ id: S1, design_id: D1, type: 'installation', status: 'scheduled', scheduled_at: install }] : [],
    orders: order
      ? [
          {
            id: O1, order_no: 'SO-20261209-AAAA', design_id: D1, document_id: DOC, project_id: P1, company_id: company, customer_name: '고객',
            contract_amount: 1000000, received_amount: 0, status: 'in_production', delivered_at: null, completed_at: null, note: null,
            ordered_at: '2026-12-02T00:00:00Z', created_at: '2026-12-02T00:00:00Z', ...order,
          },
        ]
      : [],
    order_payments: payments,
    order_reports: reports,
    order_events: [],
    project_events: [],
    production_requests: [],
  };
}
const fakeOf = (opts) => createFake({ tables: tables(opts), nowMs: NOW });
const call = (fake, method, path, token, body) => callWorker(worker, fake, path, token, { method, body });
const paid = (stage, amount, id, paidOn = '2026-12-03') => ({ id, order_id: O1, stage, amount, due_on: '2026-12-03', paid_on: paidOn });
const report = () => ({ id: rid(71), order_id: O1, company_id: A, kind: 'install_done', note: null, photos: [PHOTO], created_at: '2026-12-08T00:00:00Z' });
const orderOf = (fake) => fake.db.orders.find((o) => o.id === O1) || fake.db.orders[0];
const moves = (fake) => fake.db.order_events.map((e) => [e.from_status, e.to_status, e.requested_by || null]);
const logged = (fake) => fake.db.project_events.filter((e) => e.type === 'order_status').map((e) => [e.to_status, (e.payload || {}).by || null]);

// ── 1) · 2) 계약 만들기 ─────────────────────────────────────────

test('계약 만들기 — 금액을 안 보내면 확인서 합계, 수금 일정 두 줄: 계약금 절반(원 아래 버림 · 오늘) · 잔금 나머지(설치일)', async () => {
  const fake = fakeOf();
  const { order, reused } = await withFetch(fake, () => createOrderFromDocument(ENV, { documentId: DOC, user: { id: OWNER }, nowMs: NOW }));
  assert.equal(reused, false);
  assert.equal(order.contract_amount, 1100001);
  const lines = fake.db.order_payments.map((p) => [p.stage, p.amount, p.due_on, p.paid_on || null, p.order_id === order.id]);
  assert.deepEqual(lines, [
    ['deposit', 550000, '2026-12-09', null, true],
    ['balance', 550001, '2026-12-20', null, true],
  ]);
  // 같은 문서로 다시 — 기존 수주, 줄을 두 번 넣지 않는다
  const again = await withFetch(fake, () => createOrderFromDocument(ENV, { documentId: DOC, user: { id: OWNER }, nowMs: NOW }));
  assert.equal(again.reused, true);
  assert.equal(fake.db.order_payments.length, 2);
  assert.equal(fake.db.orders.length, 1);
});

test('계약 만들기 — 계약 금액을 고쳐 적기는 대표 · 실장만, 그 금액으로 줄을 나눈다 · 모양이 틀리면 422', async () => {
  const fake = fakeOf();
  // 직원 — 합계와 같은 금액은 되지만 다른 금액은 403
  const no = await call(fake, 'POST', `/documents/${DOC}/order`, STAFF, { contract_amount: 900000 });
  assert.equal(no.status, 403, JSON.stringify(no.json));
  assert.equal(no.json.code, 'not_manager');
  assert.equal(fake.db.orders.length, 0);
  for (const bad of [0, -1, 1.5, 'abc', 10_000_000_001]) {
    const r = await call(fake, 'POST', `/documents/${DOC}/order`, OWNER, { contract_amount: bad });
    assert.equal(r.status, 422, `${bad}: ${JSON.stringify(r.json)}`);
  }
  assert.equal(fake.db.orders.length, 0);
  const ok = await call(fake, 'POST', `/documents/${DOC}/order`, OWNER, { contract_amount: 900001 });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  assert.equal(ok.json.data.contract_amount, 900001);
  assert.deepEqual(fake.db.order_payments.map((p) => [p.stage, p.amount]), [['deposit', 450000], ['balance', 450001]]);
  assert.equal(fake.db.order_payments[1].due_on, '2026-12-20');
});

test('계약 만들기 — 직원이 합계 그대로 보내면 된다 · 설치일이 지금 정해지면 잔금 날도 그 날', async () => {
  const fake = fakeOf({ install: null });
  const staff = await call(fake, 'POST', `/documents/${DOC}/order`, STAFF, { contract_amount: 1100001 });
  assert.equal(staff.status, 409); // 설치일 먼저 (2026-12-08)
  assert.equal(staff.json.code, 'install_date_required');
  const r = await call(fake, 'POST', `/documents/${DOC}/order`, OWNER, { install_at: '2026-12-24T10:00:00+09:00' });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.deepEqual(fake.db.order_payments.map((p) => [p.stage, p.amount]), [['deposit', 550000], ['balance', 550001]]);
  assert.equal(fake.db.order_payments.find((p) => p.stage === 'balance').due_on, '2026-12-24');
});

// ── 3) 설치 완료 보고 + 잔금 → 완료 ─────────────────────────────

// 2026-12-08 대표님 「계약금액 적을 때 부가세 포함, 미포함 체크박스」 · 답 「미포함 = 계약 금액이 합계 ÷ 1.1 (부가세 안 받는 계약)」
test('계약 만들기 — 부가세 미포함: 계약 금액 = 확인서 합계 ÷ 1.1 (반올림), 수주에 vat_included false · 줄도 그 금액으로 · 대표 · 실장만', async () => {
  // 직원은 못 한다 (금액이 달라진다)
  const fake0 = fakeOf();
  const no = await call(fake0, 'POST', `/documents/${DOC}/order`, STAFF, { vat_included: false });
  assert.equal(no.status, 403, JSON.stringify(no.json));
  assert.equal(no.json.code, 'not_manager');
  assert.equal(fake0.db.orders.length, 0);
  // 대표 — 1,100,001 ÷ 1.1 = 1,000,000.9… → 1,000,001
  const fake = fakeOf();
  const r = await call(fake, 'POST', `/documents/${DOC}/order`, OWNER, { vat_included: false });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.data.contract_amount, 1000001);
  assert.equal(fake.db.orders[0].vat_included, false);
  assert.deepEqual(fake.db.order_payments.map((p) => [p.stage, p.amount]), [['deposit', 500000], ['balance', 500001]]);
  // 미포함 + 고쳐 적은 금액 — 그 금액 그대로
  const fake2 = fakeOf();
  const r2 = await call(fake2, 'POST', `/documents/${DOC}/order`, OWNER, { vat_included: false, contract_amount: 950000 });
  assert.equal(r2.status, 201, JSON.stringify(r2.json));
  assert.deepEqual([fake2.db.orders[0].contract_amount, fake2.db.orders[0].vat_included], [950000, false]);
  // 포함(기본 · true · 그 밖의 값) — 칸을 싣지 않는다 (DB 기본값)
  for (const body of [{}, { vat_included: true }, { vat_included: 'no' }]) {
    const f = fakeOf();
    const ok = await call(f, 'POST', `/documents/${DOC}/order`, OWNER, body);
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.equal(f.db.orders[0].contract_amount, 1100001);
    assert.equal('vat_included' in f.db.orders[0], false);
  }
});

test('완료 — 설치 중 · 설치 완료 보고가 있는 수주에 잔금 받은 날을 적으면 저절로 완료 (기록 · 일지 by done)', async () => {
  const fake = fakeOf({
    order: { status: 'delivered', delivered_at: '2026-12-08T00:00:00Z' },
    payments: [paid('deposit', 500000, PAY_D), paid('balance', 500000, PAY_B, null)],
    reports: [report()],
  });
  const r = await call(fake, 'PATCH', `/orders/${O1}/payments/${PAY_B}`, OWNER, { paid_on: '2026-12-09' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.order_status, 'completed');
  assert.equal(orderOf(fake).status, 'completed');
  assert.ok(orderOf(fake).completed_at);
  assert.deepEqual(moves(fake), [['delivered', 'completed', OWNER]]);
  assert.deepEqual(logged(fake), [['completed', 'done']]);
});

test('완료 — 보고가 없으면 잔금을 다 받아도 그대로, 그 뒤 설치 완료 보고를 올리면 완료', async () => {
  const fake = fakeOf({
    order: { status: 'delivered', delivered_at: '2026-12-08T00:00:00Z' },
    payments: [paid('deposit', 500000, PAY_D), paid('balance', 500000, PAY_B, null)],
  });
  const pay = await call(fake, 'PATCH', `/orders/${O1}/payments/${PAY_B}`, OWNER, { paid_on: '2026-12-09' });
  assert.equal(pay.status, 200, JSON.stringify(pay.json));
  assert.equal('order_status' in pay.json.data, false);
  assert.equal(orderOf(fake).status, 'delivered');
  const rep = await call(fake, 'POST', `/orders/${O1}/reports`, OWNER, { kind: 'install_done', photo_paths: [PHOTO] });
  assert.equal(rep.status, 201, JSON.stringify(rep.json));
  assert.equal(rep.json.data.order_status, 'completed');
  assert.equal(orderOf(fake).status, 'completed');
  assert.deepEqual(logged(fake), [['completed', 'done']]);
});

test('완료 — 돈이 남았는데 설치 완료 보고를 올리면 「설치 중」까지 · 일정 없는 남은 돈만큼 잔금 일정, 그 뒤 잔금을 받으면 완료', async () => {
  const fake = fakeOf({ order: { status: 'in_production' }, payments: [paid('deposit', 500000, PAY_D)] });
  const rep = await call(fake, 'POST', `/orders/${O1}/reports`, OWNER, { kind: 'install_done', photo_paths: [PHOTO] });
  assert.equal(rep.status, 201, JSON.stringify(rep.json));
  assert.equal(rep.json.data.order_status, 'delivered');
  assert.equal(orderOf(fake).status, 'delivered');
  const made = fake.db.order_payments.filter((p) => p.stage === 'balance');
  assert.deepEqual(made.map((p) => [p.amount, p.due_on, p.paid_on || null]), [[500000, '2026-12-20', null]]);
  const pay = await call(fake, 'PATCH', `/orders/${O1}/payments/${made[0].id}`, OWNER, { paid_on: '2026-12-21' });
  assert.equal(pay.json.data.order_status, 'completed');
  assert.deepEqual(moves(fake).map((m) => m.slice(0, 2)), [['in_production', 'delivered'], ['delivered', 'completed']]);
});

test('완료 — 접수 · 완료 · 취소 수주, 승인을 기다리는 요청이 있는 수주는 그대로 · 던지지 않는다', async () => {
  for (const status of ['confirmed', 'completed', 'cancelled']) {
    const fake = fakeOf({
      order: { status, completed_at: status === 'completed' ? '2026-12-08T00:00:00Z' : null },
      payments: [paid('deposit', 500000, PAY_D), paid('balance', 500000, PAY_B)],
      reports: [report()],
    });
    assert.equal(await withFetch(fake, () => completeIfDone(ENV, null, { orderId: O1, user: { id: OWNER } })), null, status);
    assert.equal(orderOf(fake).status, status);
  }
  const fake = fakeOf({
    order: { status: 'delivered' },
    payments: [paid('deposit', 500000, PAY_D), paid('balance', 500000, PAY_B)],
    reports: [report()],
  });
  fake.db.order_events.push({ id: rid(81), company_id: A, order_id: O1, kind: 'revert', from_status: 'delivered', to_status: 'in_production', state: 'pending' });
  assert.equal(await withFetch(fake, () => completeIfDone(ENV, null, { orderId: O1, user: { id: OWNER } })), null);
  assert.equal(orderOf(fake).status, 'delivered');
  assert.equal(await withFetch(fake, () => completeIfDone(ENV, null, { orderId: 'x', user: null })), null);
});

// ── 4) 설치 날 → 설치 중 ────────────────────────────────────────

test('설치 날 — 오늘 · 지난 설치 일정의 생산 중 수주는 「설치 중」(기록 요청자 없음 · 일지 by install_day), 앞날은 그대로', async () => {
  const today = fakeOf({ order: { status: 'in_production' }, install: '2026-12-09T05:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  assert.deepEqual(await withFetch(today, () => runInstallDayMove(ENV, { nowMs: NOW })), { moved: 1, skipped: 0 });
  assert.equal(orderOf(today).status, 'delivered');
  assert.ok(orderOf(today).delivered_at);
  assert.deepEqual(moves(today), [['in_production', 'delivered', null]]);
  assert.deepEqual(logged(today), [['delivered', 'install_day']]);
  // 다시 돌아도 한 번만
  assert.deepEqual(await withFetch(today, () => runInstallDayMove(ENV, { nowMs: NOW + 600000 })), { moved: 0, skipped: 0 });
  assert.equal(today.db.order_events.length, 1);

  // 한국 날짜로 오늘 밤 23시 — 오늘이다. 내일 0시 — 아직이다
  const late = fakeOf({ order: { status: 'in_production' }, install: '2026-12-09T14:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  assert.equal((await withFetch(late, () => runInstallDayMove(ENV, { nowMs: NOW }))).moved, 1);
  const tomorrow = fakeOf({ order: { status: 'in_production' }, install: '2026-12-09T15:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  assert.deepEqual(await withFetch(tomorrow, () => runInstallDayMove(ENV, { nowMs: NOW })), { moved: 0, skipped: 0 });
  assert.equal(orderOf(tomorrow).status, 'in_production');
});

test('설치 날 — 접수 · 설치 중 수주, 일정을 뒤로 미룬 수주, 취소한 일정, 승인을 기다리는 수주는 그대로', async () => {
  for (const status of ['confirmed', 'delivered', 'completed']) {
    const fake = fakeOf({ order: { status, completed_at: status === 'completed' ? '2026-12-08T00:00:00Z' : null }, install: '2026-12-08T05:00:00.000Z' });
    assert.equal((await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW }))).moved, 0, status);
    assert.equal(orderOf(fake).status, status);
  }
  // 지난 일정이 하나 있지만 가장 늦은 일정이 앞날이다
  const moved = fakeOf({ order: { status: 'in_production' }, install: '2026-12-08T05:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  moved.db.design_schedules.push({ id: rid(42), design_id: D1, type: 'installation', status: 'scheduled', scheduled_at: '2026-12-15T05:00:00.000Z' });
  assert.deepEqual(await withFetch(moved, () => runInstallDayMove(ENV, { nowMs: NOW })), { moved: 0, skipped: 1 });
  // 취소한 일정
  const cancelled = fakeOf({ order: { status: 'in_production' }, install: '2026-12-08T05:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  cancelled.db.design_schedules[0].status = 'cancelled';
  assert.equal((await withFetch(cancelled, () => runInstallDayMove(ENV, { nowMs: NOW }))).moved, 0);
  // 승인을 기다리는 요청이 있다 — 손으로 옮길 때와 같은 검사에 걸려 그대로
  const waiting = fakeOf({ order: { status: 'in_production' }, install: '2026-12-08T05:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  waiting.db.order_events.push({ id: rid(82), company_id: A, order_id: O1, kind: 'revert', from_status: 'in_production', to_status: 'confirmed', state: 'pending' });
  assert.deepEqual(await withFetch(waiting, () => runInstallDayMove(ENV, { nowMs: NOW })), { moved: 0, skipped: 1 });
  assert.equal(orderOf(waiting).status, 'in_production');
});

test('설치 날 — 받은 팩토리가 이끄는 영업 사원 수주는 옮기지 않는다 (팩토리 단계가 옮긴다)', async () => {
  const fake = fakeOf({ company: M, order: { status: 'in_production' }, install: '2026-12-08T05:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  fake.db.production_requests.push({
    id: rid(91), company_id: M, factory_company_id: A, design_id: D1, draft_id: null, project_id: P1, factory_project_id: null,
    status: 'accepted', work_stage: 'in_production', stage_at: '2026-12-05T00:00:00Z', created_at: '2026-12-03T00:00:00Z',
  });
  assert.deepEqual(await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW })), { moved: 0, skipped: 1 });
  assert.equal(orderOf(fake).status, 'in_production');
});

test('설치 날 옮기기는 10분마다 (분 % 10 === 3)', () => {
  assert.equal(isInstallMoveTime(Date.parse('2026-12-09T03:03:00Z')), true);
  assert.equal(isInstallMoveTime(Date.parse('2026-12-09T03:13:20Z')), true);
  assert.equal(isInstallMoveTime(Date.parse('2026-12-09T03:05:00Z')), false);
});

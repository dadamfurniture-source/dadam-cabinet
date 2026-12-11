/**
 * 계약 만들기(계약 금액 · 수금 일정 두 줄) · 일어난 일로 수주 상태 넘기기 (src/orders.js · src/order-auto.js).
 * 2026-12-08 대표님 「계약 만들기」 창 · 「상태 = 일어난 일로 자동 — 설치 날 → 설치 중 · 설치 완료 보고 + 잔금 → 완료」.
 *
 * 고정하는 것
 *   1) 계약 금액 — 안 보내면 확인서 합계, 다른 금액은 대표 · 실장만, 모양이 틀리면 422
 *   2) 새 수주의 수금 일정 — 계약금 절반(원 아래 버림 · 오늘) · 잔금 나머지(설치일, 없으면 오늘), 같은 문서로 다시 불러도 두 번 넣지 않는다
 *   3) 설치 완료 보고 + 잔금 → 완료 — 보고 뒤 · 수금 뒤 어느 쪽이 나중이든, 돈이 남았으면 「설치 중」까지 · 남은 돈만큼 잔금 일정
 *   4) 설치 날 → 설치 중 — 오늘 · 지난 설치 일정의 생산 중 수주만, 앞날 · 받은 팩토리가 이끄는 수주는 그대로
 *   2026-12-09 코드 점검
 *   5) 계약의 근거 — 거둔 확인서 · 새 판에 밀린 확인서 · 보류 · 그만둠 · 휴지통 프로젝트로는 계약을 만들지 않는다
 *   6) 수주 번호 — 한국 날짜, 겹치면 순번을 붙여 다시, 끝내 못 만들면 한국어 409 · 먼저 넣은 설치 일정도 지운다
 *   7) 계약금은 프로젝트 기준 — 같은 프로젝트의 수주 가운데 하나라도 받았으면 「생산 시작」이 된다
 *   8) 사람이 되돌린 수주(설치 중 → 생산 중 · 완료 → 설치 중)는 자동 옮김이 다시 돌려놓지 않는다 · 바로 완료로 갈 때 delivered_at
 * 시계에 기대지 않는다 — 오늘은 NOW 로 적어 넘긴다. 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { ORDER_NO_TRIES, buildOrderNo, createOrderFromDocument } from '../src/orders.js';
import { depositPaidAcross, orderDepositPaid } from '../src/order-events.js';
import { safeOrderNo } from '../src/push/messages.js';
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

// ── 5) 계약의 근거 — 거둔 확인서 · 새 판에 밀린 확인서 · 멈춘 프로젝트 (2026-12-09 코드 점검) ──────────
// 전에는 서버가 종류 · 승인만 봤다 — 승인된 뒤에 거둔 확인서, 새 판이 나온 옛 확인서로도 수주가 생겼고 보류 · 그만둠 · 휴지통 프로젝트도 묻지 않았다

const docOf = (fake) => fake.db.design_documents.find((d) => d.id === DOC);
const projectOf = (fake) => fake.db.projects.find((p) => p.id === P1);

test('계약 만들기 — 승인된 뒤에 거둔 확인서는 409 document_revoked, 새 판에 밀린 확인서는 409 document_superseded (수주 · 수금 일정 없음)', async () => {
  const revoked = fakeOf();
  Object.assign(docOf(revoked), { status: 'revoked' });
  const a = await call(revoked, 'POST', `/documents/${DOC}/order`, OWNER, {});
  assert.deepEqual([a.status, a.json.code], [409, 'document_revoked'], JSON.stringify(a.json));
  assert.equal(a.json.message, '거둔 확인서로는 계약을 만들 수 없습니다 — 확인서를 다시 보내 고객 확인을 받아 주세요');
  assert.deepEqual([revoked.db.orders.length, revoked.db.order_payments.length], [0, 0]);

  // 새 판을 내면 승인된 옛 판은 상태를 지킨 채 superseded_by 만 찬다 (documents.js supersedePriorRevisions)
  const old = fakeOf();
  Object.assign(docOf(old), { status: 'approved', superseded_by: rid(22) });
  const b = await call(old, 'POST', `/documents/${DOC}/order`, OWNER, {});
  assert.deepEqual([b.status, b.json.code], [409, 'document_superseded'], JSON.stringify(b.json));
  assert.equal(b.json.message, '고친 확인서가 새로 나와 이 확인서로는 계약을 만들 수 없습니다 — 가장 최근 확인서로 만들어 주세요');
  assert.equal(old.db.orders.length, 0);

  // 살아 있는 가장 새 판 — 그대로 된다
  const live = fakeOf();
  Object.assign(docOf(live), { status: 'approved', superseded_by: null });
  assert.equal((await call(live, 'POST', `/documents/${DOC}/order`, OWNER, {})).status, 201);
});

test('계약 만들기 — 이미 만든 수주는 확인서를 거둔 뒤에도 그대로 돌려준다 (멱등 — 새로 만들지 않는다)', async () => {
  const fake = fakeOf({ order: { status: 'confirmed' } });
  Object.assign(docOf(fake), { status: 'revoked' });
  const r = await call(fake, 'POST', `/documents/${DOC}/order`, OWNER, {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.data.id, r.json.data.reused], [O1, true]);
  assert.equal(fake.db.orders.length, 1);
});

test('계약 만들기 — 보류 · 그만둔 · 휴지통 프로젝트는 409 (project_on_hold · project_cancelled · project_trashed), 다시 진행하면 된다', async () => {
  const cases = [
    [{ status: 'on_hold' }, 'project_on_hold', '보류한 프로젝트는 계약을 만들 수 없습니다 — 「다시 진행」으로 바꾼 뒤 다시 해 주세요'],
    [{ status: 'cancelled' }, 'project_cancelled', '그만둔 프로젝트는 계약을 만들 수 없습니다 — 「다시 진행」으로 바꾼 뒤 다시 해 주세요'],
    [{ trashed_at: '2026-12-08T00:00:00Z' }, 'project_trashed', '휴지통에 있는 프로젝트는 계약을 만들 수 없습니다 — 프로젝트를 되살린 뒤 다시 해 주세요'],
  ];
  for (const [patch, code, message] of cases) {
    const fake = fakeOf({ install: null });
    Object.assign(projectOf(fake), patch);
    // 설치일을 같이 보내도 일정을 넣기 전에 막는다
    const r = await call(fake, 'POST', `/documents/${DOC}/order`, OWNER, { install_at: '2026-12-24T10:00:00+09:00' });
    assert.deepEqual([r.status, r.json.code, r.json.message], [409, code, message], JSON.stringify(r.json));
    assert.deepEqual([fake.db.orders.length, fake.db.design_schedules.length], [0, 0], code);
    // 다시 진행 · 되살린 뒤
    Object.assign(projectOf(fake), { status: 'active', trashed_at: null });
    assert.equal((await call(fake, 'POST', `/documents/${DOC}/order`, OWNER, { install_at: '2026-12-24T10:00:00+09:00' })).status, 201, code);
  }
  // 프로젝트에 잇지 않은 설계는 묻지 않는다
  const loose = fakeOf();
  loose.db.designs[0].project_id = null;
  Object.assign(projectOf(loose), { status: 'cancelled' });
  assert.equal((await call(loose, 'POST', `/documents/${DOC}/order`, OWNER, {})).status, 201);
});

// ── 6) 수주 번호 — 겹치면 순번 · 한국 날짜 · 실패하면 설치 일정도 남지 않는다 (2026-12-09 코드 점검) ──────────

test('수주 번호 — SO-<한국 날짜>-<설계 id 앞 4자>, 겹치면 뒤에 순번 (push 알림이 아는 모양 그대로)', () => {
  assert.equal(buildOrderNo(D1, NOW), 'SO-20261209-A000');
  // 한국 12-09 새벽 1시 = UTC 12-08 16시 — 한국 날짜로 적는다 (전에는 UTC 날짜라 하루 앞 번호가 붙었다)
  assert.equal(buildOrderNo(D1, Date.parse('2026-12-08T16:00:00Z')), 'SO-20261209-A000');
  assert.equal(buildOrderNo(D1, Date.parse('2026-12-08T14:59:59Z')), 'SO-20261208-A000');
  assert.equal(buildOrderNo(D1, NOW, 2), 'SO-20261209-A000-2');
  assert.equal(buildOrderNo(D1, NOW, ORDER_NO_TRIES), 'SO-20261209-A000-5');
  for (let n = 1; n <= ORDER_NO_TRIES; n += 1) assert.equal(safeOrderNo(buildOrderNo(D1, NOW, n)), buildOrderNo(D1, NOW, n));
});

test('수주 번호 — 같은 설계로 같은 날 다시 계약(취소 → 새 확인서)해도 겹치지 않는다: 순번을 붙여 다시 넣는다', async () => {
  // 오늘 같은 설계로 만든 수주가 취소돼 있다 (다른 확인서) — 번호 SO-20261209-A000 은 이미 쓰였다
  const fake = fakeOf({ order: { document_id: rid(22), status: 'cancelled', order_no: 'SO-20261209-A000' } });
  const { order, reused } = await withFetch(fake, () => createOrderFromDocument(ENV, { documentId: DOC, user: { id: OWNER }, nowMs: NOW }));
  assert.equal(reused, false);
  assert.equal(order.order_no, 'SO-20261209-A000-2');
  assert.equal(fake.db.orders.length, 2);
  assert.deepEqual(fake.db.order_payments.map((p) => [p.stage, p.order_id === order.id]), [['deposit', true], ['balance', true]]);
  // 앞 4자가 같은 남의 수주가 -2 까지 쓰고 있어도 다음 순번
  const taken = fakeOf({ order: { document_id: rid(22), status: 'cancelled', order_no: 'SO-20261209-A000' } });
  taken.db.orders.push({ ...taken.db.orders[0], id: rid(32), document_id: rid(23), company_id: M, order_no: 'SO-20261209-A000-2' });
  const next = await withFetch(taken, () => createOrderFromDocument(ENV, { documentId: DOC, user: { id: OWNER }, nowMs: NOW }));
  assert.equal(next.order.order_no, 'SO-20261209-A000-3');
});

test('수주 번호 — 끝내 겹치면 409 order_no_taken (한국어 글 · DB 원문 없음), 이번에 넣은 설치 일정도 남기지 않는다', async () => {
  const dup = () =>
    new Response(
      JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint "orders_order_no_key"', details: 'Key (order_no)=(SO-1) already exists.' }),
      { status: 409, headers: { 'Content-Type': 'application/json' } }
    );
  const fake = createFake({ tables: tables({ install: null }), nowMs: NOW, before: (method, table) => (method === 'POST' && table === 'orders' ? dup() : null) });
  const r = await call(fake, 'POST', `/documents/${DOC}/order`, OWNER, { install_at: '2026-12-24T10:00:00+09:00' });
  assert.deepEqual([r.status, r.json.code], [409, 'order_no_taken'], JSON.stringify(r.json));
  assert.equal(r.json.message, '수주 번호가 겹쳐 계약을 만들지 못했습니다 — 잠시 뒤 다시 해 주세요');
  assert.doesNotMatch(JSON.stringify(r.json), /duplicate key|orders_order_no_key|Supabase/);
  const posts = fake.calls.filter((c) => c.method === 'POST' && c.table === 'orders');
  assert.equal(posts.length, ORDER_NO_TRIES);
  assert.deepEqual(posts.map((c) => c.body.order_no.replace(/^SO-\d{8}-A000/, '')), ['', '-2', '-3', '-4', '-5']);
  // 설치 일정을 먼저 넣었지만 수주를 못 만들었다 — 지운다. 수주 · 수금 일정도 없다
  assert.equal(fake.calls.filter((c) => c.method === 'POST' && c.table === 'design_schedules').length, 1);
  assert.deepEqual([fake.db.design_schedules.length, fake.db.orders.length, fake.db.order_payments.length], [0, 0, 0]);
});

test('수주 만들기가 DB 오류로 실패해도 이번에 넣은 설치 일정은 남지 않는다 · 이미 있던 설치 일정은 그대로', async () => {
  const down = (method, table) => (method === 'POST' && table === 'orders' ? new Response('{"code":"XX000","message":"boom"}', { status: 500 }) : null);
  const fake = createFake({ tables: tables({ install: null }), nowMs: NOW, before: down });
  const r = await call(fake, 'POST', `/documents/${DOC}/order`, OWNER, { install_at: '2026-12-24T10:00:00+09:00' });
  assert.ok(r.status >= 500, JSON.stringify(r.json));
  assert.deepEqual([fake.db.design_schedules.length, fake.db.orders.length], [0, 0]);
  // 설치 일정이 이미 있던 설계 — 이번 요청이 넣은 것이 아니라 지우지 않는다
  const kept = createFake({ tables: tables(), nowMs: NOW, before: down });
  await call(kept, 'POST', `/documents/${DOC}/order`, OWNER, {});
  assert.deepEqual(kept.db.design_schedules.map((s) => s.id), [S1]);
});

test('계약 만들기 — 같은 문서로 동시에 두 번이면 먼저 들어간 수주를 돌려준다 (409 원문 대신), 나중 요청이 넣은 설치 일정은 지운다', async () => {
  let fake = null;
  let raced = false;
  // 내 요청이 수주를 넣기 바로 앞에 다른 요청의 수주 · 설치 일정이 먼저 들어간다
  const before = (method, table) => {
    if (method !== 'POST' || table !== 'orders' || raced) return null;
    raced = true;
    fake.db.design_schedules.push({ id: rid(43), design_id: D1, type: 'installation', status: 'scheduled', scheduled_at: '2026-12-24T01:00:00.000Z' });
    fake.db.orders.push({ id: O1, order_no: 'SO-20261209-ZZZZ', design_id: D1, document_id: DOC, project_id: P1, company_id: A, contract_amount: 1100001, received_amount: 0, status: 'confirmed', created_at: '2026-12-09T03:00:00Z' });
    return null;
  };
  fake = createFake({ tables: tables({ install: null }), nowMs: NOW, before });
  const r = await call(fake, 'POST', `/documents/${DOC}/order`, OWNER, { install_at: '2026-12-24T10:00:00+09:00' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.data.id, r.json.data.reused], [O1, true]);
  assert.equal(fake.db.orders.length, 1);
  assert.deepEqual(fake.db.design_schedules.map((s) => s.id), [rid(43)], '먼저 들어간 요청의 설치 일정만 남는다');
  assert.equal(fake.db.order_payments.length, 0, '수금 일정은 먼저 들어간 요청이 넣는다');
});

// ── 7) 계약금은 프로젝트 기준 (2026-12-09 대표님 「프로젝트를 기준으로 계약금을 받음. 품목별로 계약금을 따지지 않음」) ──────────

const D2 = rid(12);
const O2 = rid(32);
/** 같은 프로젝트의 다른 품목 수주 — 계약금 줄 하나 (paidOn 이 없으면 입금 전) */
function addItem(fake, { status = 'confirmed', paidOn = '2026-12-03', project = P1, company = A } = {}) {
  fake.db.designs.push({ id: D2, company_id: company, project_id: project, user_id: OWNER, title: '붙박이장' });
  fake.db.orders.push({
    id: O2, order_no: 'SO-20261209-BBBB', design_id: D2, document_id: rid(22), project_id: project, company_id: company, customer_name: '고객',
    contract_amount: 2000000, received_amount: 0, status, delivered_at: null, completed_at: null, note: null, ordered_at: '2026-12-03T00:00:00Z', created_at: '2026-12-03T00:00:00Z',
  });
  fake.db.order_payments.push({ id: rid(53), order_id: O2, stage: 'deposit', amount: 1000000, due_on: '2026-12-03', paid_on: paidOn });
}
const depositLine = (paidOn = null) => ({ id: PAY_D, order_id: O1, stage: 'deposit', amount: 500000, due_on: '2026-12-03', paid_on: paidOn });
const produce = (fake) => call(fake, 'PATCH', `/orders/${O1}`, OWNER, { status: 'in_production' });

test('계약금 — 같은 프로젝트의 다른 품목 수주가 계약금을 받았으면 이 품목 수주도 「생산 시작」이 된다 (품목마다 따지지 않는다)', async () => {
  const fake = fakeOf({ order: { status: 'confirmed' }, payments: [depositLine()] });
  // 이 수주만 있을 때 — 계약금 전이라 409
  const no = await produce(fake);
  assert.deepEqual([no.status, no.json.code], [409, 'deposit_required'], JSON.stringify(no.json));
  // 같은 프로젝트의 붙박이장 수주가 계약금을 받았다
  addItem(fake);
  const flags = (await call(fake, 'GET', `/orders/${O1}/events`, OWNER)).json.data.moves.map((m) => m.needs_deposit === true);
  assert.ok(flags.every((x) => x === false), '화면에 주는 값도 같은 판정');
  const ok = await produce(fake);
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(orderOf(fake).status, 'in_production');
});

test('계약금 — 그 품목 수주가 입금 전 · 취소됐거나 다른 프로젝트 · 다른 업체 것이면 세지 않는다 (잔금 줄만 받은 것도)', async () => {
  const blocked = async (fake, what) => {
    const needs = (await call(fake, 'GET', `/orders/${O1}/events`, OWNER)).json.data.moves.filter((m) => m.needs_deposit === true).map((m) => m.to);
    assert.deepEqual(needs, ['in_production', 'delivered', 'completed'], what);
    const r = await produce(fake);
    assert.deepEqual([r.status, r.json.code], [409, 'deposit_required'], what);
    assert.equal(orderOf(fake).status, 'confirmed', what);
  };
  let fake = fakeOf({ order: { status: 'confirmed' }, payments: [depositLine()] });
  addItem(fake, { paidOn: null });
  await blocked(fake, '입금 전');
  fake = fakeOf({ order: { status: 'confirmed' }, payments: [depositLine()] });
  addItem(fake, { status: 'cancelled' });
  await blocked(fake, '취소된 수주');
  fake = fakeOf({ order: { status: 'confirmed' }, payments: [depositLine()] });
  fake.db.projects.push({ id: rid(2), company_id: A, title: '다른 집', status: 'active', assignee_id: null, trashed_at: null, created_at: '2026-12-01T00:00:00Z' });
  addItem(fake, { project: rid(2) });
  await blocked(fake, '다른 프로젝트');
  fake = fakeOf({ order: { status: 'confirmed' }, payments: [depositLine()] });
  addItem(fake, { company: M });
  await blocked(fake, '다른 업체');
  fake = fakeOf({ order: { status: 'confirmed' }, payments: [depositLine()] });
  addItem(fake);
  fake.db.order_payments.find((p) => p.order_id === O2).stage = 'balance';
  await blocked(fake, '잔금 줄');
});

test('계약금 — 프로젝트에 묶이지 않은 수주는 그 수주의 계약금만 본다 (예전 그대로)', async () => {
  const fake = fakeOf({ order: { status: 'confirmed', project_id: null }, payments: [depositLine()] });
  // 프로젝트 없는 다른 수주가 계약금을 받았어도 남의 것이다
  addItem(fake, { project: null });
  const no = await produce(fake);
  assert.deepEqual([no.status, no.json.code], [409, 'deposit_required']);
  assert.equal(await withFetch(fake, () => orderDepositPaid(ENV, orderOf(fake))), false);
  fake.db.order_payments.find((p) => p.id === PAY_D).paid_on = '2026-12-09';
  assert.equal(await withFetch(fake, () => orderDepositPaid(ENV, orderOf(fake))), true);
  assert.equal((await produce(fake)).status, 200);
});

test('계약금 — 영업 사원 「제작 시작」과 수주 「생산 시작」이 같은 판정을 쓴다 (depositPaidAcross): 프로젝트의 수주 가운데 하나라도', async () => {
  const fake = fakeOf({ order: { status: 'confirmed' }, payments: [depositLine()] });
  addItem(fake);
  assert.deepEqual(await withFetch(fake, () => depositPaidAcross(ENV, { companyId: A, projectIds: [P1] })), { paid: true, orders: 2 });
  assert.deepEqual(await withFetch(fake, () => depositPaidAcross(ENV, { companyId: A, designIds: [D1] })), { paid: false, orders: 1 });
  assert.deepEqual(await withFetch(fake, () => depositPaidAcross(ENV, { companyId: M, projectIds: [P1] })), { paid: false, orders: 0 });
  assert.deepEqual(await withFetch(fake, () => depositPaidAcross(ENV, {})), { paid: false, orders: 0 });
  assert.equal(await withFetch(fake, () => orderDepositPaid(ENV, orderOf(fake))), true);
});

// ── 8) 사람이 되돌린 수주는 자동 옮김이 다시 돌려놓지 않는다 (2026-12-09 코드 점검) ──────────

const MIN = 60 * 1000;
const DAY = 24 * 3600 * 1000;
const back = (fake, reason = '생산이 덜 끝남') => call(fake, 'PATCH', `/orders/${O1}`, OWNER, { status: 'in_production', reason });

test('설치 날 — 사람이 「설치 중 → 생산 중」으로 되돌린 수주는 다음 10분 뒤에도 · 다음 날에도 다시 옮기지 않는다', async () => {
  const fake = fakeOf({ order: { status: 'in_production' }, install: '2026-12-09T05:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  assert.deepEqual(await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW })), { moved: 1, skipped: 0 });
  // 5분 뒤 대표가 되돌린다 (사유를 적는 뒤로 가기 — 기록 kind status · 바로 바뀜)
  fake.setNow(NOW + 5 * MIN);
  const r = await back(fake);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([orderOf(fake).status, orderOf(fake).delivered_at], ['in_production', null]);
  assert.deepEqual(fake.db.order_events.map((e) => [e.kind, e.from_status, e.to_status, e.state, e.requested_by || null]), [
    ['status', 'in_production', 'delivered', 'done', null],
    ['status', 'delivered', 'in_production', 'done', OWNER],
  ]);
  // 전에는 10분 안에 도로 「설치 중」이 됐다
  for (const later of [10 * MIN, 20 * MIN, DAY, 3 * DAY]) {
    fake.setNow(NOW + later);
    assert.deepEqual(await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW + later })), { moved: 0, skipped: 1 }, String(later));
  }
  assert.equal(orderOf(fake).status, 'in_production');
  assert.equal(fake.db.order_events.length, 2);
});

test('설치 날 — 되돌린 뒤 설치 일정을 뒤의 날로 옮기면 그 날에 다시 옮긴다 (그 전에는 그대로)', async () => {
  const fake = fakeOf({ order: { status: 'in_production' }, install: '2026-12-09T05:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW }));
  fake.setNow(NOW + 5 * MIN);
  await back(fake);
  // 설치 일정을 12-11 로 옮긴다
  const moved = await call(fake, 'PATCH', `/schedules/${S1}`, OWNER, { scheduled_at: '2026-12-11T10:00:00+09:00' });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.deepEqual(await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW + DAY })), { moved: 0, skipped: 0 }, '12-10 — 아직 앞날');
  assert.equal(orderOf(fake).status, 'in_production');
  fake.setNow(NOW + 2 * DAY);
  assert.deepEqual(await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW + 2 * DAY })), { moved: 1, skipped: 0 }, '12-11 — 설치 날');
  assert.equal(orderOf(fake).status, 'delivered');
});

test('설치 날 — 되돌린 뒤 설치 일정을 새로 잡으면 다시 대상이다 (같은 날로 잡아도)', async () => {
  const fake = fakeOf({ order: { status: 'in_production' }, install: '2026-12-09T05:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW }));
  fake.setNow(NOW + 5 * MIN);
  await back(fake);
  // 옛 일정을 취소하고 같은 날 오후로 새로 잡는다 (만든 때가 되돌린 뒤)
  fake.setNow(NOW + 30 * MIN);
  assert.equal((await call(fake, 'PATCH', `/schedules/${S1}`, OWNER, { status: 'cancelled' })).status, 200);
  const made = await call(fake, 'POST', `/designs/${D1}/schedules`, OWNER, { items: [{ type: 'installation', scheduled_at: '2026-12-09T16:00:00+09:00' }] });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.deepEqual(await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW + 40 * MIN })), { moved: 1, skipped: 0 });
  assert.equal(orderOf(fake).status, 'delivered');
});

test('설치 날 — 일정의 메모만 고친 것 · 고객이 답한 것은 「새로 잡거나 옮긴 것」이 아니다 (되돌린 수주는 그대로)', async () => {
  const fake = fakeOf({ order: { status: 'in_production' }, install: '2026-12-09T05:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  // 일정은 되돌리기 한참 전에 만들었다
  Object.assign(fake.db.design_schedules[0], { created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' });
  await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW }));
  fake.setNow(NOW + 5 * MIN);
  await back(fake);
  fake.setNow(NOW + 8 * MIN);
  assert.equal((await call(fake, 'PATCH', `/schedules/${S1}`, OWNER, { notes: '오후에 전화 주세요' })).status, 200);
  // DB 는 고친 때를 찍는다 (trg_dsched_touch) — 고친 때로는 가리지 않는다
  Object.assign(fake.db.design_schedules[0], { updated_at: new Date(NOW + 8 * MIN).toISOString() });
  assert.deepEqual(await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW + 10 * MIN })), { moved: 0, skipped: 1 });
  assert.equal(orderOf(fake).status, 'in_production');
});

test('설치 날 — 가장 최근 기록이 되돌리기가 아니면 예전 그대로 옮긴다 (옛 되돌리기 · 반려된 요청은 세지 않는다)', async () => {
  const fake = fakeOf({ order: { status: 'in_production' }, install: '2026-12-09T05:00:00.000Z', payments: [paid('deposit', 500000, PAY_D)] });
  const ev = (n, from, to, at, extra = {}) => ({ id: rid(n), company_id: A, order_id: O1, kind: 'status', from_status: from, to_status: to, reason: '사유', state: 'done', requested_by: OWNER, created_at: at, ...extra });
  fake.db.order_events.push(
    // 한때 되돌렸지만 그 뒤 접수까지 갔다가 다시 생산을 시작했다 — 가장 최근은 접수 → 생산 중
    ev(83, 'delivered', 'in_production', '2026-12-05T00:00:00Z'),
    ev(84, 'in_production', 'confirmed', '2026-12-06T00:00:00Z'),
    ev(85, 'confirmed', 'in_production', '2026-12-07T00:00:00Z', { reason: null }),
    // 반려된 요청은 상태를 바꾸지 않았다
    ev(86, 'completed', 'delivered', '2026-12-08T00:00:00Z', { kind: 'revert', state: 'rejected', requested_by: STAFF, decided_by: OWNER, decided_at: '2026-12-08T01:00:00Z' })
  );
  assert.deepEqual(await withFetch(fake, () => runInstallDayMove(ENV, { nowMs: NOW })), { moved: 1, skipped: 0 });
});

test('완료 — 승인받아 완료를 되돌린 수주는 다음 수금 저장이 도로 「완료」로 돌려놓지 않는다 · 사람이 완료로 바꾸면 된다', async () => {
  const fake = fakeOf({
    order: { status: 'completed', delivered_at: '2026-12-07T00:00:00Z', completed_at: '2026-12-08T00:00:00Z', received_amount: 1000000 },
    payments: [paid('deposit', 500000, PAY_D), paid('balance', 500000, PAY_B)],
    reports: [report()],
  });
  // 직원이 요청 → 대표가 승인 (완료 → 설치 중)
  const ask = await call(fake, 'PATCH', `/orders/${O1}`, STAFF, { status: 'delivered', reason: '하자 보수' });
  assert.ok(ask.status < 300, JSON.stringify(ask.json));
  assert.equal(orderOf(fake).status, 'completed', '요청만 — 수주는 그대로');
  fake.setNow(NOW + 5 * MIN);
  const yes = await call(fake, 'POST', `/order-events/${fake.db.order_events[0].id}/decide`, OWNER, { decision: 'approved' });
  assert.equal(yes.status, 200, JSON.stringify(yes.json));
  assert.deepEqual([orderOf(fake).status, orderOf(fake).completed_at], ['delivered', null]);
  assert.deepEqual(fake.db.order_events.map((e) => [e.kind, e.from_status, e.to_status, e.state]), [['revert', 'completed', 'delivered', 'approved']]);
  // 수금 줄의 받은 날을 고쳐 저장 — 전에는 설치 완료 보고 + 잔금이 모두 있어 바로 「완료」로 돌아갔다
  fake.setNow(NOW + 10 * MIN);
  const pay = await call(fake, 'PATCH', `/orders/${O1}/payments/${PAY_B}`, OWNER, { paid_on: '2026-12-09' });
  assert.equal(pay.status, 200, JSON.stringify(pay.json));
  assert.equal('order_status' in pay.json.data, false);
  assert.equal(orderOf(fake).status, 'delivered');
  assert.equal(await withFetch(fake, () => completeIfDone(ENV, null, { orderId: O1, user: { id: OWNER } })), null);
  // 사람이 「완료」로 바꾼다
  const done = await call(fake, 'PATCH', `/orders/${O1}`, OWNER, { status: 'completed' });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(orderOf(fake).status, 'completed');
});

test('완료 — 대표가 바로 되돌린 것(승인 없이 done)도 같다 · 반려된 되돌리기 요청은 되돌린 것이 아니다', async () => {
  const fake = fakeOf({
    order: { status: 'completed', delivered_at: '2026-12-07T00:00:00Z', completed_at: '2026-12-08T00:00:00Z' },
    payments: [paid('deposit', 500000, PAY_D), paid('balance', 500000, PAY_B)],
    reports: [report()],
  });
  const r = await call(fake, 'PATCH', `/orders/${O1}`, OWNER, { status: 'delivered', reason: '하자 보수' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(fake.db.order_events.map((e) => [e.kind, e.state]), [['revert', 'done']]);
  assert.equal(await withFetch(fake, () => completeIfDone(ENV, null, { orderId: O1, user: { id: OWNER } })), null);
  assert.equal(orderOf(fake).status, 'delivered');

  // 설치 중인 수주 — 누가 낸 「완료 되돌리기」 요청이 반려된 줄만 뒤에 있다 (상태는 바뀐 적 없다) → 예전 그대로 완료로
  const plain = fakeOf({
    order: { status: 'delivered', delivered_at: '2026-12-08T00:00:00Z' },
    payments: [paid('deposit', 500000, PAY_D), paid('balance', 500000, PAY_B)],
    reports: [report()],
  });
  plain.db.order_events.push(
    { id: rid(87), company_id: A, order_id: O1, kind: 'status', from_status: 'in_production', to_status: 'delivered', state: 'done', requested_by: null, created_at: '2026-12-08T00:00:00Z' },
    { id: rid(88), company_id: A, order_id: O1, kind: 'revert', from_status: 'completed', to_status: 'delivered', reason: 'x', state: 'rejected', requested_by: STAFF, decided_by: OWNER, decided_at: '2026-12-08T02:00:00Z', created_at: '2026-12-08T01:00:00Z' }
  );
  assert.equal(await withFetch(plain, () => completeIfDone(ENV, null, { orderId: O1, user: { id: OWNER } })), 'completed');
});

test('완료 — 「설치 중 → 생산 중」으로 되돌린 수주도 보고 · 수금 저장이 앞으로 옮기지 않는다 (남은 돈의 잔금 일정은 그대로 넣는다)', async () => {
  const reverted = (n) => ({ id: rid(n), company_id: A, order_id: O1, kind: 'status', from_status: 'delivered', to_status: 'in_production', reason: '되돌림', state: 'done', requested_by: OWNER, created_at: '2026-12-09T02:00:00Z' });
  // 돈이 남았다 — 전에는 「설치 중」으로 도로 옮겼다
  const owing = fakeOf({ order: { status: 'in_production' }, payments: [paid('deposit', 500000, PAY_D)], reports: [report()] });
  owing.db.order_events.push(reverted(89));
  assert.equal(await withFetch(owing, () => completeIfDone(ENV, null, { orderId: O1, user: { id: OWNER } })), null);
  assert.equal(orderOf(owing).status, 'in_production');
  assert.deepEqual(owing.db.order_payments.filter((p) => p.stage === 'balance').map((p) => p.amount), [500000]);
  // 돈을 다 받았다 — 전에는 바로 「완료」가 됐다
  const paidUp = fakeOf({ order: { status: 'in_production' }, payments: [paid('deposit', 500000, PAY_D), paid('balance', 500000, PAY_B)], reports: [report()] });
  paidUp.db.order_events.push(reverted(90));
  assert.equal(await withFetch(paidUp, () => completeIfDone(ENV, null, { orderId: O1, user: { id: OWNER } })), null);
  assert.equal(orderOf(paidUp).status, 'in_production');
});

test('완료 — 생산 중에서 바로 완료로 가면 설치로 넘긴 날(delivered_at)도 완료한 때로 채운다 · 이미 있으면 그대로', async () => {
  const fake = fakeOf({ order: { status: 'in_production' }, payments: [paid('deposit', 500000, PAY_D), paid('balance', 500000, PAY_B)], reports: [report()] });
  assert.equal(await withFetch(fake, () => completeIfDone(ENV, null, { orderId: O1, user: { id: OWNER } })), 'completed');
  const o = orderOf(fake);
  assert.ok(o.completed_at);
  assert.equal(o.delivered_at, o.completed_at, '같은 시각');
  // 설치 중을 거친 수주 — 넘긴 날은 그대로
  const kept = fakeOf({
    order: { status: 'delivered', delivered_at: '2026-12-08T00:00:00Z' },
    payments: [paid('deposit', 500000, PAY_D), paid('balance', 500000, PAY_B)],
    reports: [report()],
  });
  assert.equal(await withFetch(kept, () => completeIfDone(ENV, null, { orderId: O1, user: { id: OWNER } })), 'completed');
  assert.equal(orderOf(kept).delivered_at, '2026-12-08T00:00:00Z');
});

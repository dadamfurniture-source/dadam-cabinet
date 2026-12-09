/**
 * 프로젝트 한 길 — 지금 단계 · 다음 할 일 판정 (src/pipeline.js).
 *
 * 고정하는 것 (2026-11-21 대표님 승인 계획의 판정표 줄마다 한 칸)
 *   1) stepOf — 끝남 · 수주 상태 · 받은 제작 의뢰 · 견적 · 설계(초안 · 연출컷 포함) · 상담
 *   2) nextStep — 상태마다 다음 할 일 · 가는 곳 · 기다림 · 누가 할 수 있나
 *   3) 막지 않는다 — 직책이 안 맞으면 allowed false 일 뿐, 다음 할 일은 그대로 알려 준다
 *   4) 실측 (2026-11-21 뒤 공정 2차) — 설계가 없는 프로젝트는 실측 일정 잡기 → 완료 처리 뒤에야 설계 시작.
 *      이미 설계가 있는 프로젝트 · DB 0079 전은 지금처럼
 * 순수 함수라 DB 흉내가 없다. 시험 데이터는 모두 가짜다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { NEXT_LABEL, STEPS, STEP_LABEL, nextStep, stepOf } from '../src/pipeline.js';

const P = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const D = 'd-draft-1';
const O = 'bbbbbbbb-bbbb-4bbb-8bbb-000000000001';
const Q = 'cccccccc-cccc-4ccc-8ccc-000000000001';
const ME = 'eeeeeeee-eeee-4eee-8eee-000000000001';
const NOW = Date.parse('2026-11-21T03:00:00Z');

const base = (extra = {}) => ({
  id: P,
  status: 'active',
  created_at: '2026-11-19T00:00:00Z',
  stage: 'consult',
  factory: true,
  born: false,
  draft: null,
  designs: 0,
  quote: null,
  order: null,
  dead_order: false,
  deposit: null,
  request: null,
  pending: null,
  as_open: 0,
  ...extra,
});
const draft = (extra = {}) => ({ id: D, created_by: ME, updated_at: '2026-11-20T01:00:00Z', ...extra });
const quote = (extra = {}) => ({
  id: Q,
  created_at: '2026-11-17T00:00:00Z',
  expires_at: '2026-12-01T00:00:00Z',
  first_viewed_at: null,
  view_count: 0,
  decision: null,
  decided_at: null,
  ...extra,
});
const order = (status, extra = {}) => ({
  id: O,
  status,
  ordered_at: '2026-11-18T00:00:00Z',
  delivered_at: null,
  completed_at: null,
  ...extra,
});
const owner = { role: 'owner', user_id: 'u-owner' };
const manager = { role: 'manager', user_id: 'u-manager' };
const staff = { role: 'staff', user_id: 'u-staff' };
const next = (f, v = owner) => nextStep(f, v, NOW);
/** [key, go, wait, allowed] 로 줄여 본다 */
const brief = (f, v) => {
  const n = next(f, v);
  return n ? [n.key, n.go, n.wait, n.allowed] : null;
};

test('이름 — 단계 여덟(실측은 상담 다음 · 설계 앞) · 다음 할 일 글이 모두 있다', () => {
  assert.deepEqual(STEPS, ['consult', 'measure', 'design', 'quote', 'contract', 'make', 'install', 'done']);
  assert.deepEqual(
    STEPS.map((s) => STEP_LABEL[s]),
    ['상담', '실측', '설계', '견적', '계약', '생산', '설치', '끝']
  );
  assert.deepEqual(
    [NEXT_LABEL.measure_plan, NEXT_LABEL.measure_wait, NEXT_LABEL.measure_done],
    ['실측 일정 잡기', '실측 예정', '실측 완료 처리']
  );
  for (const [k, v] of Object.entries(NEXT_LABEL)) assert.ok(typeof v === 'string' && v, k);
});

test('stepOf — 상담 → 설계(초안 · 앱 설계 · 연출컷) → 견적 → 계약 → 생산 → 설치 → 끝', () => {
  assert.equal(stepOf(base()), 'consult');
  assert.equal(stepOf(base({ draft: draft() })), 'design'); // 플래너에 저장만 해도 설계
  assert.equal(stepOf(base({ designs: 1, stage: 'design' })), 'design');
  assert.equal(stepOf(base({ stage: 'render' })), 'design'); // 연출컷만 있어도 지금처럼 설계
  assert.equal(stepOf(base({ designs: 1, quote: quote(), stage: 'quote' })), 'quote');
  assert.equal(stepOf(base({ stage: 'quote' })), 'quote'); // 견적 자료를 못 읽었어도 서버 단계로
  assert.equal(stepOf(base({ order: order('confirmed'), stage: 'order' })), 'contract');
  assert.equal(stepOf(base({ order: order('in_production'), stage: 'order' })), 'make');
  assert.equal(stepOf(base({ order: order('delivered'), stage: 'order' })), 'install');
  // 완료된 수주 = 끝 (예전 메뉴는 설치에 계속 쌓였다)
  assert.equal(stepOf(base({ order: order('completed'), stage: 'installed' })), 'done');
  assert.equal(stepOf(base({ stage: 'installed' })), 'done');
});

test('stepOf — 끝난 · 취소 · 넘긴 프로젝트는 끝, 팩토리가 받은 제작 의뢰 프로젝트는 생산', () => {
  for (const status of ['closed', 'cancelled', 'handed_over'])
    assert.equal(stepOf(base({ status, order: order('in_production') })), 'done');
  assert.equal(stepOf(base({ born: true })), 'make'); // 설계 · 수주가 없어도 상담이 아니다
  assert.equal(stepOf(base({ born: true, draft: draft(), designs: 1 })), 'make');
  // 영업 사원(Manager 업체) — 제작이 시작된(accepted) 뒤에 생산. 계약금만 들어온 의뢰는 아직 계약 (2026-12-05 리허설 F35)
  const sales = { factory: false, order: order('confirmed'), stage: 'order' };
  assert.equal(stepOf(base(sales)), 'contract');
  assert.equal(stepOf(base({ ...sales, deposit: 'paid', request: { id: 'r', status: 'submitted' } })), 'contract');
  // 계약금 전에 낸 의뢰(팩토리가 미리 받아 본다 — 2026-12-02)는 아직 계약 단계, 제작이 시작됐으면 생산
  for (const status of ['submitted', 'chosen', 'held'])
    for (const deposit of ['unpaid', null])
      assert.equal(stepOf(base({ ...sales, deposit, request: { id: 'r', status } })), 'contract', `${status} ${deposit}`);
  assert.equal(stepOf(base({ ...sales, deposit: 'paid', request: { id: 'r', status: 'held' } })), 'contract');
  assert.equal(stepOf(base({ ...sales, request: { id: 'r', status: 'accepted' } })), 'make');
  // 팩토리는 의뢰 값이 있어도 수주 상태를 따른다
  assert.equal(stepOf(base({ order: order('confirmed'), request: { id: 'r', status: 'chosen' } })), 'contract');
  assert.equal(stepOf(null), 'consult');
});

test('설계 전 — 설계 시작(누구나, 플래너가 이 프로젝트로) → 초안 이어서(만든 사람 · 대표 · 실장) → 견적 내기(대표 · 실장)', () => {
  const start = next(base(), staff);
  assert.deepEqual(start, {
    key: 'design_start',
    label: '설계 시작',
    go: `planner?project=${P}`,
    wait: false,
    since: '2026-11-19T00:00:00Z',
    allowed: true,
  });
  // 초안만 있다 — 그 초안으로, 고치는 것은 만든 사람 · 대표 · 실장
  assert.deepEqual(brief(base({ draft: draft() }), manager), ['design', `planner?draft=${D}`, false, true]);
  assert.deepEqual(brief(base({ draft: draft() }), { role: 'staff', user_id: ME }), [
    'design',
    `planner?draft=${D}`,
    false,
    true,
  ]);
  assert.deepEqual(brief(base({ draft: draft() }), staff), ['design', `planner?draft=${D}`, false, false]);
  assert.equal(next(base({ draft: draft() })).since, '2026-11-20T01:00:00Z');
  // 앱으로 보낸 설계 — 견적(확인서)은 대표 · 실장이 플래너에서 낸다
  const sent = base({ draft: draft(), designs: 1, stage: 'design' });
  assert.deepEqual(brief(sent, owner), ['quote', `planner?draft=${D}`, false, true]);
  assert.deepEqual(brief(sent, staff), ['quote', `planner?draft=${D}`, false, false]);
  // 플래너 초안이 없는 설계(PC 상세설계) — 설계 화면으로
  assert.deepEqual(brief(base({ designs: 2, stage: 'design' })), ['quote', 'p-design', false, true]);
});

test('견적 — 답을 기다림(며칠째 · 본 횟수) · 기한 지남 · 승인 → 계약 만들기 · 반려 → 다시 견적', () => {
  const f = (q) => base({ draft: draft(), designs: 1, stage: 'quote', quote: quote(q) });
  assert.deepEqual(next(f({ view_count: 2, first_viewed_at: '2026-11-18T00:00:00Z' }), staff), {
    key: 'customer',
    label: '고객 답 기다림',
    go: 'p-quote',
    wait: true,
    since: '2026-11-17T00:00:00Z',
    allowed: false,
    views: 2,
  });
  assert.equal(next(f({})).views, 0);
  // 기한이 지났다 — 다시 낸다 (대표 · 실장)
  const expired = f({ expires_at: '2026-11-20T00:00:00Z' });
  assert.deepEqual(brief(expired, owner), ['requote_expired', `planner?draft=${D}`, false, true]);
  assert.deepEqual(brief(expired, staff), ['requote_expired', `planner?draft=${D}`, false, false]);
  // 승인 — 그 자리에서 계약(수주)을 만든다. 직원도 된다 (서버 orders.js createOrderFromDocument 가 구성원 누구나)
  const approved = f({ decision: 'approved', decided_at: '2026-11-21T01:00:00Z' });
  assert.deepEqual(next(approved, staff), {
    key: 'order',
    label: '계약 만들기',
    go: 'p-quote',
    wait: false,
    since: '2026-11-21T01:00:00Z',
    allowed: true,
    act: { kind: 'order', document_id: Q },
  });
  // 고객 금액이 있으면 확인 창이 적도록 싣는다 (2026-12-07 6차 리허설 D7) — 없거나 숫자가 아니면 싣지 않는다
  assert.deepEqual(next({ ...approved, quote: { ...approved.quote, total: 1381380 } }, staff).act, {
    kind: 'order',
    document_id: Q,
    total: 1381380,
  });
  assert.deepEqual(next({ ...approved, quote: { ...approved.quote, total: null } }, staff).act, { kind: 'order', document_id: Q });
  // 그 확인서의 수주가 취소됐다 — 문서 하나에 수주 하나라 다시 못 만든다
  assert.deepEqual(brief({ ...approved, dead_order: true }), ['order_dead', 'p-contract', true, false]);
  // 반려 — 설계를 고쳐 다시
  const rejected = f({ decision: 'rejected', decided_at: '2026-11-20T05:00:00Z' });
  assert.deepEqual(brief(rejected, manager), ['requote_rejected', `planner?draft=${D}`, false, true]);
  assert.deepEqual(brief(rejected, staff), ['requote_rejected', `planner?draft=${D}`, false, false]);
});

test('계약 — 계약금 입금 적기(대표 · 실장) → 팩토리는 생산 시작(누구나)', () => {
  const f = (extra) => base({ designs: 1, stage: 'order', order: order('confirmed'), ...extra });
  for (const deposit of [null, 'unpaid']) {
    assert.deepEqual(brief(f({ deposit }), owner), ['deposit', `order:${O}`, false, true]);
    assert.deepEqual(brief(f({ deposit }), staff), ['deposit', `order:${O}`, false, false]);
  }
  assert.equal(next(f({})).since, '2026-11-18T00:00:00Z');
  assert.deepEqual(brief(f({ deposit: 'paid' }), staff), ['produce', `order:${O}`, false, true]);
});

test('영업 사원(Manager 업체) — 계약금 뒤 제작 의뢰 → 본사 추천 기다림 → 팩토리 고르기 → 팩토리 답 기다림 → 생산 시작', () => {
  const f = (request, extra = {}) =>
    base({
      factory: false,
      designs: 1,
      stage: 'order',
      order: order('confirmed'),
      deposit: 'paid',
      request,
      ...extra,
    });
  const req = (status) => ({ id: 'r1', status, status_at: '2026-11-20T00:00:00Z' });
  assert.deepEqual(brief(f(null), owner), ['request', 'p-make', false, true]);
  assert.deepEqual(brief(f(null), staff), ['request', 'p-make', false, false]);
  for (const s of ['submitted', 'recommending', 'declined', 'expired'])
    assert.deepEqual(brief(f(req(s))), ['hq', 'p-make', true, false], s);
  assert.deepEqual(brief(f(req('recommended')), manager), ['choose', 'p-make', false, true]);
  assert.deepEqual(brief(f(req('recommended')), staff), ['choose', 'p-make', false, false]);
  assert.deepEqual(brief(f(req('chosen'))), ['factory', 'p-make', true, false]);
  assert.deepEqual(brief(f(req('accepted')), staff), ['produce', `order:${O}`, false, true]);
  // 제작 대기 — 팩토리가 미리 받았고 계약금이 들어왔다: 대표 · 실장이 「제작 시작(계약금 완료)」 (2026-12-02, DB 0088)
  assert.deepEqual(brief(f(req('held')), manager), ['start', 'p-make', false, true]);
  assert.deepEqual(brief(f(req('held')), staff), ['start', 'p-make', false, false]);
  // 할 일 줄에서 바로 묻는 「제작 시작」 — 의뢰 id (2026-12-05 리허설 F34)
  assert.deepEqual(nextStep(f(req('held')), manager, NOW).act, { kind: 'start', request_id: 'r1' });
  assert.equal(next(f(req('held'))).label, '제작 시작(계약금 완료)');
  // 제작 대기라도 계약금 전이면 계약금 입금 적기가 먼저다
  assert.deepEqual(brief(f(req('held'), { deposit: 'unpaid' })), ['deposit', `order:${O}`, false, true]);
  assert.equal(next(f(req('chosen'))).since, '2026-11-20T00:00:00Z');
  // 추천이 왔으면 계약금보다 고르기가 먼저다 (답 기한이 있다)
  assert.deepEqual(brief(f(req('recommended'), { deposit: 'unpaid' })), ['choose', 'p-make', false, true]);
  // 그 밖에는 계약금이 먼저
  assert.deepEqual(brief(f(req('submitted'), { deposit: null })), ['deposit', `order:${O}`, false, true]);
  // 팩토리 업체는 의뢰 값을 보지 않는다
  assert.deepEqual(brief(f(req('recommended'), { factory: true })), ['produce', `order:${O}`, false, true]);
});

test('생산 · 설치 · 끝 — 설치로 넘기기 → 설치 완료 처리 → (팩토리) 열린 A/S', () => {
  const f = (status, extra = {}) =>
    base({ designs: 1, stage: 'order', ...extra, order: order(status, extra.order) });
  assert.deepEqual(brief(f('in_production'), staff), ['deliver', `order:${O}`, false, true]);
  // 설치 기사가 싣고 간다 — 「배송」이 아니라 「설치로 넘기기」 (2026-12-02 대표님)
  assert.equal(next(f('in_production')).label, '설치로 넘기기');
  const delivered = f('delivered', { order: { delivered_at: '2026-11-20T09:00:00Z' } });
  assert.deepEqual(brief(delivered, staff), ['complete', `order:${O}`, false, true]);
  assert.equal(next(delivered).since, '2026-11-20T09:00:00Z');
  // 완료 — 할 일 없음. 처리 중 A/S 가 있으면(팩토리) 그 접수로
  assert.equal(next(f('completed', { stage: 'installed' })), null);
  assert.deepEqual(brief(f('completed', { stage: 'installed', as_open: 2 })), ['as', 'p-as', false, true]);
  assert.equal(next(f('completed', { stage: 'installed', as_open: 2, factory: false })), null);
});

test('잔금 — 설치를 끝낸 수주에 안 받은 잔금 줄이 있으면 「잔금 입금 적기」(대표 · 실장), 잔금 줄이 없거나 받았으면 묻지 않는다', () => {
  const done = (extra = {}) =>
    base({
      designs: 1,
      stage: 'installed',
      order: order('completed', { completed_at: '2026-11-16T08:00:00Z' }),
      ...extra,
    });
  const unpaid = done({ balance: 'unpaid' });
  assert.deepEqual(brief(unpaid, owner), ['balance', `order:${O}`, false, true]);
  assert.equal(next(unpaid).label, '잔금 입금 적기');
  assert.equal(next(unpaid).since, '2026-11-16T08:00:00Z');
  assert.deepEqual(brief(unpaid, staff), ['balance', `order:${O}`, false, false]);
  // 단계는 그대로 「끝」 — 왼쪽 메뉴 줄에는 세지 않는다
  assert.equal(stepOf(unpaid), 'done');
  assert.equal(next(done({ balance: 'paid' })), null);
  assert.equal(next(done({ balance: null })), null);
  assert.equal(next(done()), null);
  // 고객이 기다리는 A/S 가 먼저다 (팩토리)
  assert.deepEqual(brief(done({ balance: 'unpaid', as_open: 1 })), ['as', 'p-as', false, true]);
  // 영업 사원 업체는 A/S 를 받지 않으니 잔금부터
  assert.deepEqual(brief(done({ balance: 'unpaid', as_open: 1, factory: false }), owner), ['balance', `order:${O}`, false, true]);
  // 설치 중 — 완료는 저절로 된다 (2026-12-08 대표님 「설치 완료 보고 + 잔금 → 완료」): 완료 보고 → 잔금 → 예전 단추
  const delivered = (extra = {}) => base({ designs: 1, stage: 'order', order: order('delivered'), ...extra });
  assert.equal(next(delivered({ balance: 'unpaid', reported: false })).key, 'report');
  assert.equal(next(delivered({ balance: 'unpaid', reported: true })).key, 'balance');
  assert.equal(next(delivered({ balance: 'unpaid' })).key, 'balance');
  assert.equal(next(delivered({ balance: 'paid', reported: true })).key, 'complete');
  assert.equal(next(delivered()).key, 'complete');
  // 생산 중에는 잔금을 묻지 않는다
  assert.notEqual(next(base({ designs: 1, stage: 'order', order: order('in_production'), balance: 'unpaid' })).key, 'balance');
});

test('팩토리가 받은 제작 의뢰 프로젝트 — 받은 설계 열기(대표 · 실장) → 앱으로 보낸 뒤 생산 화면', () => {
  const born = base({ born: true, draft: draft({ id: 'pr-req-1', created_by: null }) });
  assert.deepEqual(brief(born, owner), ['factory_design', 'planner?draft=pr-req-1', false, true]);
  assert.deepEqual(brief(born, staff), ['factory_design', 'planner?draft=pr-req-1', false, false]);
  assert.deepEqual(brief({ ...born, designs: 1 }, staff), ['make', 'p-make', false, true]);
  // 초안을 못 읽었어도 프로젝트 번호로 플래너를 연다
  assert.deepEqual(brief(base({ born: true })), ['factory_design', `planner?project=${P}`, false, true]);
});

test('대표 승인이 걸려 있으면 그것부터 — 대표는 승인 · 반려, 그 밖은 기다림', () => {
  const f = base({
    designs: 1,
    stage: 'order',
    order: order('delivered'),
    pending: { order_id: O, kind: 'revert', created_at: '2026-11-21T00:00:00Z' },
  });
  assert.deepEqual(next(f, owner), {
    key: 'approve',
    label: '요청 승인 · 반려',
    go: `order:${O}`,
    wait: false,
    since: '2026-11-21T00:00:00Z',
    allowed: true,
  });
  for (const v of [manager, staff]) assert.deepEqual(brief(f, v), ['approval', `order:${O}`, true, false]);
});

test('끝난 · 취소 · 넘긴 프로젝트 — 다음 할 일 없음. 값이 없어도 던지지 않는다', () => {
  for (const status of ['closed', 'cancelled', 'handed_over'])
    assert.equal(next(base({ status, quote: quote({ decision: 'approved' }) })), null);
  assert.deepEqual(brief(null, null), ['design_start', 'p-design', false, true]);
  assert.deepEqual(brief({ id: P }, {}), ['design_start', `planner?project=${P}`, false, true]);
  // 직책을 모르는 사람(다담 공장 구성원이 역할 없이 올 때) — 대표 · 실장 일은 allowed false
  assert.deepEqual(brief(base({ designs: 1 }), { role: null }), ['quote', 'p-design', false, false]);
});

test('실측 — 설계가 없는 프로젝트는 실측 일정 잡기 → 완료 처리 뒤에야 설계 시작. 이미 설계가 있거나 DB 0079 전이면 지금처럼', () => {
  const owner = { role: 'owner', user_id: ME };
  const staff = { role: 'staff', user_id: 'staff-1' };
  // DB 0079 전 — 실측 단계가 없다 (visit_ready 가 아니다)
  assert.equal(stepOf(base()), 'consult');
  assert.equal(nextStep(base(), owner, NOW).key, 'design_start');
  assert.equal(stepOf(base({ visit: { id: 'v', status: 'scheduled' } })), 'consult');

  const ready = (extra = {}) => base({ visit_ready: true, visit: null, ...extra });
  const visit = (extra = {}) => ({
    id: 'v1',
    status: 'scheduled',
    scheduled_at: '2026-11-25T05:00:00Z',
    done_at: null,
    ...extra,
  });

  // 1) 실측 날이 아직 없다 — 「실측 일정 잡기」. 대표 · 실장 · 그 프로젝트의 담당자가 한다
  assert.equal(stepOf(ready()), 'consult');
  assert.deepEqual(nextStep(ready(), owner, NOW), {
    key: 'measure_plan',
    label: '실측 일정 잡기',
    go: 'visit',
    wait: false,
    since: '2026-11-19T00:00:00Z',
    allowed: true,
  });
  assert.equal(nextStep(ready(), { role: 'manager', user_id: 'm' }, NOW).allowed, true);
  assert.equal(nextStep(ready(), staff, NOW).allowed, false);
  assert.equal(nextStep(ready({ assignee_id: 'staff-1' }), staff, NOW).allowed, true);

  // 2) 실측 날이 잡혔다 — 그날(한국 날짜) 전에는 기다림, 그날부터 「실측 완료 처리」. NOW = 11-21 12:00 (한국)
  assert.equal(stepOf(ready({ visit: visit() })), 'measure');
  assert.deepEqual(nextStep(ready({ visit: visit() }), owner, NOW), {
    key: 'measure_wait',
    label: '실측 예정',
    go: 'visit',
    wait: true,
    since: null,
    allowed: false,
    at: '2026-11-25T05:00:00Z',
  });
  const today = visit({ scheduled_at: '2026-11-21T08:00:00Z' }); // 오늘 17:00 — 시각 전이어도 그날이면 뜬다
  assert.deepEqual(nextStep(ready({ visit: today }), owner, NOW), {
    key: 'measure_done',
    label: '실측 완료 처리',
    go: 'visit',
    act: { kind: 'visit_done' },
    wait: false,
    since: '2026-11-21T08:00:00Z',
    allowed: true,
    at: '2026-11-21T08:00:00Z',
  });
  // 날짜 경계는 한국 날짜 — 11-21 15:30Z 는 한국 11-22 00:30 (내일)
  assert.equal(
    nextStep(ready({ visit: visit({ scheduled_at: '2026-11-21T15:30:00Z' }) }), owner, NOW).key,
    'measure_wait'
  );
  // 지난 실측 — 담당자가 아닌 직원은 끝내지 못한다 (다음 할 일은 그대로 알려 준다)
  const past = ready({ visit: visit({ scheduled_at: '2026-11-18T05:00:00Z' }) });
  assert.deepEqual(
    [nextStep(past, staff, NOW).key, nextStep(past, staff, NOW).allowed],
    ['measure_done', false]
  );

  // 3) 끝냈다 — 이제 「설계 시작」 (누구나 — 지금과 같다)
  const done = ready({ visit: visit({ status: 'done', done_at: '2026-11-20T06:00:00Z' }) });
  assert.equal(stepOf(done), 'measure');
  const n = nextStep(done, staff, NOW);
  assert.deepEqual(
    [n.key, n.go, n.since, n.allowed, n.wait],
    ['design_start', 'planner?project=' + P, '2026-11-20T06:00:00Z', true, false]
  );

  // 이미 설계가 있는 프로젝트는 그대로 — 실측 단계로 되돌리지 않는다 (실측이 잡혀 있어도 설계가 먼저 맞는다)
  assert.equal(stepOf(ready({ draft: draft() })), 'design');
  assert.equal(nextStep(ready({ draft: draft() }), owner, NOW).key, 'design');
  assert.equal(stepOf(ready({ designs: 1, stage: 'design', visit: visit() })), 'design');
  assert.equal(nextStep(ready({ designs: 1, stage: 'design', visit: visit() }), owner, NOW).key, 'quote');
  assert.equal(stepOf(ready({ stage: 'render' })), 'design');
  // 받은 제작 의뢰로 생긴 프로젝트는 지금처럼 생산부터
  assert.equal(stepOf(ready({ born: true })), 'make');
  assert.equal(nextStep(ready({ born: true }), owner, NOW).key, 'factory_design');
  // 보류 — 단계는 멈춘 자리(실측) 그대로, 다음 할 일은 없다
  assert.equal(stepOf(ready({ status: 'on_hold', visit: today })), 'measure');
  assert.equal(nextStep(ready({ status: 'on_hold', visit: today }), owner, NOW), null);
});

test('영업 사원 — 계약 전에 낸 제작 의뢰: 추천이 오면 수주 없이도 「팩토리 고르기」, 남을 기다리면 내 일 곁에 의뢰 곁줄 (2026-12-03 2차)', () => {
  const req = (status, at = '2026-11-21T01:00:00Z') => ({ id: 'r1', status, status_at: at });
  const sales = (extra = {}) => base({ factory: false, designs: 1, stage: 'design', ...extra });
  // 추천 도착 — 설계만 있어도(수주 없음) 고르기가 먼저
  assert.deepEqual(brief(sales({ request: req('recommended') }), manager), ['choose', 'p-make', false, true]);
  assert.deepEqual(brief(sales({ request: req('recommended'), quote: quote() }), staff), ['choose', 'p-make', false, false]);
  assert.equal(next(sales({ request: req('recommended') })).request_note, undefined);
  // 팩토리 답 기다림 — 내 일(견적 내기)은 그대로, 곁줄에 기한 (고른 때 + 24시간)
  const chosen = next(sales({ request: req('chosen') }));
  assert.equal(chosen.key, 'quote');
  assert.deepEqual(chosen.request_note, {
    key: 'factory',
    label: '팩토리 답 기다림',
    since: '2026-11-21T01:00:00Z',
    until: '2026-11-22T01:00:00.000Z',
  });
  // 제작 대기 — 고객 답 기다림 곁에 「팩토리가 미리 받음 — 계약금 뒤 제작 시작」
  const held = next(sales({ request: req('held'), quote: quote() }));
  assert.equal(held.key, 'customer');
  assert.deepEqual([held.request_note.key, held.request_note.label], ['held', '팩토리가 미리 받음 — 계약금 뒤 제작 시작']);
  // 본사 차례
  for (const s of ['submitted', 'recommending', 'declined', 'expired'])
    assert.equal(next(sales({ request: req(s) })).request_note.key, 'hq', s);
  // 수주가 있고 계약금 전 — 「계약금 입금 적기」가 「팩토리 답 기다림」을 가리지 않는다: 곁줄로 같이
  const dep = next(sales({ request: req('chosen'), order: order('confirmed'), deposit: 'unpaid' }));
  assert.deepEqual([dep.key, dep.request_note.key], ['deposit', 'factory']);
  // 의뢰 그 자체가 다음 할 일이면 곁줄 없음 · 생산이 시작되면 곁줄 없음 · 팩토리 업체는 의뢰 값을 보지 않는다
  assert.equal(next(sales({ request: req('held'), order: order('confirmed'), deposit: 'paid' })).request_note, undefined);
  assert.equal(next(sales({ request: req('accepted'), order: order('in_production') })).request_note, undefined);
  assert.equal(next(base({ designs: 1, request: req('chosen') })).request_note, undefined);
  assert.equal(NEXT_LABEL.held, '팩토리가 미리 받음 — 계약금 뒤 제작 시작');
});

test('받은 팩토리가 이끄는 수주 (DB 0097) — 영업 사원은 단계를 글로, 설치 날이 없으면 「설치일 정하기」, 팩토리는 단계 단추', () => {
  const at = '2026-11-20T00:00:00Z';
  const req = (work_stage, extra = {}) => ({ id: 'r1', status: 'accepted', status_at: at, work_stage, stage_at: '2026-11-20T05:00:00Z', ...extra });
  const sales = (request, extra = {}) =>
    base({ factory: false, designs: 1, stage: 'order', order: order('confirmed'), deposit: 'paid', request, ...extra });
  // 0097 전(work_stage 없음)은 예전 그대로
  assert.deepEqual(brief(sales(req(undefined))), ['produce', `order:${O}`, false, true]);
  // 설치 날 없음 — 대표 · 실장이 수주 창에서 정한다
  assert.deepEqual(brief(sales(req(null)), manager), ['install_date', `order:${O}`, false, true]);
  assert.deepEqual(brief(sales(req(null)), staff), ['install_date', `order:${O}`, false, false]);
  assert.equal(next(sales(req(null))).label, '설치일 정하기');
  // 계약금이 비었으면 그것부터
  assert.deepEqual(brief(sales(req(null), { deposit: 'unpaid' })), ['deposit', `order:${O}`, false, true]);
  // 설치 날이 있으면 팩토리 단계를 글로 (누를 것 없음)
  const withInstall = (s, status = 'confirmed') => sales(req(s), { install: true, order: order(status) });
  assert.deepEqual(brief(withInstall(null)), ['factory_ready', `order:${O}`, true, false]);
  assert.deepEqual(brief(withInstall('in_production', 'in_production')), ['factory_making', `order:${O}`, true, false]);
  assert.deepEqual(brief(withInstall('shipped', 'delivered')), ['factory_shipped', `order:${O}`, true, false]);
  assert.equal(next(withInstall('shipped', 'delivered')).since, '2026-11-20T05:00:00Z');
  // 수주 맞추기가 안 됐어도 (수주는 접수 그대로) 단계 글을 따른다
  assert.deepEqual(brief(withInstall('in_production')), ['factory_making', `order:${O}`, true, false]);
  // 설치 완료 — 수주가 완료됐든 아니든 완료 보고 기다림, 단계는 설치
  assert.deepEqual(brief(withInstall('installed', 'completed')), ['factory_report', `order:${O}`, true, false]);
  assert.deepEqual(brief(withInstall('installed', 'delivered')), ['factory_report', `order:${O}`, true, false]);
  assert.equal(stepOf(withInstall('shipped', 'delivered')), 'install');
  assert.equal(stepOf(withInstall('in_production', 'in_production')), 'make');
  // 완료 보고 뒤 — 수주 완료면 끝, 완료가 안 됐으면 예전 수동 단추
  assert.equal(next(withInstall('done', 'completed')), null);
  assert.equal(stepOf(withInstall('done', 'completed')), 'done');
  assert.deepEqual(brief(withInstall('done', 'delivered')), ['complete', `order:${O}`, false, true]);
  // 잔금이 남았으면 잔금이 먼저
  assert.deepEqual(brief(withInstall('installed', 'completed'), manager).slice(0, 1), ['factory_report']);
  assert.equal(next({ ...withInstall('installed', 'completed'), balance: 'unpaid' }).key, 'balance');

  // 팩토리 프로젝트 (born) — 생산 시작 → 출고 → 설치 완료 (대표 · 실장) → 완료 보고 (대표 · 실장 · 담당자)
  const born = (work_stage, extra = {}) =>
    base({ born: true, designs: 1, draft: draft({ id: 'pr-req-1', created_by: null }), work_stage, stage_at: at, ...extra });
  assert.deepEqual(brief(born(null), owner), ['stage_make', 'p-make', false, true]);
  assert.deepEqual(brief(born(null), staff), ['stage_make', 'p-make', false, false]);
  assert.deepEqual(brief(born('in_production'), manager), ['stage_ship', 'p-make', false, true]);
  assert.deepEqual(brief(born('shipped'), manager), ['stage_install', 'p-make', false, true]);
  assert.deepEqual(brief(born('installed'), staff), ['stage_report', 'p-make', false, false]);
  assert.deepEqual(brief(born('installed', { assignee_id: staff.user_id }), staff), ['stage_report', 'p-make', false, true]);
  assert.equal(next(born(null)).since, at);
  assert.equal(next(born('done')), null);
  assert.deepEqual(['make', 'make', 'install', 'done'].map(String), [born(null), born('shipped'), born('installed'), born('done')].map(stepOf));
  // 받은 설계를 앱으로 보내기 전에는 예전처럼 받은 설계 열기
  assert.deepEqual(brief(born(null, { designs: 0 })), ['factory_design', 'planner?draft=pr-req-1', false, true]);
  // 0097 전
  assert.deepEqual(brief(born(undefined)), ['make', 'p-make', false, true]);
  for (const k of ['install_date', 'factory_ready', 'factory_making', 'factory_shipped', 'factory_report', 'stage_make', 'stage_ship', 'stage_install', 'stage_report'])
    assert.ok(NEXT_LABEL[k], k);
});

test('본선 빈칸 (2026-12-04 4차) — 생산 중: 작업 배정(작업자를 쓰는 팩토리) → 설치일 정하기 → 설치로 넘기기', () => {
  const making = (extra = {}) => base({ designs: 1, stage: 'order', order: order('in_production'), deposit: 'paid', ...extra });
  // 작업자를 쓰는 팩토리 · 끝나지 않은 작업이 없다 — 대표 · 실장. 가는 곳은 수주 창, act 는 작업 배정 칸 표시
  assert.deepEqual(brief(making({ people: true, work: false }), owner), ['assign_work', `order:${O}`, false, true]);
  assert.deepEqual(brief(making({ people: true, work: false }), manager), ['assign_work', `order:${O}`, false, true]);
  assert.deepEqual(brief(making({ people: true, work: false }), staff), ['assign_work', `order:${O}`, false, false]);
  assert.deepEqual(next(making({ people: true, work: false })).act, { kind: 'work' });
  assert.equal(next(making({ people: true, work: false })).label, '작업 배정');
  assert.equal(stepOf(making({ people: true, work: false })), 'make', '단계는 그대로 생산');
  // 작업이 있거나 · 모르거나(undefined) · Expert(people 아님)면 예전 그대로
  assert.equal(next(making({ people: true, work: true })).key, 'deliver');
  assert.equal(next(making({ people: true })).key, 'deliver');
  assert.equal(next(making({ people: false, work: false })).key, 'deliver');
  assert.equal(next(making({ work: false })).key, 'deliver');
  // 설치 일정이 없다(false) — 「설치로 넘기기」 앞에 「설치일 정하기」 (대표 · 실장). 모르면(null · undefined) 예전 그대로
  assert.deepEqual(brief(making({ install: false }), owner), ['install_date', `order:${O}`, false, true]);
  assert.deepEqual(brief(making({ install: false }), staff), ['install_date', `order:${O}`, false, false]);
  assert.equal(next(making({ install: true })).key, 'deliver');
  assert.equal(next(making({ install: null })).key, 'deliver');
  // 작업 배정이 설치일보다 먼저
  assert.equal(next(making({ people: true, work: false, install: false })).key, 'assign_work');
  assert.equal(next(making({ people: true, work: true, install: false })).key, 'install_date');
  // 설치 중(delivered) · 접수(confirmed)에는 묻지 않는다
  assert.equal(next(making({ people: true, work: false, install: false, order: order('delivered') })).key, 'complete');
  assert.equal(next(making({ people: true, work: false, install: false, order: order('confirmed') })).key, 'produce');
  // 대표 승인이 걸려 있으면 그것부터
  assert.equal(next(making({ people: true, work: false, pending: { order_id: O, kind: 'status' } })).key, 'approve');
  // 영업 사원(받은 팩토리가 이끄는 수주)은 예전 그대로 팩토리 단계 글
  const led = { id: 'r1', status: 'accepted', status_at: '2026-11-20T00:00:00Z', work_stage: 'in_production', stage_at: '2026-11-20T05:00:00Z' };
  assert.equal(next(making({ factory: false, request: led, install: true, people: true, work: false })).key, 'factory_making');
});

test('본선 빈칸 (2026-12-04 4차) — 완료: 설치 완료 보고가 없으면 「완료 보고」가 잔금보다 먼저, 보고가 있으면 잔금', () => {
  const done = (extra = {}) =>
    base({ designs: 1, stage: 'installed', order: order('completed', { completed_at: '2026-11-16T08:00:00Z' }), ...extra });
  // 보고 — 대표 · 실장 · 그 프로젝트 담당자 (order-reports.js canReport)
  assert.deepEqual(brief(done({ reported: false }), owner), ['report', `order:${O}`, false, true]);
  assert.deepEqual(brief(done({ reported: false }), manager), ['report', `order:${O}`, false, true]);
  assert.deepEqual(brief(done({ reported: false }), staff), ['report', `order:${O}`, false, false]);
  assert.deepEqual(brief(done({ reported: false, assignee_id: staff.user_id }), staff), ['report', `order:${O}`, false, true]);
  assert.equal(next(done({ reported: false })).label, '완료 보고');
  assert.equal(next(done({ reported: false })).since, '2026-11-16T08:00:00Z');
  assert.equal(stepOf(done({ reported: false })), 'done', '단계는 그대로 끝');
  // 잔금보다 먼저 — 보고가 있으면 잔금
  assert.equal(next(done({ reported: false, balance: 'unpaid' })).key, 'report');
  assert.equal(next(done({ reported: true, balance: 'unpaid' })).key, 'balance');
  assert.equal(next(done({ reported: true })), null);
  // 모르면(undefined) 예전 그대로
  assert.equal(next(done({ balance: 'unpaid' })).key, 'balance');
  assert.equal(next(done()), null);
  // 팩토리의 열린 A/S 가 먼저
  assert.equal(next(done({ reported: false, as_open: 1 })).key, 'as');
  // 영업 사원 — 받은 팩토리가 설치를 마쳤다: 팩토리가 보고한다 (기다림 글, 잔금보다 먼저)
  const req = (work_stage) => ({ id: 'r1', status: 'accepted', status_at: '2026-11-20T00:00:00Z', work_stage, stage_at: '2026-11-20T05:00:00Z' });
  const sales = (work_stage, extra = {}) => done({ factory: false, request: req(work_stage), install: true, ...extra });
  assert.deepEqual(brief(sales('installed', { reported: false, balance: 'unpaid' }), owner), ['factory_report', `order:${O}`, true, false]);
  // 완료 보고(done)까지 왔는데 보고 줄이 없다 — 영업 사원이 올린다
  assert.deepEqual(brief(sales('done', { reported: false }), owner), ['report', `order:${O}`, false, true]);
  // 0097 전(work_stage 없음) 영업 사원 수주도 보고가 먼저
  assert.equal(next(sales(undefined, { reported: false })).key, 'report');
});

test('이름 — 영업 사원이 보는 팩토리 단계 글은 「제작」, 팩토리 쪽 글은 「생산」 그대로 (2026-12-04 4차)', () => {
  assert.deepEqual([NEXT_LABEL.factory_ready, NEXT_LABEL.factory_making], ['팩토리 제작 준비', '팩토리 제작 중']);
  assert.deepEqual([NEXT_LABEL.produce, NEXT_LABEL.stage_make, NEXT_LABEL.make], ['생산 시작', '생산 시작', '생산 화면 열기']);
  assert.deepEqual([NEXT_LABEL.assign_work, NEXT_LABEL.report], ['작업 배정', '완료 보고']);
});

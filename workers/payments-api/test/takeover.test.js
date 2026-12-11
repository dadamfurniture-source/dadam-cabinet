/**
 * 구독 이어받기 (POST /subscription/takeover) — 2026-12-10 대표님 r1 「새 대표가 카드를 등록해 구독을 이어받는 길」.
 *
 * 고정하는 것:
 *   - 대표를 넘겨받은 새 대표가 자기 카드(customerKey = dadam-{나})를 등록하면 팩토리 구독의 결제자가 된다:
 *     user_id · provider_customer_id · billing_key 만 바뀐다. 등급 · 금액 · 기간 · 다음 결제일 · 재시도 횟수는 그대로, 결제 없음
 *   - 다음 정기 결제는 새 카드 · 새 고객 키로 나간다 (cron 이 결제자를 구독 행에서 고른다)
 *   - 옛 대표의 빌링키는 구독에서 떨어지고 응답에도 없다
 *   - 열기 전(TAKEOVER_OPEN 이 all 이 아님)에는 관리자만 — 아니면 403 takeover_closed, 토스를 부르지 않는다
 *   - 지금 대표만 (실장 · 직원 403 not_owner) · 이미 내 카드면 409 already_payer · 구독 없음 400 · 남의 customerKey 400 ·
 *     결제 중 · 결과를 모르는 결제가 있으면 409 BUSY — 모두 토스를 부르기 전에
 *   - 두 요청이 겹치면 먼저 바꾼 쪽이 이긴다. 늦은 쪽은 다시 읽어 이미 내가 결제자면 성공으로 답한다
 *   - GET /subscription 은 대표에게 takeover { open, needed } 를 싣는다 (누가 결제하는지는 싣지 않는다)
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createBackend,
  installFetch,
  quietConsole,
  ENV,
  DAY,
  iso,
} from './helpers/fake-backend.js';
import { clock, runDailyLifecycle, CHARGE_LOCK_MS } from '../src/lifecycle.js';
import worker, { takeoverOpen } from '../src/worker.js';

const OLD = '11111111-1111-4111-8111-111111111111'; // 넘겨준 옛 대표 (지금 실장)
const NEW = '55555555-5555-4555-8555-555555555555'; // 넘겨받은 새 대표
const STAFF = '66666666-6666-4666-8666-666666666666';
const S1 = '22222222-2222-4222-8222-222222222222';
const C1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
// 시계를 세워 둔다 — 실제 날짜에 기대지 않는다
const T0 = Date.UTC(2026, 11, 10, 3, 0, 0);
const PERIOD_START = iso(T0 - 10 * DAY);
const PERIOD_END = iso(T0 + 20 * DAY);

const realClock = clock.now;
let be;
let restoreFetch;
let quiet;

function seed({ status = 'active', admin = 'new', extra = {}, newRole = 'owner' } = {}) {
  be.state.users['new-token'] = { id: NEW, email: 'new@example.com', name: '새대표' };
  be.state.users['old-token'] = { id: OLD, email: 'old@example.com', name: '옛대표' };
  be.state.users['staff-token'] = { id: STAFF, email: 'staff@example.com' };
  if (admin === 'new') be.state.admins.add('new-token');
  be.db.profiles.push(
    { id: OLD, email: 'old@example.com', name: '옛대표' },
    { id: NEW, email: 'new@example.com', name: '새대표' }
  );
  be.db.companies.push({
    id: C1,
    kind: 'partner',
    name: '좋은가구',
    plan: 'expert',
    next_plan: null,
    status: 'active',
  });
  be.db.company_members.push(
    { id: 'm1', company_id: C1, user_id: OLD, role: 'manager', status: 'active' },
    { id: 'm2', company_id: C1, user_id: NEW, role: newRole, status: 'active' },
    { id: 'm3', company_id: C1, user_id: STAFF, role: 'staff', status: 'active' }
  );
  be.db.subscriptions.push({
    id: S1,
    company_id: C1,
    user_id: OLD,
    plan: 'expert',
    status,
    provider: 'toss',
    billing_key: 'bk_old_secret',
    provider_subscription_id: 'bk_old_secret',
    provider_customer_id: `dadam-${OLD}`,
    amount_krw: 199000,
    current_period_start: PERIOD_START,
    current_period_end: PERIOD_END,
    next_charge_at: PERIOD_END,
    cancel_at: null,
    cancel_reason: null,
    ended_at: null,
    failed_attempts: status === 'past_due' ? 1 : 0,
    first_failed_at: status === 'past_due' ? iso(T0 - DAY) : null,
    charge_lock_until: null,
    charge_order_id: null,
    created_at: PERIOD_START,
    ...extra,
  });
  be.db.company_credits.push({ company_id: C1, balance: 600, period_end: PERIOD_END });
}

const sub = () => be.db.subscriptions.find((s) => s.id === S1);
const issues = () => be.tossCalls('/v1/billing/authorizations/issue');

function request(path, token, { method = 'POST', body } = {}) {
  return worker.fetch(
    new Request(`https://payments.example${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Origin: 'https://dadamfurniture.com',
      },
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
    }),
    ENV,
    {}
  );
}

async function takeover(
  token = 'new-token',
  body = { auth_key: 'ak', customer_key: `dadam-${NEW}` },
  env
) {
  const res = await worker.fetch(
    new Request('https://payments.example/subscription/takeover', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Origin: 'https://dadamfurniture.com',
      },
      body: JSON.stringify(body),
    }),
    env || ENV,
    {}
  );
  const text = await res.text();
  return { res, text, body: JSON.parse(text) };
}

beforeEach(() => {
  be = createBackend({ nowMs: T0 });
  restoreFetch = installFetch(be);
  quiet = quietConsole();
  clock.now = () => T0;
});
afterEach(() => {
  restoreFetch();
  quiet.restore();
  clock.now = realClock;
});

test('이어받기: 결제자 · 고객 키 · 빌링키만 새 대표로, 등급 · 기간 · 다음 결제일은 그대로, 결제 없음', async () => {
  seed();
  be.state.issueResult = { billingKey: 'bk_new_owner' };
  const before = { ...sub() };
  const { res, text, body } = await takeover();
  assert.equal(res.status, 200, text);
  assert.equal(body.success, true);
  assert.equal(body.message, '구독을 이어받았습니다. 다음 결제일부터 내 카드로 결제됩니다.');
  assert.equal(body.data.taken_over, true);
  assert.equal(body.data.subscription.plan, 'expert');
  assert.equal(body.data.subscription.next_charge_at, PERIOD_END);

  const after = sub();
  assert.equal(after.user_id, NEW);
  assert.equal(after.provider_customer_id, `dadam-${NEW}`);
  assert.equal(after.billing_key, 'bk_new_owner');
  assert.equal(after.provider_subscription_id, 'bk_new_owner');
  for (const k of [
    'plan',
    'status',
    'amount_krw',
    'current_period_start',
    'current_period_end',
    'next_charge_at',
    'failed_attempts',
    'first_failed_at',
    'company_id',
  ]) {
    assert.equal(after[k], before[k], k);
  }
  assert.equal(issues().length, 1);
  assert.equal(issues()[0].body.customerKey, `dadam-${NEW}`);
  assert.equal(be.charges().length, 0, '이어받는 순간 결제하지 않는다');
  assert.equal(be.db.payment_history.length, 0);
  // 옛 빌링키 · 내부 값은 응답에 없다
  for (const word of ['bk_', 'billing_key', 'provider_customer_id', OLD]) {
    assert.ok(!text.includes(word), word);
  }
  // 업체 이력 — 결제자가 바뀐 것만
  assert.deepEqual(
    be.db.company_events.map((e) => [e.type, e.actor_user_id, e.subject_id]),
    [['subscription_taken_over', NEW, C1]]
  );
  assert.ok(!JSON.stringify(be.db.company_events).includes(OLD));
});

test('이어받은 뒤 다음 정기 결제는 새 대표의 카드 · 고객 키로 나간다', async () => {
  seed();
  be.state.issueResult = { billingKey: 'bk_new_owner' };
  assert.equal((await takeover()).res.status, 200);
  const due = Date.parse(PERIOD_END) + 1000;
  clock.now = () => due;
  const summary = await runDailyLifecycle(ENV, due);
  assert.equal(summary.charged, 1);
  const [charge] = be.charges();
  assert.equal(charge.path, '/v1/billing/bk_new_owner');
  assert.equal(charge.body.customerKey, `dadam-${NEW}`);
  assert.equal(charge.body.amount, 199000);
  assert.equal(charge.body.customerEmail, 'new@example.com');
});

test('무료 이용 중 · 재시도 중 구독도 이어받는다 — 결제하지 않고, 안내는 상태마다', async () => {
  for (const [status, message] of [
    ['trialing', '구독을 이어받았습니다. 첫 결제부터 내 카드로 결제됩니다.'],
    [
      'past_due',
      '구독을 이어받았습니다. 다음 결제 시도부터 내 카드로 결제됩니다. 바로 결제하려면 「지금 다시 결제」를 눌러 주세요.',
    ],
  ]) {
    be = createBackend({ nowMs: T0 });
    restoreFetch();
    restoreFetch = installFetch(be);
    seed({ status });
    const { res, body } = await takeover();
    assert.equal(res.status, 200, status);
    assert.equal(body.message, message);
    assert.equal(sub().status, status);
    assert.equal(sub().user_id, NEW);
    assert.equal(sub().failed_attempts, status === 'past_due' ? 1 : 0);
    assert.equal(be.charges().length, 0);
  }
});

test('열기 전에는 관리자만 — 관리자가 아니면 403 takeover_closed, 토스를 부르지 않는다', async () => {
  seed({ admin: 'none' });
  const { res, body } = await takeover();
  assert.equal(res.status, 403);
  assert.equal(body.code, 'takeover_closed');
  assert.equal(body.message, '구독 이어받기는 준비 중입니다.');
  assert.equal(be.calls.toss.length, 0);
  assert.equal(sub().user_id, OLD);
  // TAKEOVER_OPEN = all 이면 관리자가 아니어도 된다
  const open = await takeover(undefined, undefined, { ...ENV, TAKEOVER_OPEN: 'all' });
  assert.equal(open.res.status, 200, open.text);
  assert.equal(sub().user_id, NEW);
});

test('TAKEOVER_OPEN — all 일 때만 연다. wrangler.toml 은 처음에 닫아 둔다 (줄이 주석)', () => {
  assert.equal(takeoverOpen({ TAKEOVER_OPEN: 'all' }), true);
  assert.equal(takeoverOpen({ TAKEOVER_OPEN: ' all ' }), true);
  for (const v of [undefined, '', 'admin', 'ALL', 'true']) {
    assert.equal(takeoverOpen({ TAKEOVER_OPEN: v }), false, String(v));
  }
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /^# TAKEOVER_OPEN = "all"$/m);
  assert.doesNotMatch(toml, /^TAKEOVER_OPEN/m);
});

test('대표만 — 옛 대표(실장) · 직원은 403 not_owner, 토스를 부르지 않는다', async () => {
  seed();
  be.state.admins.add('old-token');
  be.state.admins.add('staff-token');
  for (const [token, key] of [
    ['old-token', OLD],
    ['staff-token', STAFF],
  ]) {
    const { res, body } = await takeover(token, { auth_key: 'ak', customer_key: `dadam-${key}` });
    assert.equal(res.status, 403, token);
    assert.equal(body.code, 'not_owner');
  }
  assert.equal(be.calls.toss.length, 0);
  assert.equal(sub().user_id, OLD);
});

test('거절 — 이미 내 카드 · 구독 없음 · 남의 고객 키 · 필수 칸 없음, 모두 토스를 부르기 전에', async () => {
  seed({ extra: { user_id: NEW, provider_customer_id: `dadam-${NEW}` } });
  let r = await takeover();
  assert.equal(r.res.status, 409);
  assert.equal(r.body.code, 'already_payer');
  assert.equal(r.body.message, '이미 내 카드로 결제하는 구독입니다.');

  sub().user_id = OLD;
  r = await takeover('new-token', { auth_key: 'ak', customer_key: `dadam-${OLD}` });
  assert.equal(r.res.status, 400);
  assert.equal(r.body.code, 'CUSTOMER_KEY_MISMATCH');

  r = await takeover('new-token', { customer_key: `dadam-${NEW}` });
  assert.equal(r.res.status, 400);

  // 해지 예약(사용자 해지 · 기간 남음)이 아닌 해지 구독은 이어받지 않는다 — 해지 예약은 아래 q3 시험
  sub().status = 'cancelled';
  r = await takeover();
  assert.equal(r.res.status, 400);
  assert.equal(r.body.code, 'no_subscription');
  assert.equal(r.body.message, '이어받을 구독이 없습니다.');

  assert.equal(be.calls.toss.length, 0);
  assert.equal(sub().user_id, OLD);
});

test('결제 중(잠금) · 결과를 모르는 결제가 있으면 409 BUSY — 토스를 부르지 않는다', async () => {
  seed({ extra: { charge_lock_until: iso(T0 + CHARGE_LOCK_MS), charge_order_id: 'dadam-sub-x' } });
  let r = await takeover();
  assert.equal(r.res.status, 409);
  assert.equal(r.body.code, 'BUSY');
  // 잠금은 풀렸어도 결과를 모르는 주문번호가 남아 있으면 그대로 막는다
  sub().charge_lock_until = iso(T0 - 1000);
  r = await takeover();
  assert.equal(r.res.status, 409);
  assert.equal(r.body.code, 'BUSY');
  assert.equal(be.calls.toss.length, 0);
  assert.equal(sub().user_id, OLD);
  assert.equal(sub().billing_key, 'bk_old_secret');
});

test('겹침 — 카드 등록 사이에 결제가 잠그면 바꾸지 않고 409 BUSY', async () => {
  seed();
  be.state.issueResult = { billingKey: 'bk_new_owner' };
  // 카드 등록(토스) 직후, 바꾸기 전에 cron 이 잠근 것처럼
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const res = await realFetch(input, init);
    const url = String(typeof input === 'string' ? input : input.url);
    if (url.endsWith('/v1/billing/authorizations/issue')) {
      sub().charge_lock_until = iso(T0 + CHARGE_LOCK_MS);
      sub().charge_order_id = 'dadam-sub-cron';
    }
    return res;
  };
  try {
    const r = await takeover();
    assert.equal(r.res.status, 409);
    assert.equal(r.body.code, 'BUSY');
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sub().user_id, OLD);
  assert.equal(sub().billing_key, 'bk_old_secret');
});

test('겹침 — 두 번 누름: 먼저 끝난 쪽이 이기고, 늦은 쪽은 이미 내가 결제자라 성공으로 답한다', async () => {
  seed();
  be.state.issueResult = { billingKey: 'bk_first' };
  const realFetch = globalThis.fetch;
  let raced = false;
  globalThis.fetch = async (input, init) => {
    const res = await realFetch(input, init);
    const url = String(typeof input === 'string' ? input : input.url);
    // 늦은 요청의 카드 등록 직후, 먼저 보낸 요청이 바꿔 둔 것처럼
    if (url.endsWith('/v1/billing/authorizations/issue') && !raced) {
      raced = true;
      Object.assign(sub(), {
        user_id: NEW,
        provider_customer_id: `dadam-${NEW}`,
        billing_key: 'bk_first',
        provider_subscription_id: 'bk_first',
      });
      be.state.issueResult = { billingKey: 'bk_second' };
    }
    return res;
  };
  try {
    const r = await takeover();
    assert.equal(r.res.status, 200, r.text);
    assert.equal(r.body.data.taken_over, true);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sub().billing_key, 'bk_first', '먼저 바꾼 카드 그대로');
  assert.equal(be.charges().length, 0);
});

test('GET /subscription — 대표에게 takeover { open, needed }, 누가 결제하는지는 싣지 않는다', async () => {
  seed({ admin: 'none' });
  let res = await request('/subscription', 'new-token', { method: 'GET' });
  let text = await res.text();
  let body = JSON.parse(text);
  assert.equal(res.status, 200);
  assert.deepEqual(body.takeover, { open: false, needed: true });
  assert.ok(!text.includes(OLD));
  assert.ok(!text.includes('user_id'));
  assert.ok(!('user_id' in body.data));

  be.state.admins.add('new-token');
  body = await (await request('/subscription', 'new-token', { method: 'GET' })).json();
  assert.deepEqual(body.takeover, { open: true, needed: true });

  // 이어받은 뒤 — 이제 내 카드다
  be.state.issueResult = { billingKey: 'bk_new_owner' };
  assert.equal((await takeover()).res.status, 200);
  body = await (await request('/subscription', 'new-token', { method: 'GET' })).json();
  assert.deepEqual(body.takeover, { open: true, needed: false });

  // 실장(옛 대표)에게는 싣지 않는다
  res = await request('/subscription', 'old-token', { method: 'GET' });
  body = await res.json();
  assert.equal(body.role, 'manager');
  assert.equal(body.takeover, undefined);
});

// ───────────── 해지 예약한 구독 (2026-12-11 대표님 q3 ①) ─────────────

const pendingCancel = (extra = {}) => ({
  status: 'cancelled',
  extra: {
    cancel_reason: 'user_request',
    cancel_at: PERIOD_END,
    next_charge_at: null,
    ...extra,
  },
});

test('해지 예약한 구독(기간 남음)도 이어받는다 — 해지 예약이 풀리고 계속, 결제 없음 · 등급 · 기간 그대로', async () => {
  seed(pendingCancel());
  be.state.issueResult = { billingKey: 'bk_new_owner' };
  const before = { ...sub() };
  const { res, text, body } = await takeover();
  assert.equal(res.status, 200, text);
  assert.equal(
    body.message,
    '구독을 이어받았습니다. 해지 예약이 풀려 계속 이용하며, 다음 결제일부터 내 카드로 결제됩니다.'
  );
  const after = sub();
  assert.equal(after.status, 'active');
  assert.equal(after.cancel_at, null);
  assert.equal(after.cancel_reason, null);
  assert.equal(after.next_charge_at, PERIOD_END, '다음 결제일 = 이번 기간 끝 (해지 전과 같다)');
  assert.equal(after.user_id, NEW);
  assert.equal(after.billing_key, 'bk_new_owner');
  for (const k of [
    'plan',
    'amount_krw',
    'current_period_start',
    'current_period_end',
    'failed_attempts',
  ]) {
    assert.equal(after[k], before[k], k);
  }
  assert.equal(be.charges().length, 0);
  assert.deepEqual(be.db.company_events[0].payload, {
    plan: 'expert',
    status: 'active',
    resumed: true,
  });
  assert.equal(body.data.subscription.status, 'active');

  // 기간 끝에 cron 이 새 카드로 결제한다 (해지 만료로 끝내지 않는다)
  const due = Date.parse(PERIOD_END) + 1000;
  clock.now = () => due;
  const summary = await runDailyLifecycle(ENV, due);
  assert.equal(summary.charged, 1);
  assert.equal(summary.ended, 0);
  assert.equal(be.charges()[0].path, '/v1/billing/bk_new_owner');
  assert.equal(be.db.companies[0].status, 'active');
});

test('무료 이용 중에 해지 예약한 구독 — 풀면 다시 무료 이용 중(첫 결제 전), 글도 「첫 결제부터」', async () => {
  seed(pendingCancel());
  be.db.trial_grants = [{ biz_no: '1234567890', company_id: C1, ends_at: PERIOD_END }];
  const { res, body } = await takeover();
  assert.equal(res.status, 200);
  assert.equal(sub().status, 'trialing');
  assert.equal(sub().next_charge_at, PERIOD_END);
  assert.equal(
    body.message,
    '구독을 이어받았습니다. 해지 예약이 풀려 계속 이용하며, 첫 결제부터 내 카드로 결제됩니다.'
  );
  assert.equal(be.charges().length, 0);
});

test('기간이 끝난 구독 · 결제 실패로 해지된 구독 · 끝난 구독은 대상이 아니다 (no_subscription, 토스를 부르지 않는다)', async () => {
  for (const extra of [
    { current_period_end: iso(T0 - 1000), cancel_at: iso(T0 - 1000) }, // 기간이 지났다 (cron 이 곧 끝낸다)
    { cancel_reason: 'payment_failed' },
    { ended_at: iso(T0 - DAY) },
    { cancel_reason: 'refunded' },
  ]) {
    be = createBackend({ nowMs: T0 });
    restoreFetch();
    restoreFetch = installFetch(be);
    seed(pendingCancel(extra));
    const { res, body } = await takeover();
    assert.equal(res.status, 400, JSON.stringify(extra));
    assert.equal(body.code, 'no_subscription');
    assert.equal(be.calls.toss.length, 0);
    assert.equal(sub().status, 'cancelled');
    assert.equal(sub().user_id, OLD);
  }
});

test('해지 예약 — 카드 등록 사이에 cron 이 끝냈으면(ended_at) 바꾸지 않고 409 BUSY', async () => {
  seed(pendingCancel());
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const res = await realFetch(input, init);
    if (
      String(typeof input === 'string' ? input : input.url).endsWith(
        '/v1/billing/authorizations/issue'
      )
    ) {
      sub().ended_at = iso(T0);
    }
    return res;
  };
  try {
    const r = await takeover();
    assert.equal(r.res.status, 409);
    assert.equal(r.body.code, 'BUSY');
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(sub().status, 'cancelled');
  assert.equal(sub().user_id, OLD);
});

test('GET /subscription — 해지 예약한 이전 대표 카드 구독도 needed, 기간이 끝났으면 아니다', async () => {
  seed({ ...pendingCancel(), admin: 'new' });
  let body = await (await request('/subscription', 'new-token', { method: 'GET' })).json();
  assert.deepEqual(body.takeover, { open: true, needed: true });
  sub().current_period_end = iso(T0 - 1000);
  body = await (await request('/subscription', 'new-token', { method: 'GET' })).json();
  assert.deepEqual(body.takeover, { open: true, needed: false });
});

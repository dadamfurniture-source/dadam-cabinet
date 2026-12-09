/**
 * 크레딧 충전 (src/topup.js — DB 0093, 2026-12-03 충전 계획 3단계).
 *
 * 고정하는 것:
 *   - 고객에게 열기 전(TOPUP_OPEN 이 'all' 이 아니면) 관리자만 — 아니면 403 topup_closed. 충전 값은 누구나 읽는다
 *   - 결제창: 금액은 DB 충전 값에서만, 확인 칸(agreed)을 켜야 열린다, 팩토리 충전은 대표만
 *   - 승인: 연 사람 본인 · 금액이 같을 때만 토스에 (멱등키 confirm-orderId), 다르면 422 · 토스는 부르지 않는다
 *     승인되면 DB 함수가 크레딧을 채운다 — 승인 응답 · 웹훅이 겹쳐도 한 번만
 *   - 같은 주문의 승인이 겹쳐 결제사가 「처리 중 · 이미 처리됨」으로 답하면 실패로 적지 않는다 (ready 로 둠 — 먼저 온 승인 · 웹훅이 채운다)
 *   - 7일 안 · 미사용 충전분만 전액 취소 (결제사 취소 → DB 적기), 그 밖은 409 not_cancellable
 *   - 웹훅은 조회 API 로 다시 확인한 값만 — 승인 응답이 끊긴 결제를 채우고, 결제사 취소를 맞춘다
 *   - 응답에 결제 키가 없다
 *   - cron 이 기간 끝난 충전분을 닫는다
 * DB 함수(topup_*)는 여기서 흉내 낸다 — 실제 규칙은 database/probes/0093-credit-topup.json 이 실DB 에서 본다.
 * 사람 · 번호는 모두 지어낸 시험 값이다.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createBackend, installFetch, quietConsole, ENV, DAY } from './helpers/fake-backend.js';
import worker from '../src/worker.js';
import { TOPUP_PREFIX, cancellable } from '../src/topup.js';

const U_ADMIN = '11111111-1111-4111-8111-111111111111';
const U_OTHER = '22222222-2222-4222-8222-222222222222';
const U_OWNER = '33333333-3333-4333-8333-333333333333';
const U_STAFF = '44444444-4444-4444-8444-444444444444';
const FACTORY = 'f0000000-0000-4000-8000-0000000000bb';
const NOW = Date.parse('2026-12-03T03:00:00Z');
const OPEN = { ...ENV, TOPUP_OPEN: 'all' };

let be;
let restoreFetch;
let quiet;
// 시계를 세워 둔다 — 서버의 「7일 안」 판정(cancellable · refundEstimate)이 Date.now() 를 읽는다.
// 실제 시계에 두면 NOW 에서 7일이 지난 날부터 「7일 안 미사용」 시험이 틀린다. 가짜 DB 의 시계(be.state.nowMs)를 그대로 따른다
const realNow = Date.now;

const raise = (message, status = 400) => ({ error: { status, code: 'P0001', message } });

/** DB 0093 의 topup_* 함수를 흉내 낸다 (규칙은 SQL 과 같게) */
function installTopupDb() {
  be.db.credit_topup_packs = [
    { amount_krw: 10000, credits: 100, refund_rate: '0.900', active: true, sort: 1 },
    { amount_krw: 30000, credits: 320, refund_rate: '0.900', active: true, sort: 2 },
    { amount_krw: 50000, credits: 550, refund_rate: '0.900', active: true, sort: 3 },
    { amount_krw: 100000, credits: 1200, refund_rate: '0.950', active: true, sort: 4 },
  ];
  be.db.credit_topups = [];
  const rows = () => be.db.credit_topups;
  const nowIso = () => new Date(be.state.nowMs).toISOString();
  be.state.rpc = {
    topup_open: (b) => {
      const pack = be.db.credit_topup_packs.find((k) => k.amount_krw === b.p_amount && k.active);
      if (!pack) return raise('unknown_pack');
      if (b.p_company) {
        const ok = be.db.company_members.some(
          (m) =>
            m.company_id === b.p_company &&
            m.user_id === b.p_user &&
            m.status === 'active' &&
            m.role === 'owner'
        );
        if (!ok) return raise('not_owner');
      }
      const row = {
        id: crypto.randomUUID(),
        order_id: b.p_order_id,
        user_id: b.p_user,
        company_id: b.p_company,
        amount_krw: pack.amount_krw,
        credits: pack.credits,
        refund_rate: pack.refund_rate,
        remaining: 0,
        status: 'ready',
        auto: !!b.p_auto,
        payment_key: null,
        created_at: nowIso(),
      };
      rows().push(row);
      return [{ id: row.id, amount_krw: row.amount_krw, credits: row.credits }];
    },
    topup_mark_paid: (b) => {
      const t = rows().find((x) => x.order_id === b.p_order_id);
      if (!t) return raise('unknown_order');
      if (t.status === 'paid') return [{ id: t.id, credits: t.credits, first_time: false }];
      if (t.status !== 'ready') return raise('not_ready');
      if (b.p_amount !== t.amount_krw) return raise('amount_mismatch');
      Object.assign(t, {
        status: 'paid',
        remaining: t.credits,
        payment_key: b.p_payment_key,
        method: b.p_method,
        paid_at: nowIso(),
        expires_at: new Date(be.state.nowMs + 5 * 365 * DAY).toISOString(),
      });
      be.db.credit_ledger.push({ topup_id: t.id, delta: t.credits, reason: 'topup' });
      return [{ id: t.id, credits: t.credits, first_time: true }];
    },
    topup_mark_failed: (b) => {
      const t = rows().find((x) => x.order_id === b.p_order_id && x.status === 'ready');
      if (t) t.status = 'failed';
      return !!t;
    },
    topup_refund_quote: (b) => {
      const t = rows().find((x) => x.id === b.p_topup);
      const full = t.remaining === t.credits && Date.parse(t.paid_at) > be.state.nowMs - 7 * DAY;
      const amount =
        t.status !== 'paid' || t.remaining <= 0
          ? 0
          : full
            ? t.amount_krw
            : Math.floor(((t.remaining * t.amount_krw) / t.credits) * Number(t.refund_rate));
      return [
        { full_cancel: full, amount_krw: amount, remaining: t.status === 'paid' ? t.remaining : 0 },
      ];
    },
    topup_record_refund: (b) => {
      const t = rows().find((x) => x.id === b.p_topup);
      if (!t) return raise('unknown_topup');
      if (t.status !== 'paid' || t.remaining <= 0) return raise('not_refundable');
      const full =
        t.remaining === t.credits &&
        Date.parse(t.paid_at) > be.state.nowMs - 7 * DAY &&
        b.p_amount === t.amount_krw;
      const taken = t.remaining;
      Object.assign(t, {
        status: full ? 'cancelled' : 'refunded',
        remaining: 0,
        refund_amount_krw: b.p_amount,
        refunded_at: nowIso(),
        note: b.p_note,
      });
      be.db.credit_ledger.push({
        topup_id: t.id,
        delta: -taken,
        reason: full ? 'topup_cancel' : 'topup_refund',
      });
      return taken;
    },
    topup_expire: () => {
      let n = 0;
      for (const t of rows()) {
        if (t.status === 'paid' && Date.parse(t.expires_at) <= be.state.nowMs) {
          t.status = 'expired';
          t.remaining = 0;
          n += 1;
        }
      }
      return n;
    },
  };
}

function seed() {
  be.db.companies.push({
    id: FACTORY,
    kind: 'partner',
    name: '협력',
    plan: 'manager',
    status: 'active',
  });
  be.db.company_members.push(
    { company_id: FACTORY, user_id: U_OWNER, role: 'owner', status: 'active' },
    { company_id: FACTORY, user_id: U_STAFF, role: 'staff', status: 'active' }
  );
  be.state.users['tok-admin'] = { id: U_ADMIN, email: 'a@example.com' };
  be.state.users['tok-other'] = { id: U_OTHER, email: 'o@example.com' };
  be.state.users['tok-owner'] = { id: U_OWNER, email: 'w@example.com' };
  be.state.users['tok-staff'] = { id: U_STAFF, email: 's@example.com' };
  be.state.admins.add('tok-admin');
  installTopupDb();
}

const req = (method, path, token, body, env = ENV) =>
  worker.fetch(
    new Request(`https://payments.example${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body || {}) }),
    }),
    env,
    {}
  );
const post = (path, token, body, env) => req('POST', path, token, body, env);
const topups = () => be.db.credit_topups;

/** 결제창 열기 → 승인까지 — 돌려주는 것: 승인 응답 본문 */
async function buy(token, amount = 30000, env = ENV, confirmBody) {
  const open = await (
    await post('/credit-topups/checkout', token, { amount_krw: amount, agreed: true }, env)
  ).json();
  assert.equal(open.success, true, JSON.stringify(open));
  const res = await post(
    '/credit-topups/confirm',
    token,
    confirmBody || {
      paymentKey: `pk_${open.data.order_id.slice(-6)}`,
      orderId: open.data.order_id,
      amount: open.data.amount,
    },
    env
  );
  return { open: open.data, res, body: await res.json() };
}

beforeEach(() => {
  be = createBackend({ nowMs: NOW });
  Date.now = () => be.state.nowMs;
  restoreFetch = installFetch(be);
  quiet = quietConsole();
  seed();
});
afterEach(() => {
  Date.now = realNow;
  restoreFetch();
  quiet.restore();
});

test('충전 값은 누구나 읽는다 — 열었는지(open)도 같이', async () => {
  const closed = await (await req('GET', '/credit-topups/packs')).json();
  assert.deepEqual(
    closed.data.packs.map((p) => [p.amount_krw, p.credits, p.refund_rate]),
    [
      [10000, 100, 0.9],
      [30000, 320, 0.9],
      [50000, 550, 0.9],
      [100000, 1200, 0.95],
    ]
  );
  assert.equal(closed.data.open, false);
  assert.equal(
    (await (await req('GET', '/credit-topups/packs', null, null, OPEN)).json()).data.open,
    true
  );
});

test('열기 전에는 관리자만 — 다른 사람은 403 topup_closed, 로그인 없으면 401 (열면 누구나)', async () => {
  for (const path of [
    '/credit-topups/checkout',
    '/credit-topups/confirm',
    '/credit-topups/cancel',
  ]) {
    const r = await post(path, 'tok-other', { amount_krw: 10000, agreed: true });
    assert.equal(r.status, 403, path);
    assert.equal((await r.json()).code, 'topup_closed');
    assert.equal((await post(path, null, {})).status, 401, path);
  }
  assert.equal((await req('GET', '/credit-topups', 'tok-other')).status, 403);
  assert.equal(topups().length, 0);
  // 열면 누구나
  assert.equal(
    (await post('/credit-topups/checkout', 'tok-other', { amount_krw: 10000, agreed: true }, OPEN))
      .status,
    200
  );
});

test('결제창 — 금액은 DB 충전 값에서, 주문번호 dadamtopup-, 확인 칸을 켜야 열린다, 없는 금액 422', async () => {
  const r = await (
    await post('/credit-topups/checkout', 'tok-admin', { amount_krw: 30000, agreed: true })
  ).json();
  assert.ok(r.data.order_id.startsWith(TOPUP_PREFIX));
  assert.ok(r.data.order_id.length <= 64);
  assert.deepEqual(
    [r.data.amount, r.data.credits, r.data.order_name, r.data.customer_key, r.data.client_key],
    [30000, 320, 'SEGAN 크레딧 320', `dadam-${U_ADMIN}`, ENV.TOSS_CLIENT_KEY]
  );
  assert.deepEqual(
    [topups()[0].status, topups()[0].user_id, topups()[0].company_id],
    ['ready', U_ADMIN, null]
  );

  const noAgree = await post('/credit-topups/checkout', 'tok-admin', { amount_krw: 30000 });
  assert.equal((await noAgree.json()).code, 'agree_required');
  const odd = await post('/credit-topups/checkout', 'tok-admin', {
    amount_krw: 20000,
    agreed: true,
  });
  assert.equal(odd.status, 422);
  assert.equal((await odd.json()).code, 'unknown_pack');
  assert.equal(topups().length, 1);
});

test('팩토리 충전은 대표만 — 직원 403 not_owner, 대표는 팩토리 줄', async () => {
  const staff = await post(
    '/credit-topups/checkout',
    'tok-staff',
    { amount_krw: 10000, agreed: true },
    OPEN
  );
  assert.equal(staff.status, 403);
  assert.equal((await staff.json()).code, 'not_owner');
  const owner = await (
    await post('/credit-topups/checkout', 'tok-owner', { amount_krw: 10000, agreed: true }, OPEN)
  ).json();
  assert.equal(owner.success, true);
  assert.deepEqual([topups()[0].company_id, topups()[0].user_id], [FACTORY, U_OWNER]);
});

test('승인 — 토스 승인(멱등키 confirm-orderId) → 크레딧 채움, 응답에 결제 키 없음, 다시 보내도 한 번만', async () => {
  const { open, res, body } = await buy('tok-admin');
  assert.equal(res.status, 200);
  const confirm = be.tossCalls('/v1/payments/confirm');
  assert.equal(confirm.length, 1);
  assert.equal(confirm[0].idempotencyKey, `confirm-${open.order_id}`);
  assert.deepEqual(
    [
      body.data.topup.status,
      body.data.topup.credits,
      body.data.topup.remaining,
      body.data.topup.cancellable,
    ],
    ['paid', 320, 320, true]
  );
  assert.ok(!('payment_key' in body.data.topup));
  assert.ok(
    !JSON.stringify(body).includes(`pk_${open.order_id.slice(-6)}`),
    '결제 키가 응답에 없다'
  );
  assert.equal(be.db.credit_ledger.filter((l) => l.reason === 'topup').length, 1);
  // 같은 결제창을 다시 승인해도 토스를 또 부르지 않고 그대로
  const again = await post('/credit-topups/confirm', 'tok-admin', {
    paymentKey: `pk_${open.order_id.slice(-6)}`,
    orderId: open.order_id,
    amount: 30000,
  });
  assert.equal((await again.json()).data.topup.status, 'paid');
  assert.equal(be.tossCalls('/v1/payments/confirm').length, 1);
  assert.equal(be.db.credit_ledger.filter((l) => l.reason === 'topup').length, 1);
});

test('승인 — 금액이 다르면 422 · 토스를 부르지 않고 실패로, 남의 주문은 404', async () => {
  const open = await (
    await post('/credit-topups/checkout', 'tok-admin', { amount_krw: 10000, agreed: true })
  ).json();
  const bad = await post('/credit-topups/confirm', 'tok-admin', {
    paymentKey: 'pk_x',
    orderId: open.data.order_id,
    amount: 1000,
  });
  assert.equal(bad.status, 422);
  assert.equal((await bad.json()).code, 'amount_mismatch');
  assert.equal(be.tossCalls('/v1/payments/confirm').length, 0);
  assert.equal(topups()[0].status, 'failed');

  const open2 = await (
    await post('/credit-topups/checkout', 'tok-admin', { amount_krw: 10000, agreed: true })
  ).json();
  const other = await post(
    '/credit-topups/confirm',
    'tok-other',
    { paymentKey: 'pk_y', orderId: open2.data.order_id, amount: 10000 },
    OPEN
  );
  assert.equal(other.status, 404);
  assert.equal(be.tossCalls('/v1/payments/confirm').length, 0);
});

test('승인 — 토스가 거절하면(4xx) 실패로 적고 그 오류를 그대로', async () => {
  be.state.confirmResult = {
    error: { status: 400, code: 'REJECT_CARD_PAYMENT', message: '한도 초과' },
  };
  const { res, body } = await buy('tok-admin', 10000);
  assert.equal(res.status, 400);
  assert.equal(body.code, 'REJECT_CARD_PAYMENT');
  assert.equal(topups()[0].status, 'failed');
});

test('승인이 겹침 — 둘째가 「처리 중」(409)을 받아도 실패로 적지 않는다: 둘째 409 confirm_pending, 첫째가 크레딧을 채운다', async () => {
  const open = await (
    await post('/credit-topups/checkout', 'tok-admin', { amount_krw: 30000, agreed: true })
  ).json();
  const body = { paymentKey: 'pk_dup', orderId: open.data.order_id, amount: 30000 };
  let second = null;
  let n = 0;
  // 첫째 승인이 결제사에서 처리되는 동안 같은 승인이 한 번 더 온다 — 결제사는 둘째에 「처리 중」
  be.state.confirmResult = async () => {
    n += 1;
    if (n > 1) {
      return {
        error: {
          status: 409,
          code: 'IDEMPOTENT_REQUEST_PROCESSING',
          message: '이전 멱등 요청이 처리중입니다.',
        },
      };
    }
    second = await post('/credit-topups/confirm', 'tok-admin', body);
    assert.equal(topups()[0].status, 'ready', '둘째가 실패로 적지 않았다');
    return null; // 첫째는 DONE
  };
  const first = await post('/credit-topups/confirm', 'tok-admin', body);
  assert.equal(second.status, 409);
  const secondBody = await second.json();
  assert.equal(secondBody.code, 'confirm_pending');
  assert.ok(!/IDEMPOTENT|멱등/.test(secondBody.message), '결제사 오류 원문을 싣지 않는다');
  assert.equal(first.status, 200);
  assert.equal((await first.json()).data.topup.status, 'paid');
  assert.deepEqual([topups()[0].status, topups()[0].remaining], ['paid', 320]);
  assert.equal(be.db.credit_ledger.filter((l) => l.reason === 'topup').length, 1);
  assert.equal(be.tossCalls('/v1/payments/confirm').length, 2);
});

test('승인이 겹침 — 첫째 응답이 끊겨도 웹훅(DONE)이 채운다 (줄이 ready 로 남아 있어서)', async () => {
  const open = await (
    await post('/credit-topups/checkout', 'tok-admin', { amount_krw: 10000, agreed: true })
  ).json();
  const orderId = open.data.order_id;
  be.state.confirmResult = {
    error: { status: 409, code: 'IDEMPOTENT_REQUEST_PROCESSING', message: '처리중' },
  };
  const res = await post('/credit-topups/confirm', 'tok-admin', {
    paymentKey: 'pk_late',
    orderId,
    amount: 10000,
  });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, 'confirm_pending');
  assert.equal(topups()[0].status, 'ready');
  be.state.payments.pk_late = {
    paymentKey: 'pk_late',
    orderId,
    totalAmount: 10000,
    status: 'DONE',
    method: '카드',
  };
  const hook = await post('/webhook', null, {
    eventType: 'PAYMENT_STATUS_CHANGED',
    data: { paymentKey: 'pk_late', orderId, totalAmount: 10000 },
  });
  assert.equal(hook.status, 200);
  assert.deepEqual([topups()[0].status, topups()[0].remaining], ['paid', 100]);
});

test('승인 — 결제사가 「이미 처리된 결제」라고 답하면 주문번호로 조회해 DONE 이면 그 자리에서 채운다', async () => {
  const open = await (
    await post('/credit-topups/checkout', 'tok-admin', { amount_krw: 10000, agreed: true })
  ).json();
  const orderId = open.data.order_id;
  be.state.ordersById[orderId] = {
    paymentKey: 'pk_done',
    orderId,
    totalAmount: 10000,
    status: 'DONE',
    method: '카드',
  };
  be.state.confirmResult = {
    error: { status: 400, code: 'ALREADY_PROCESSED_PAYMENT', message: '이미 처리된 결제 입니다.' },
  };
  const res = await post('/credit-topups/confirm', 'tok-admin', {
    paymentKey: 'pk_done',
    orderId,
    amount: 10000,
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).data.topup.status, 'paid');
  assert.deepEqual([topups()[0].status, topups()[0].remaining], ['paid', 100]);
  assert.equal(be.db.credit_ledger.filter((l) => l.reason === 'topup').length, 1);
});

test('7일 안 · 미사용 — 결제사 전액 취소(멱등키) 뒤 cancelled, 크레딧 0', async () => {
  const { open } = await buy('tok-admin', 30000);
  const id = topups()[0].id;
  const r = await post('/credit-topups/cancel', 'tok-admin', { id });
  assert.equal(r.status, 200);
  const cancels = be.cancels();
  assert.equal(cancels.length, 1);
  assert.ok(cancels[0].path.includes(encodeURIComponent(`pk_${open.order_id.slice(-6)}`)));
  assert.equal(cancels[0].idempotencyKey, `topup-cancel-${id}`);
  assert.ok(!('cancelAmount' in (cancels[0].body || {})), '전액 취소');
  assert.deepEqual(
    [topups()[0].status, topups()[0].remaining, topups()[0].refund_amount_krw],
    ['cancelled', 0, 30000]
  );
  assert.equal((await r.json()).data.topup.status, 'cancelled');
});

test('바로 취소할 수 없는 것 — 7일 지남 · 일부 씀은 409 not_cancellable (결제사를 부르지 않는다), 남의 충전 404', async () => {
  await buy('tok-admin', 10000);
  const t = topups()[0];
  be.state.nowMs = NOW + 8 * DAY;
  const late = await post('/credit-topups/cancel', 'tok-admin', { id: t.id });
  assert.equal(late.status, 409);
  assert.equal((await late.json()).code, 'not_cancellable');
  be.state.nowMs = NOW + DAY;
  t.remaining = 80; // 20 을 썼다
  assert.equal((await post('/credit-topups/cancel', 'tok-admin', { id: t.id })).status, 409);
  assert.equal(be.cancels().length, 0);
  t.remaining = 100;
  assert.equal((await post('/credit-topups/cancel', 'tok-other', { id: t.id }, OPEN)).status, 404);
  assert.equal((await post('/credit-topups/cancel', 'tok-admin', { id: 'nope' })).status, 404);
  assert.equal(be.cancels().length, 0);
});

test('팩토리 충전의 취소는 대표만 — 직원 404', async () => {
  await buy('tok-owner', 10000, OPEN);
  const id = topups()[0].id;
  assert.equal((await post('/credit-topups/cancel', 'tok-staff', { id }, OPEN)).status, 404);
  assert.equal((await post('/credit-topups/cancel', 'tok-owner', { id }, OPEN)).status, 200);
});

test('내 충전 내역 — 개인은 내 것, 팩토리 구성원은 팩토리 것 (살 수 있는지 can_buy), ready · failed 는 빼고', async () => {
  await buy('tok-admin', 10000);
  await post('/credit-topups/checkout', 'tok-admin', { amount_krw: 30000, agreed: true }); // ready 로 남는다
  await buy('tok-owner', 50000, OPEN);
  const mine = (await (await req('GET', '/credit-topups', 'tok-admin')).json()).data;
  assert.deepEqual(
    [mine.scope, mine.can_buy, mine.items.map((i) => i.amount_krw)],
    ['personal', true, [10000]]
  );
  const staff = (await (await req('GET', '/credit-topups', 'tok-staff', null, OPEN)).json()).data;
  assert.deepEqual(
    [staff.scope, staff.can_buy, staff.items.map((i) => i.amount_krw)],
    ['company', false, [50000]]
  );
  assert.ok(!JSON.stringify(staff).includes('payment_key'));
});

test('웹훅 — 승인 응답이 끊긴 결제(DONE)는 웹훅이 채우고, 결제사 취소(CANCELED)는 충전분을 닫는다', async () => {
  const open = await (
    await post('/credit-topups/checkout', 'tok-admin', { amount_krw: 10000, agreed: true })
  ).json();
  const orderId = open.data.order_id;
  const payment = {
    paymentKey: 'pk_hook',
    orderId,
    totalAmount: 10000,
    status: 'DONE',
    method: '카드',
  };
  be.state.payments.pk_hook = payment;
  const hook = (p) =>
    post('/webhook', null, {
      eventType: 'PAYMENT_STATUS_CHANGED',
      data: { paymentKey: p.paymentKey, orderId: p.orderId, totalAmount: p.totalAmount },
    });
  assert.equal((await hook(payment)).status, 200);
  assert.deepEqual([topups()[0].status, topups()[0].remaining], ['paid', 100]);
  // 같은 웹훅이 다시 와도 한 번만
  await hook(payment);
  assert.equal(be.db.credit_ledger.filter((l) => l.reason === 'topup').length, 1);
  // 결제사에서 취소
  Object.assign(payment, {
    status: 'CANCELED',
    cancels: [{ cancelAmount: 10000 }],
    lastTransactionKey: 'tx2',
  });
  await hook(payment);
  assert.deepEqual(
    [topups()[0].status, topups()[0].remaining, topups()[0].refund_amount_krw],
    ['cancelled', 0, 10000]
  );
});

test('cron — 기간 끝난 충전분을 닫는다', async () => {
  await buy('tok-admin', 10000);
  topups()[0].expires_at = new Date(NOW - DAY).toISOString();
  const waits = [];
  await worker.scheduled({ scheduledTime: NOW }, ENV, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  assert.deepEqual([topups()[0].status, topups()[0].remaining], ['expired', 0]);
});

test('cancellable — 7일 안 · 하나도 안 씀 · paid 만', () => {
  const row = {
    status: 'paid',
    credits: 100,
    remaining: 100,
    paid_at: new Date(NOW - 6 * DAY).toISOString(),
  };
  assert.equal(cancellable(row, NOW), true);
  assert.equal(cancellable({ ...row, remaining: 99 }, NOW), false);
  assert.equal(cancellable({ ...row, paid_at: new Date(NOW - 8 * DAY).toISOString() }, NOW), false);
  assert.equal(cancellable({ ...row, status: 'cancelled' }, NOW), false);
});

// ─── 환불 신청 · 본사 처리 (5단계) ───

test('환불 신청 — 7일 지난 충전분은 신청만 적고(크레딧은 그대로), 내역에 예상 금액, 7일 안 미사용은 「결제 취소」로 안내', async () => {
  await buy('tok-admin', 30000);
  const t = topups()[0];
  // 7일 안 · 미사용
  const early = await post('/credit-topups/refund-request', 'tok-admin', { id: t.id });
  assert.equal(early.status, 409);
  assert.equal((await early.json()).code, 'use_cancel');
  // 30일 뒤 · 120 남음 → 120 × 93.75 × 90 % = 10,125원
  be.state.nowMs = NOW + 30 * DAY;
  t.remaining = 120;
  const r = await post('/credit-topups/refund-request', 'tok-admin', { id: t.id });
  assert.equal(r.status, 200);
  const got = (await r.json()).data.topup;
  assert.deepEqual(
    [got.status, got.remaining, got.refund_estimate_krw, !!got.refund_requested_at],
    ['paid', 120, 10125, true]
  );
  assert.equal(be.cancels().length, 0, '신청만으로는 결제사를 부르지 않는다');
  const list = (await (await req('GET', '/credit-topups', 'tok-admin')).json()).data.items[0];
  assert.equal(list.refund_estimate_krw, 10125);
  // 남의 충전 · 다 쓴 충전
  assert.equal(
    (await post('/credit-topups/refund-request', 'tok-other', { id: t.id }, OPEN)).status,
    404
  );
  t.remaining = 0;
  assert.equal(
    (await post('/credit-topups/refund-request', 'tok-admin', { id: t.id })).status,
    409
  );
});

test('본사 환불 — 관리자만, 금액은 DB 셈(그때 남은 양) 기본, 결제사 부분 취소(cancelAmount · 멱등키) 뒤 refunded', async () => {
  await buy('tok-owner', 30000, OPEN);
  const t = topups()[0];
  be.state.nowMs = NOW + 30 * DAY;
  t.remaining = 120;
  t.refund_requested_at = new Date(NOW + 29 * DAY).toISOString();
  assert.equal((await req('GET', '/admin/credit-topups', 'tok-owner', null, OPEN)).status, 403);
  const list = (await (await req('GET', '/admin/credit-topups', 'tok-admin')).json()).data;
  assert.deepEqual(
    list.requested.map((x) => [x.id, x.refund_estimate_krw, x.company_id]),
    [[t.id, 10125, FACTORY]]
  );
  assert.ok(!JSON.stringify(list).includes('payment_key'));
  assert.equal(
    (await post('/admin/credit-topups/refund', 'tok-owner', { id: t.id }, OPEN)).status,
    403
  );
  const r = await post('/admin/credit-topups/refund', 'tok-admin', { id: t.id });
  assert.equal(r.status, 200);
  const c = be.cancels();
  assert.equal(c.length, 1);
  assert.deepEqual([c[0].body.cancelAmount, c[0].idempotencyKey], [10125, `topup-refund-${t.id}`]);
  assert.deepEqual([t.status, t.remaining, t.refund_amount_krw], ['refunded', 0, 10125]);
  assert.match(t.note, /^결제사 취소/);
  // 두 번은 안 된다
  assert.equal((await post('/admin/credit-topups/refund', 'tok-admin', { id: t.id })).status, 409);
});

test('본사 환불 — 금액을 정해 줄 수 있다(결제 금액까지), 카드를 취소할 수 없으면 「직접 돌려줌」으로 적기만', async () => {
  await buy('tok-admin', 10000);
  const t = topups()[0];
  be.state.nowMs = NOW + 30 * DAY;
  t.remaining = 50;
  assert.equal(
    (await post('/admin/credit-topups/refund', 'tok-admin', { id: t.id, amount_krw: 20000 }))
      .status,
    422
  );
  be.state.cancelResult = {
    status: 400,
    code: 'NOT_CANCELABLE_PAYMENT',
    message: '취소할 수 없는 결제',
  };
  const fail = await post('/admin/credit-topups/refund', 'tok-admin', {
    id: t.id,
    amount_krw: 10000,
  });
  assert.equal(fail.status, 400);
  assert.equal(t.status, 'paid', '결제사 취소가 안 되면 적지 않는다');
  be.state.cancelResult = null;
  const manual = await post('/admin/credit-topups/refund', 'tok-admin', {
    id: t.id,
    amount_krw: 4500,
    manual: true,
    note: '전화로 안내 · 계좌 이체',
  });
  assert.equal(manual.status, 200);
  assert.equal(be.cancels().length, 1, '직접 돌려줌은 결제사를 부르지 않는다 (앞의 실패 한 번뿐)');
  assert.deepEqual([t.status, t.refund_amount_krw], ['refunded', 4500]);
  assert.match(t.note, /^본사가 직접 돌려줌 · 전화로 안내/);
});

test('refundEstimate — 7일 안 미사용 = 전액, 그 밖은 남은 크레딧 × 한 개 값 × 비율(버림), 받을 것이 없으면 0', async () => {
  const { refundEstimate } = await import('../src/topup.js');
  const row = {
    status: 'paid',
    amount_krw: 100000,
    credits: 1200,
    refund_rate: '0.950',
    remaining: 1200,
    paid_at: new Date(NOW - DAY).toISOString(),
  };
  assert.equal(refundEstimate(row, NOW), 100000);
  assert.equal(
    refundEstimate({ ...row, remaining: 1000 }, NOW),
    Math.floor(((1000 * 100000) / 1200) * 0.95)
  );
  assert.equal(refundEstimate({ ...row, remaining: 0 }, NOW), 0);
  assert.equal(refundEstimate({ ...row, status: 'refunded' }, NOW), 0);
});

// ── 탈퇴 창의 환불 (2026-12-09 대표님 「탈퇴 창에 남은 크레딧을 보이고, 환불 규칙대로 환불 신청 뒤 탈퇴」) ──

test('환불 금액은 실제 결제한 금액(충전 줄의 amount_krw) 기준 — 정가표를 다시 읽지 않는다, 부가세가 든 결제 금액 그대로', async () => {
  const { refundEstimate } = await import('../src/topup.js');
  await buy('tok-admin', 30000);
  const t = topups()[0];
  // 승인된 금액 = 줄의 금액 (다르면 승인되지 않는다 — 위 「금액이 다르면 422」). 그 줄의 금액이 정가와 달랐다고 치면
  // (쿠폰 · 할인 결제가 생긴 경우) 환불은 그 줄의 금액으로 센다
  t.amount_krw = 27000;
  // 7일 안 · 미사용 = 결제한 금액 전부
  assert.equal(refundEstimate(t, NOW + DAY), 27000);
  const full = (await (await req('GET', '/credit-topups', 'tok-admin')).json()).data.items[0];
  assert.deepEqual([full.amount_krw, full.refund_estimate_krw], [27000, 27000]);
  // 30일 뒤 · 120 남음 = 120 × (27,000 ÷ 320) × 90 % = 9,112.5 → 9,112원 (원 아래 버림)
  be.state.nowMs = NOW + 30 * DAY;
  t.remaining = 120;
  assert.equal(refundEstimate(t, be.state.nowMs), 9112);
  const r = await post('/admin/credit-topups/refund', 'tok-admin', { id: t.id });
  assert.equal(r.status, 200);
  assert.equal(be.cancels()[0].body.cancelAmount, 9112);
  assert.deepEqual([t.status, t.refund_amount_krw], ['refunded', 9112]);
  // 바꾼 정가표는 이미 산 충전분에 닿지 않는다 — 비율도 산 때의 값
  be.db.credit_topup_packs[1].refund_rate = '0.500';
  assert.equal(refundEstimate({ ...t, status: 'paid', remaining: 120 }, be.state.nowMs), 9112);
});

test('탈퇴한 회원의 환불 신청 — 충전 줄의 회원 칸이 비어도 본사가 결제사 취소로 끝까지 처리한다', async () => {
  const { open } = await buy('tok-other', 30000, OPEN);
  const t = topups()[0];
  be.state.nowMs = NOW + 30 * DAY;
  t.remaining = 120;
  assert.equal(
    (await post('/credit-topups/refund-request', 'tok-other', { id: t.id }, OPEN)).status,
    200
  );
  // 탈퇴 — 계정이 지워지면 줄은 남고 회원 칸만 빈다 (credit_topups.user_id ON DELETE SET NULL, 결제 키는 그대로)
  t.user_id = null;
  delete be.state.users['tok-other'];
  const list = (await (await req('GET', '/admin/credit-topups', 'tok-admin')).json()).data;
  assert.deepEqual(
    list.requested.map((x) => [x.id, x.user_id, x.company_id, x.refund_estimate_krw]),
    [[t.id, null, null, 10125]]
  );
  const r = await post('/admin/credit-topups/refund', 'tok-admin', { id: t.id });
  assert.equal(r.status, 200);
  const c = be.cancels();
  assert.equal(c.length, 1);
  assert.ok(c[0].path.includes(encodeURIComponent(`pk_${open.order_id.slice(-6)}`)));
  assert.deepEqual([c[0].body.cancelAmount, c[0].idempotencyKey], [10125, `topup-refund-${t.id}`]);
  assert.deepEqual([t.status, t.remaining, t.refund_amount_krw], ['refunded', 0, 10125]);
});

test('개인 충전분은 팩토리에 들어간 뒤에도 본인이 환불 신청 · 취소한다 (탈퇴 창), 남은 못 한다', async () => {
  await buy('tok-other', 10000, OPEN);
  await buy('tok-other', 30000, OPEN);
  const [a, b] = topups();
  // 그 뒤 팩토리 직원이 됐다 — 지금 쓰는 통장은 팩토리 것
  be.db.company_members.push({
    company_id: FACTORY,
    user_id: U_OTHER,
    role: 'staff',
    status: 'active',
  });
  const mine = (await (await req('GET', '/credit-topups', 'tok-other', null, OPEN)).json()).data;
  assert.equal(mine.scope, 'company', '내역은 지금 쓰는 통장 것 그대로');
  // 7일 안 · 미사용 → 결제 취소
  assert.equal((await post('/credit-topups/cancel', 'tok-other', { id: a.id }, OPEN)).status, 200);
  assert.equal(a.status, 'cancelled');
  // 7일 지남 → 환불 신청
  be.state.nowMs = NOW + 30 * DAY;
  assert.equal(
    (await post('/credit-topups/refund-request', 'tok-other', { id: b.id }, OPEN)).status,
    200
  );
  assert.ok(b.refund_requested_at);
  // 같은 팩토리의 대표 · 다른 직원은 남의 개인 충전분을 다루지 못한다
  for (const tok of ['tok-owner', 'tok-staff'])
    assert.equal(
      (await post('/credit-topups/refund-request', tok, { id: b.id }, OPEN)).status,
      404
    );
});

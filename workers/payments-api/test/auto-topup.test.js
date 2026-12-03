/**
 * 크레딧 자동충전 (src/auto-topup.js — DB 0095, 2026-12-03 충전 계획 6단계 · 약관 초안 제7조의3).
 *
 * 고정하는 것:
 *   - 설정 — 개인은 본인, 팩토리는 대표만 (직원 403). 카드 등록은 토스 authKey → 결제 키 (응답에 결제 키 없음, 「카드 끝 1234」)
 *   - 켜기는 기준(20 · 40 · 100) · 금액(충전 값) · 동의 · 카드가 다 있어야, 끄기는 그냥
 *   - cron(10분마다): 기준 아래 통장을 등록 카드로 결제 → 충전 · 이번 달 횟수 · 「자동충전」 알림.
 *     3번째 뒤 「멈춤(상한)」 알림 · 결제사가 거절하면 끄고 「멈춤(실패)」 · 대표가 아니면 끄고 「멈춤」
 *   - 결제 결과를 모르면(5xx) ready 로 두고, 15분 뒤 주문번호로 결제사에 물어 맞춘다 (두 번 결제하지 않게)
 *   - 알림 글은 workflow-api 정본(push/messages.js)과 같다
 *   - 하루 cron: 29 ~ 30일 뒤 끝나는 충전분이면 결제한 사람에게 「기간 안내」 (충전마다 한 번)
 * 사람 · 번호는 모두 지어낸 시험 값이다.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createBackend, installFetch, quietConsole, ENV, DAY } from './helpers/fake-backend.js';
import { installTopupDb, kstMonthOf } from './helpers/topup-db.js';
import worker from '../src/worker.js';
import { runAutoTopups, expiringNotices, cardLabel, publicAuto } from '../src/auto-topup.js';
import {
  topupChargedMessage,
  topupAutoStoppedMessage,
  topupExpiringMessage,
  kstDay,
} from '../src/push-outbox.js';
import { buildMessage, isValidMessage } from '../../workflow-api/src/push/messages.js';

const U_ME = '11111111-1111-4111-8111-111111111111';
const U_OWNER = '33333333-3333-4333-8333-333333333333';
const U_STAFF = '44444444-4444-4444-8444-444444444444';
const FACTORY = 'f0000000-0000-4000-8000-0000000000bb';
const NOW = Date.parse('2026-12-03T03:00:00Z');
const OPEN = { ...ENV, TOPUP_OPEN: 'all' };

let be;
let restoreFetch;
let quiet;

beforeEach(() => {
  be = createBackend({ nowMs: NOW });
  restoreFetch = installFetch(be);
  quiet = quietConsole();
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
  be.state.users['tok-me'] = { id: U_ME, email: 'm@example.com' };
  be.state.users['tok-owner'] = { id: U_OWNER, email: 'w@example.com' };
  be.state.users['tok-staff'] = { id: U_STAFF, email: 's@example.com' };
  be.state.issueResult = {
    billingKey: 'bk_new',
    cardNumber: '43301234****1234',
    cardCompany: '신한',
  };
  installTopupDb(be);
});
afterEach(() => {
  restoreFetch();
  quiet.restore();
});

const req = (method, path, token, body) =>
  worker.fetch(
    new Request(`https://payments.example${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body || {}) }),
    }),
    OPEN,
    {}
  );
const outbox = () =>
  be.calls.rest
    .filter((c) => c.method === 'POST' && c.path === 'notification_outbox')
    .flatMap((c) => c.body);
const settings = () => be.db.credit_auto_topups;

/** 카드 등록 → 켜기 */
async function turnOn(token = 'tok-me', userId = U_ME, extra = {}) {
  const card = await req('POST', '/credit-topups/auto/card', token, {
    auth_key: 'ak_1',
    customer_key: `dadam-${userId}`,
  });
  assert.equal(card.status, 200, JSON.stringify(await card.clone().json()));
  const on = await req('POST', '/credit-topups/auto', token, {
    enabled: true,
    threshold: 40,
    amount_krw: 30000,
    agreed: true,
    ...extra,
  });
  return on;
}

test('설정 — 처음에는 없음(꺼짐), 카드 등록 → 「카드 끝 1234」 · 응답에 결제 키 없음 · 고객 키는 dadam-<나>', async () => {
  const first = (await (await req('GET', '/credit-topups/auto', 'tok-me')).json()).data;
  assert.deepEqual(
    [first.scope, first.can_set, first.setting, first.customer_key],
    ['personal', true, null, `dadam-${U_ME}`]
  );
  assert.deepEqual([first.thresholds, first.month_limit], [[20, 40, 100], 3]);
  const res = await req('POST', '/credit-topups/auto/card', 'tok-me', {
    auth_key: 'ak_1',
    customer_key: `dadam-${U_ME}`,
  });
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual(
    [body.data.setting.enabled, body.data.setting.card_label, body.data.setting.has_card],
    [false, '카드 끝 1234', true]
  );
  assert.ok(!JSON.stringify(body).includes('bk_new'));
  assert.equal(settings()[0].billing_key, 'bk_new');
  // 남의 고객 키로는 등록하지 않는다
  const bad = await req('POST', '/credit-topups/auto/card', 'tok-me', {
    auth_key: 'ak_1',
    customer_key: `dadam-${U_OWNER}`,
  });
  assert.equal(bad.status, 422);
});

test('켜기 — 기준 · 금액 · 동의 · 카드가 다 있어야, 끄기는 그냥', async () => {
  // 카드 없이
  const noCard = await req('POST', '/credit-topups/auto', 'tok-me', {
    enabled: true,
    threshold: 40,
    amount_krw: 30000,
    agreed: true,
  });
  assert.equal((await noCard.json()).code, 'no_card');
  await req('POST', '/credit-topups/auto/card', 'tok-me', {
    auth_key: 'ak_1',
    customer_key: `dadam-${U_ME}`,
  });
  for (const [body, code] of [
    [{ enabled: true, threshold: 30, amount_krw: 30000, agreed: true }, 'bad_threshold'],
    [{ enabled: true, threshold: 40, amount_krw: 20000, agreed: true }, 'unknown_pack'],
    [{ enabled: true, threshold: 40, amount_krw: 30000 }, 'agree_required'],
  ]) {
    const r = await req('POST', '/credit-topups/auto', 'tok-me', body);
    assert.equal((await r.json()).code, code);
  }
  assert.equal(settings()[0].enabled, false);
  const on = (
    await (
      await req('POST', '/credit-topups/auto', 'tok-me', {
        enabled: true,
        threshold: 40,
        amount_krw: 30000,
        agreed: true,
      })
    ).json()
  ).data;
  assert.deepEqual(
    [on.setting.enabled, on.setting.threshold, on.setting.amount_krw, on.setting.month_limit],
    [true, 40, 30000, 3]
  );
  assert.ok(settings()[0].agreed_at);
  const off = (
    await (await req('POST', '/credit-topups/auto', 'tok-me', { enabled: false })).json()
  ).data;
  assert.equal(off.setting.enabled, false);
});

test('팩토리 — 대표만 설정 (직원은 can_set false · 403), 팩토리 통장 줄', async () => {
  const staff = (await (await req('GET', '/credit-topups/auto', 'tok-staff')).json()).data;
  assert.deepEqual([staff.scope, staff.can_set], ['company', false]);
  assert.equal(
    (
      await req('POST', '/credit-topups/auto/card', 'tok-staff', {
        auth_key: 'a',
        customer_key: `dadam-${U_STAFF}`,
      })
    ).status,
    403
  );
  assert.equal((await turnOn('tok-owner', U_OWNER)).status, 200);
  assert.deepEqual([settings()[0].company_id, settings()[0].user_id], [FACTORY, U_OWNER]);
});

test('cron — 기준 아래면 등록 카드로 결제(멱등키 = 주문번호) → 충전 · 이번 달 1번 · 「자동충전」 알림, 기준 위면 그대로', async () => {
  await turnOn();
  be.state.walletTotals[U_ME] = 50; // 40 보다 많다
  assert.deepEqual(await runAutoTopups(ENV, NOW), { charged: 0, stopped: 0, reconciled: 0 });
  assert.equal(be.charges().length, 0);
  be.state.walletTotals[U_ME] = 10;
  const out = await runAutoTopups(ENV, NOW);
  assert.equal(out.charged, 1);
  const charge = be.charges()[0];
  assert.equal(charge.path, '/v1/billing/bk_new');
  assert.deepEqual(
    [charge.body.amount, charge.body.customerKey, charge.idempotencyKey],
    [30000, `dadam-${U_ME}`, charge.body.orderId]
  );
  const t = be.db.credit_topups[0];
  assert.deepEqual(
    [t.status, t.auto, t.remaining, t.user_id, t.company_id],
    ['paid', true, 320, U_ME, null]
  );
  assert.deepEqual([settings()[0].month_key, settings()[0].month_count], [kstMonthOf(NOW), 1]);
  const sent = outbox();
  assert.deepEqual(
    sent.map((r) => [r.kind, r.company_id, r.user_id]),
    [['topup_charged', null, U_ME]]
  );
  assert.equal(sent[0].body, topupChargedMessage(40, 1).body);
});

test('한 달 3번 — 3번째 뒤 「멈춤(상한)」 알림 (켜 둔 채 — 다음 달에 다시), 그달에는 더 결제하지 않는다', async () => {
  await turnOn();
  be.state.walletTotals[U_ME] = 0;
  for (let i = 0; i < 3; i += 1) {
    be.state.nowMs = NOW + i * 20 * 60 * 1000;
    await runAutoTopups(ENV, be.state.nowMs);
  }
  assert.equal(be.charges().length, 3);
  assert.deepEqual(
    [settings()[0].month_count, settings()[0].enabled, settings()[0].stopped_reason],
    [3, true, 'limit']
  );
  assert.deepEqual(
    outbox().map((r) => r.kind),
    ['topup_charged', 'topup_charged', 'topup_charged', 'topup_auto_stopped']
  );
  assert.equal(outbox()[3].body, topupAutoStoppedMessage('limit').body);
  be.state.nowMs = NOW + 90 * 60 * 1000;
  await runAutoTopups(ENV, be.state.nowMs);
  assert.equal(be.charges().length, 3);
});

test('결제사가 거절하면 — 충전 줄 failed · 자동충전 끔 · 「멈춤(실패)」 알림', async () => {
  await turnOn();
  be.state.walletTotals[U_ME] = 0;
  be.state.chargeQueue.push({ status: 400, code: 'REJECT_CARD_COMPANY', message: '한도 초과' });
  const out = await runAutoTopups(ENV, NOW);
  assert.equal(out.stopped, 1);
  assert.equal(be.db.credit_topups[0].status, 'failed');
  assert.deepEqual(
    [settings()[0].enabled, settings()[0].stopped_reason, settings()[0].last_error],
    [false, 'failed', 'REJECT_CARD_COMPANY']
  );
  assert.equal(outbox()[0].body, topupAutoStoppedMessage('failed').body);
  // 꺼졌으니 다음에는 결제하지 않는다
  be.state.nowMs = NOW + 30 * 60 * 1000;
  await runAutoTopups(ENV, be.state.nowMs);
  assert.equal(be.charges().length, 1);
});

test('결과를 모르면(5xx) ready 로 두고 15분 동안 그 통장은 빠진다 → 그 뒤 결제사에 물어 맞춘다 (두 번 결제하지 않는다)', async () => {
  await turnOn();
  be.state.walletTotals[U_ME] = 0;
  // 결제사에서는 결제됐는데 응답이 5xx 로 끊겼다
  be.state.chargeQueue.push(async (body) => {
    be.state.ordersById[body.orderId] = {
      paymentKey: `pk_${body.orderId}`,
      orderId: body.orderId,
      status: 'DONE',
      totalAmount: body.amount,
      method: '카드',
    };
    return { status: 503, code: 'PROVIDER_ERROR', message: 'down' };
  });
  await runAutoTopups(ENV, NOW);
  assert.equal(be.db.credit_topups[0].status, 'ready');
  be.state.nowMs = NOW + 10 * 60 * 1000;
  await runAutoTopups(ENV, be.state.nowMs);
  assert.equal(be.charges().length, 1, '15분 안에는 다시 결제하지 않는다');
  be.state.nowMs = NOW + 16 * 60 * 1000;
  be.state.walletTotals[U_ME] = 320; // 맞추고 나면 기준 위
  const out = await runAutoTopups(ENV, be.state.nowMs);
  assert.equal(out.reconciled, 1);
  assert.equal(be.charges().length, 1);
  assert.deepEqual([be.db.credit_topups[0].status, settings()[0].month_count], ['paid', 1]);
});

test('팩토리 대표가 아니게 되면 — 끄고 「멈춤」 알림', async () => {
  await turnOn('tok-owner', U_OWNER);
  be.db.company_members.find((m) => m.user_id === U_OWNER).role = 'staff';
  be.state.walletTotals[FACTORY] = 0;
  const out = await runAutoTopups(ENV, NOW);
  assert.equal(out.stopped, 1);
  assert.deepEqual([settings()[0].enabled, settings()[0].stopped_reason], [false, 'not_owner']);
  assert.equal(be.charges().length, 0);
});

test('하루 cron — 29 ~ 30일 뒤 끝나는 충전분만 결제한 사람에게 「기간 안내」 (충전마다 한 번)', async () => {
  be.db.credit_topups.push(
    {
      id: 'a1',
      user_id: U_ME,
      status: 'paid',
      remaining: 10,
      expires_at: new Date(NOW + 29.5 * DAY).toISOString(),
    },
    {
      id: 'a2',
      user_id: U_ME,
      status: 'paid',
      remaining: 10,
      expires_at: new Date(NOW + 31 * DAY).toISOString(),
    },
    {
      id: 'a3',
      user_id: U_ME,
      status: 'paid',
      remaining: 0,
      expires_at: new Date(NOW + 29.5 * DAY).toISOString(),
    }
  );
  assert.equal(await expiringNotices(ENV, NOW), 1);
  const sent = outbox();
  assert.deepEqual(
    sent.map((r) => [r.kind, r.user_id, r.company_id, r.dedupe_key]),
    [['topup_expiring', U_ME, null, `topup_expiring:a1:${U_ME}`]]
  );
  assert.equal(
    sent[0].body,
    topupExpiringMessage(10, kstDay(new Date(NOW + 29.5 * DAY).toISOString())).body
  );
  assert.match(
    sent[0].body,
    /^충전 크레딧 10 이 30일 뒤\(2027\. 1\. 2\.\) 쓸 수 있는 기간이 끝납니다\.$/
  );
  // worker.scheduled — 10분 cron 은 자동충전만, 하루 cron 은 기간 안내도
  const waits = [];
  await worker.scheduled({ scheduledTime: NOW, cron: '*/10 * * * *' }, ENV, {
    waitUntil: (p) => waits.push(p),
  });
  assert.equal(waits.length, 1);
});

test('알림 글은 workflow-api 의 정본(push/messages.js)과 같다', () => {
  for (const t of [20, 40, 100])
    for (const n of [1, 2, 3])
      assert.deepEqual(
        topupChargedMessage(t, n),
        buildMessage('topup_charged', { threshold: t, count: n })
      );
  for (const r of ['limit', 'failed', 'not_owner'])
    assert.deepEqual(topupAutoStoppedMessage(r), buildMessage('topup_auto_stopped', { reason: r }));
  assert.deepEqual(
    topupExpiringMessage(1200, '2031. 12. 2.'),
    buildMessage('topup_expiring', { credits: 1200, endsOn: '2031. 12. 2.' })
  );
  assert.equal(kstDay('2031-12-01T15:30:00Z'), '2031. 12. 2.');
  for (const m of [
    topupChargedMessage(100, 3),
    topupAutoStoppedMessage('limit'),
    topupExpiringMessage(5, '2031. 1. 9.'),
  ])
    assert.equal(isValidMessage(m), true);
});

test('cardLabel · publicAuto — 끝 네 자리, 이번 달이 아니면 횟수 0, 결제 키 없음', () => {
  assert.equal(cardLabel({ cardNumber: '43301234****1234' }), '카드 끝 1234');
  assert.equal(cardLabel({ card: { number: '4330****' } }), '등록한 카드');
  const p = publicAuto(
    {
      enabled: true,
      threshold: 20,
      amount_krw: 10000,
      card_label: '카드 끝 1',
      month_key: '2026-11',
      month_count: 3,
      billing_key: 'x',
    },
    NOW
  );
  assert.equal(p.month_count, 0);
  assert.ok(!('billing_key' in p));
});

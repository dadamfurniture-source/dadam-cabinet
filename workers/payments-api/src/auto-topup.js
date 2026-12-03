/**
 * 크레딧 자동충전 (2026-12-03 대표님 「다음 단계 진행」 — 충전 계획 6단계 · DB 0095 · 약관 초안 제7조의3).
 *
 *   GET  /credit-topups/auto        내 자동충전 설정 (켜 둘 수 있는지 · 기준 · 금액 · 카드 이름 · 이번 달 횟수)
 *   POST /credit-topups/auto/card   카드 등록 { auth_key, customer_key } — 토스 카드 등록창이 돌려준 authKey → 결제 키
 *   POST /credit-topups/auto        켜기 { enabled: true, threshold, amount_krw, agreed: true } · 끄기 { enabled: false }
 *   cron (10분마다)                  기준 아래 통장 결제 (runAutoTopups) — 결제 · 충전은 topup.js 와 같은 DB 함수
 *   cron (하루 한 번)                충전 크레딧이 30일 뒤 끝나면 알림 (expiringNotices — 약관 제7조의2 3호)
 *
 * 지키는 것 (약관 초안 제7조의3)
 *   - 처음에는 꺼져 있다 · 고객이 켠다 · 켤 때 기준과 금액을 고르고 동의(agreed) — 기준 · 금액을 바꾸면 다시 동의
 *   - 한 달(한국 달) 3번까지 — 3번째 결제 뒤 「멈춤」 알림, 그달에는 DB auto_topup_due 가 빼 준다
 *   - 결제할 때마다 알림 · 결제사가 거절하면 끄고 알림 · 팩토리 대표가 아니게 되면 끄고 알림
 *   - 팩토리 통장은 그 팩토리 대표만 설정한다. 카드 결제 키는 응답에 싣지 않는다
 *   - 결제 응답이 끊긴 자동충전(15분 넘게 ready)은 주문번호로 결제사에 물어 맞춘다 — 새로 결제하기 전에 (두 번 결제 막기)
 */

import { chargeBillingKey, issueBillingKey, getPaymentByOrderId, TossError } from './toss.js';
import { DbError, rpc, selectOne, selectMany, insertOne, updateById } from './supabase.js';
import { TopupError, TOPUP_PREFIX, walletOf, applyTopupPayment } from './topup.js';
import {
  notifyPerson,
  topupChargedMessage,
  topupAutoStoppedMessage,
  topupExpiringMessage,
  kstDay,
  TOPUP_AUTO_LIMIT,
} from './push-outbox.js';

export const AUTO_MONTH_LIMIT = TOPUP_AUTO_LIMIT; // 3
export const AUTO_THRESHOLDS = Object.freeze([20, 40, 100]);
const DAY = 86_400_000;
const STALE_MS = 15 * 60 * 1000;
const PUBLIC_COLUMNS =
  'id,user_id,company_id,enabled,threshold,amount_krw,card_label,agreed_at,month_key,month_count,last_charged_at,stopped_reason,created_at,updated_at';

/** 한국 달 'YYYY-MM' */
export function kstMonth(nowMs = Date.now()) {
  return new Date(nowMs + 9 * 3600 * 1000).toISOString().slice(0, 7);
}

/** 화면에 내보내는 설정 — 결제 키 · 고객 키 · 오류 글 없이. 이번 달이 아니면 횟수 0 */
export function publicAuto(row, nowMs = Date.now()) {
  if (!row) return null;
  return {
    enabled: row.enabled === true,
    threshold: row.threshold ?? null,
    amount_krw: row.amount_krw ?? null,
    card_label: row.card_label || null,
    has_card: !!row.card_label,
    month_count: row.month_key === kstMonth(nowMs) ? Number(row.month_count) || 0 : 0,
    month_limit: AUTO_MONTH_LIMIT,
    last_charged_at: row.last_charged_at || null,
    stopped_reason: row.stopped_reason || null,
  };
}

/** 그 통장의 설정 줄 (결제 키까지 — 서버 안에서만) */
async function settingOf(env, user, w) {
  const query = { select: `${PUBLIC_COLUMNS},billing_key` };
  if (w.company_id) query.company_id = `eq.${w.company_id}`;
  else Object.assign(query, { company_id: 'is.null', user_id: `eq.${user.id}` });
  return selectOne(env, 'credit_auto_topups', query);
}

/** 설정할 수 있는 사람인가 — 개인은 본인, 팩토리는 대표 */
async function ownerWallet(env, user) {
  const w = await walletOf(env, user);
  if (w.scope === 'company' && !w.owner) {
    throw new TopupError(403, 'not_owner', '팩토리 자동충전은 팩토리 대표만 설정할 수 있습니다.');
  }
  return w;
}

/** 카드 이름 — 「카드 끝 1234」 (토스가 가린 번호의 끝 네 자리. 숫자가 아니면 「등록한 카드」) */
export function cardLabel(issued) {
  const num = String((issued && (issued.cardNumber || (issued.card && issued.card.number))) || '');
  const tail = num.replace(/[^0-9*]/g, '').slice(-4);
  return /^\d{4}$/.test(tail) ? `카드 끝 ${tail}` : '등록한 카드';
}

/** GET /credit-topups/auto */
export async function getAuto(env, user, nowMs = Date.now()) {
  const w = await walletOf(env, user);
  if (w.scope === 'company' && !w.owner) return { scope: w.scope, can_set: false, setting: null };
  // 기준 크레딧 · 한 달 상한도 여기서 준다 — 화면 파일에 숫자를 적지 않는다
  const row = await settingOf(env, user, w);
  return {
    scope: w.scope,
    can_set: true,
    customer_key: `dadam-${user.id}`,
    client_key: env.TOSS_CLIENT_KEY || '', // 카드 등록창(requestBillingAuth)용 — 공개 키
    thresholds: [...AUTO_THRESHOLDS],
    month_limit: AUTO_MONTH_LIMIT,
    setting: publicAuto(row, nowMs),
  };
}

/** POST /credit-topups/auto/card */
export async function saveCard(env, { user, body }, nowMs = Date.now()) {
  const w = await ownerWallet(env, user);
  const b = body || {};
  const authKey = typeof b.auth_key === 'string' ? b.auth_key : '';
  const customerKey = `dadam-${user.id}`;
  if (!authKey || authKey.length > 300 || b.customer_key !== customerKey) {
    throw new TopupError(422, 'invalid', '카드 등록 정보가 올바르지 않습니다. 다시 등록해 주세요.');
  }
  const issued = await issueBillingKey(env, { authKey, customerKey });
  if (!issued || !issued.billingKey)
    throw new TopupError(502, 'no_billing_key', '카드를 등록하지 못했습니다. 다시 시도해 주세요.');
  const patch = {
    billing_key: issued.billingKey,
    customer_key: customerKey,
    card_label: cardLabel(issued),
    stopped_reason: null,
    last_error: null,
    updated_at: new Date(nowMs).toISOString(),
  };
  const row = await settingOf(env, user, w);
  if (row) await updateById(env, 'credit_auto_topups', row.id, patch);
  else
    await insertOne(env, 'credit_auto_topups', {
      user_id: user.id,
      company_id: w.company_id,
      enabled: false,
      ...patch,
    });
  return getAuto(env, user, nowMs);
}

/** POST /credit-topups/auto */
export async function saveAuto(env, { user, body }, nowMs = Date.now()) {
  const w = await ownerWallet(env, user);
  const b = body || {};
  const row = await settingOf(env, user, w);
  const now = new Date(nowMs).toISOString();
  if (b.enabled !== true) {
    if (row && row.enabled)
      await updateById(env, 'credit_auto_topups', row.id, { enabled: false, updated_at: now });
    return getAuto(env, user, nowMs);
  }
  const threshold = Number(b.threshold);
  const amount = Number(b.amount_krw);
  if (!AUTO_THRESHOLDS.includes(threshold))
    throw new TopupError(422, 'bad_threshold', '자동충전 기준을 골라 주세요.');
  const pack = await selectOne(env, 'credit_topup_packs', {
    amount_krw: `eq.${amount}`,
    active: 'eq.true',
    select: 'amount_krw',
  });
  if (!pack) throw new TopupError(422, 'unknown_pack', '자동충전 금액을 골라 주세요.');
  // 켤 때 · 기준이나 금액을 바꿀 때마다 한 화면에서 동의 (약관 초안 제7조의3 2 · 5호)
  if (b.agreed !== true)
    throw new TopupError(422, 'agree_required', '자동충전 내용을 확인하고 동의해 주세요.');
  if (!row || !row.billing_key)
    throw new TopupError(409, 'no_card', '자동충전에 쓸 카드를 먼저 등록해 주세요.');
  await updateById(env, 'credit_auto_topups', row.id, {
    enabled: true,
    threshold,
    amount_krw: amount,
    agreed_at: now,
    stopped_reason: null,
    last_error: null,
    updated_at: now,
  });
  return getAuto(env, user, nowMs);
}

/** 끄고 알림 — reason limit · failed · not_owner. limit 은 끄지 않는다 (다음 달에 다시 돈다) */
async function stop(env, row, reason, error, nowMs) {
  const patch = { stopped_reason: reason, updated_at: new Date(nowMs).toISOString() };
  if (reason !== 'limit') patch.enabled = false;
  if (error) patch.last_error = String(error).slice(0, 200);
  await updateById(env, 'credit_auto_topups', row.id, patch);
  await notifyPerson(env, {
    userId: row.user_id,
    kind: 'topup_auto_stopped',
    refId: row.id,
    dedupe: `${row.id}:${reason}:${kstMonth(nowMs)}${reason === 'limit' ? '' : `:${nowMs}`}`,
    message: topupAutoStoppedMessage(reason),
  });
}

/** 결제가 끝난 자동충전 하나를 설정 · 알림에 반영한다 */
async function counted(env, settingId, orderId, nowMs) {
  const row = await selectOne(env, 'credit_auto_topups', {
    id: `eq.${settingId}`,
    select: PUBLIC_COLUMNS,
  });
  if (!row) return;
  const month = kstMonth(nowMs);
  const count = (row.month_key === month ? Number(row.month_count) || 0 : 0) + 1;
  await updateById(env, 'credit_auto_topups', row.id, {
    month_key: month,
    month_count: Math.min(count, AUTO_MONTH_LIMIT),
    last_charged_at: new Date(nowMs).toISOString(),
    updated_at: new Date(nowMs).toISOString(),
  });
  await notifyPerson(env, {
    userId: row.user_id,
    kind: 'topup_charged',
    refId: row.id,
    dedupe: orderId,
    message: topupChargedMessage(row.threshold, Math.min(count, AUTO_MONTH_LIMIT)),
  });
  if (count >= AUTO_MONTH_LIMIT) await stop(env, row, 'limit', null, nowMs);
}

/** 그 자동충전 줄의 설정 (통장으로 찾는다) */
function settingForTopup(env, t) {
  const query = { select: PUBLIC_COLUMNS };
  if (t.company_id) query.company_id = `eq.${t.company_id}`;
  else Object.assign(query, { company_id: 'is.null', user_id: `eq.${t.user_id}` });
  return selectOne(env, 'credit_auto_topups', query);
}

/** 결제 응답이 끊긴 자동충전 — 15분 넘게 ready 면 주문번호로 결제사에 묻는다 */
async function reconcileStale(env, nowMs) {
  const stale =
    (await selectMany(env, 'credit_topups', {
      auto: 'eq.true',
      status: 'eq.ready',
      created_at: `lt.${new Date(nowMs - STALE_MS).toISOString()}`,
      select:
        'id,order_id,user_id,company_id,amount_krw,credits,refund_rate,remaining,status,auto,paid_at,expires_at,created_at',
      order: 'created_at.asc',
      limit: '20',
    })) || [];
  let fixed = 0;
  for (const t of stale) {
    try {
      const payment = await getPaymentByOrderId(env, t.order_id);
      const after = await applyTopupPayment(env, t, payment);
      if (after && after.status === 'paid') {
        const s = await settingForTopup(env, t);
        if (s) await counted(env, s.id, t.order_id, nowMs);
      }
      fixed += 1;
    } catch (e) {
      if (e instanceof TossError && e.statusCode === 404) {
        await rpc(env, 'topup_mark_failed', { p_order_id: t.order_id }); // 결제사에 없다 = 결제되지 않았다
        fixed += 1;
      } else {
        console.warn(
          '[auto-topup] reconcile:',
          t.id,
          e && e.message ? e.message.slice(0, 120) : 'error'
        );
      }
    }
  }
  return fixed;
}

/** cron (10분마다) — 기준 아래 통장을 결제한다. 돌려주는 것: { charged, stopped, reconciled } */
export async function runAutoTopups(env, nowMs = Date.now()) {
  const out = { charged: 0, stopped: 0, reconciled: 0 };
  out.reconciled = await reconcileStale(env, nowMs);
  const due = (await rpc(env, 'auto_topup_due', { p_limit: 20 })) || [];
  for (const row of due) {
    const orderId = `${TOPUP_PREFIX}${crypto.randomUUID().replace(/-/g, '')}`;
    let opened;
    try {
      opened =
        (await rpc(env, 'topup_open', {
          p_user: row.user_id,
          p_company: row.company_id,
          p_amount: row.amount_krw,
          p_order_id: orderId,
          p_auto: true,
        })) || [];
      opened = Array.isArray(opened) ? opened[0] : opened;
    } catch (e) {
      const msg = e instanceof DbError ? e.message : '';
      if (msg.includes('not_owner')) {
        await stop(env, row, 'not_owner', 'not_owner', nowMs);
        out.stopped += 1;
      } else if (msg.includes('unknown_pack')) {
        await stop(env, row, 'failed', 'unknown_pack', nowMs);
        out.stopped += 1;
      } else {
        console.warn('[auto-topup] open:', row.id, msg.slice(0, 120));
      }
      continue;
    }
    if (!opened || !opened.id) continue;
    let payment;
    try {
      payment = await chargeBillingKey(env, {
        billingKey: row.billing_key,
        customerKey: row.customer_key,
        amount: opened.amount_krw,
        orderId,
        orderName: `SEGAN 크레딧 자동충전 ${Number(opened.credits).toLocaleString('ko-KR')}`,
        idempotencyKey: orderId,
      });
    } catch (e) {
      if (e instanceof TossError && e.statusCode < 500) {
        await rpc(env, 'topup_mark_failed', { p_order_id: orderId });
        await stop(env, row, 'failed', e.code || 'charge_failed', nowMs);
        out.stopped += 1;
      } else {
        // 결과를 모른다 — ready 로 남겨 두면 15분 동안 이 통장은 빠지고, 그 뒤 reconcileStale 이 결제사에 묻는다
        console.warn(
          '[auto-topup] charge unknown:',
          row.id,
          e && e.message ? e.message.slice(0, 120) : 'error'
        );
      }
      continue;
    }
    const t = await selectOne(env, 'credit_topups', {
      order_id: `eq.${orderId}`,
      select:
        'id,order_id,user_id,company_id,amount_krw,credits,refund_rate,remaining,status,auto,paid_at,expires_at,created_at',
    });
    const after = await applyTopupPayment(env, t, payment);
    if (after && after.status === 'paid') {
      await counted(env, row.id, orderId, nowMs);
      out.charged += 1;
    }
  }
  if (out.charged || out.stopped || out.reconciled)
    console.log(`[auto-topup] ${JSON.stringify(out)}`);
  return out;
}

/** cron (하루 한 번) — 29 ~ 30일 뒤 끝나는 충전분이 있으면 결제한 사람에게 알림 (충전마다 한 번) */
export async function expiringNotices(env, nowMs = Date.now()) {
  const from = nowMs + 29 * DAY;
  const to = nowMs + 30 * DAY;
  const rows =
    (await selectMany(env, 'credit_topups', {
      status: 'eq.paid',
      remaining: 'gt.0',
      expires_at: `gte.${new Date(from).toISOString()}`,
      select: 'id,user_id,remaining,expires_at',
      order: 'expires_at.asc',
      limit: '500',
    })) || [];
  let n = 0;
  for (const t of rows) {
    if (Date.parse(t.expires_at) >= to) break;
    if (!t.user_id) continue;
    n += await notifyPerson(env, {
      userId: t.user_id,
      kind: 'topup_expiring',
      refId: t.id,
      dedupe: t.id,
      message: topupExpiringMessage(t.remaining, kstDay(t.expires_at)),
    });
  }
  return n;
}

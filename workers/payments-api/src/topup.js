/**
 * 크레딧 충전 (2026-12-03 대표님 「진행」 — 충전 계획 3단계 · DB 0093 · 약관 초안 제7조의2).
 *
 *   GET  /credit-topups/packs    충전 값 (공개 — 구독 화면이 금액을 그린다)
 *   GET  /credit-topups          내 충전 내역 (인증) — 개인 충전분, 팩토리 구성원이면 팩토리 충전분
 *   POST /credit-topups/checkout 결제창 열기 { amount_krw, agreed: true } → 토스 결제창에 넣을 값
 *   POST /credit-topups/confirm  결제창이 돌아오면 { paymentKey, orderId, amount } → 토스 승인 → 크레딧 채움
 *   POST /credit-topups/cancel   7일 안 · 하나도 안 쓴 충전분 전액 취소 { id }
 *   POST /credit-topups/refund-request  그 밖의 충전분 환불 신청 { id } — 남은 크레딧 × 한 개 값 × 90 · 95 % (본사가 처리)
 *   GET  /admin/credit-topups           (관리자) 환불 신청 · 최근 충전
 *   POST /admin/credit-topups/refund    (관리자) 환불 { id, amount_krw?, manual?, note? } — 결제사 부분 취소 → DB 적기
 *   웹훅 (worker.js handleWebhook) — 조회 API 로 다시 확인한 결제로 applyTopupPayment
 *   cron (하루 한 번) — 쓸 수 있는 기간(5년)이 끝난 충전분 닫기 (topup_expire)
 *
 * 지키는 것
 *   - 금액 · 크레딧은 DB 충전 값 표에서만 정한다 (topup_open). 화면이 보낸 금액은 믿지 않는다
 *   - 크레딧은 DB 함수만 채운다 (topup_mark_paid — 같은 주문은 한 번만). 승인 응답 · 웹훅이 겹쳐도 한 번
 *   - 같은 주문의 승인이 겹쳐 결제사가 「처리 중 · 이미 처리됨」으로 답하면 실패로 적지 않는다 (모름 — 줄은 ready 로 둔다).
 *     먼저 온 승인이나 웹훅이 채운다. failed 로 적으면 topup_mark_paid 가 not_ready 로 막아 결제만 되고 크레딧이 안 찬다
 *   - 팩토리(업체) 충전은 대표만 — 서버가 보고 DB 함수가 한 번 더 본다
 *   - 결제 키는 응답에 싣지 않는다
 *   - 열기 전(5단계 「고객에게 열기」 전)에는 관리자만 쓴다 — env.TOPUP_OPEN = 'all' 이면 누구나
 *   - 카드 · 간편결제만 (결제창에서 고른다 — 가상계좌 · 계좌이체는 화면이 띄우지 않는다)
 *
 * 환불 신청 · 본사 처리 (2026-12-03 5단계, 약관 초안 제7조의2 6 ~ 8호)
 *   고객이 신청하면 refund_requested_at 만 적는다 (크레딧은 그대로 쓸 수 있다 — 처리할 때 남은 양으로 다시 센다).
 *   본사가 처리할 때: 금액 = DB topup_refund_quote (그때의 남은 양), 서비스가 안내와 다르게 제공된 때는 결제 금액까지 줄 수 있다.
 *   결제사 부분 취소(멱등키 topup-refund-<id>) → topup_record_refund. 카드를 취소할 수 없으면(오래됨 등) 본사가 연락해 돌려주고
 *   manual: true 로 적기만 한다 (계좌 번호를 앱에 받지 않는다 — 2026-12-03 대표님 「추천 진행」).
 *   기간이 끝나기 30일 전 알림은 아직 없다 — 첫 충전분이 끝나는 날(5년 뒤) 전에 만든다.
 */

import { confirmPayment, cancelPayment, getPaymentByOrderId, TossError } from './toss.js';
import { DbError, rpc, selectOne, selectMany, updateById } from './supabase.js';
import { readMembership } from './company.js';

/** 토스에 보내는 주문 번호 머리 — 웹훅이 구독 · 수주 결제와 가른다 */
export const TOPUP_PREFIX = 'dadamtopup-';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WEEK_MS = 7 * 24 * 3600 * 1000;
/**
 * 승인 오류 가운데 「결제되지 않았다」고 할 수 없는 것 — 실패로 적지 않는다.
 *   IDEMPOTENT_REQUEST_PROCESSING  같은 멱등키(confirm-orderId)의 앞 승인이 아직 처리 중 (승인이 겹쳐 두 번 왔다)
 *   ALREADY_PROCESSED_PAYMENT · DUPLICATED_ORDER_ID  이 결제 · 주문번호는 이미 승인됐다
 */
const CONFIRM_UNSURE = new Set([
  'IDEMPOTENT_REQUEST_PROCESSING',
  'ALREADY_PROCESSED_PAYMENT',
  'DUPLICATED_ORDER_ID',
]);
/** 화면에 내보내는 칸 — 결제 키 · 메모는 싣지 않는다 */
const TOPUP_COLUMNS =
  'id,order_id,user_id,company_id,amount_krw,credits,refund_rate,remaining,status,auto,method,paid_at,expires_at,refund_requested_at,refund_amount_krw,refunded_at,created_at';

export class TopupError extends Error {
  constructor(statusCode, code, message, extra = {}) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.extra = extra;
  }
}

/** 고객에게 열었나 — 열기 전에는 관리자만 (worker.js 가 verifyAdmin 으로 본다) */
export function topupOpen(env) {
  return String((env && env.TOPUP_OPEN) || '').trim() === 'all';
}

/** DB 함수의 RAISE EXCEPTION 이름 → 화면에 보일 오류 */
const RAISED = {
  unknown_pack: [422, '없는 충전 금액입니다.'],
  not_owner: [403, '팩토리 충전은 팩토리 대표만 할 수 있습니다.'],
  bad_request: [422, '충전 정보가 올바르지 않습니다.'],
  amount_mismatch: [422, '결제 금액이 충전 금액과 다릅니다. 다시 결제해 주세요.'],
  not_ready: [409, '이미 처리된 충전입니다.'],
  not_refundable: [409, '취소할 수 있는 충전분이 없습니다.'],
  unknown_order: [404, '충전을 찾을 수 없습니다.'],
};

/** DB 함수 호출 — 아는 RAISE 는 TopupError 로 */
async function call(env, fn, args) {
  try {
    return await rpc(env, fn, args);
  } catch (e) {
    if (e instanceof DbError) {
      const name = Object.keys(RAISED).find(
        (k) => e.message.includes(`"${k}"`) || e.message.includes(` ${k}`)
      );
      if (name) throw new TopupError(RAISED[name][0], name, RAISED[name][1]);
    }
    throw e;
  }
}

const first = (r) => (Array.isArray(r) ? r[0] : r);

/** 이 사람이 쓰는 통장 — 협력업체 · 다담 공장 active 구성원이면 팩토리 통장 (consume_credit 과 같은 고르기) */
export async function walletOf(env, user) {
  const m = await readMembership(env, user.id);
  if (m && m.company && ['partner', 'hq'].includes(m.company.kind)) {
    return { scope: 'company', company_id: m.company.id, owner: m.role === 'owner' };
  }
  return { scope: 'personal', company_id: null, owner: true };
}

/** 7일 안 · 하나도 안 썼나 (DB topup_refund_quote 와 같은 규칙 — 취소할 때 DB 가 다시 본다) */
export function cancellable(row, nowMs = Date.now()) {
  return (
    !!row &&
    row.status === 'paid' &&
    Number(row.remaining) === Number(row.credits) &&
    Date.parse(row.paid_at) > nowMs - WEEK_MS
  );
}

export function publicTopup(row, nowMs = Date.now()) {
  if (!row) return null;
  return {
    id: row.id,
    amount_krw: row.amount_krw,
    credits: row.credits,
    remaining: row.remaining,
    status: row.status,
    auto: row.auto === true,
    method: row.method || null,
    paid_at: row.paid_at || null,
    expires_at: row.expires_at || null,
    refund_amount_krw: row.refund_amount_krw ?? null,
    refunded_at: row.refunded_at || null,
    refund_requested_at: row.refund_requested_at || null,
    created_at: row.created_at,
    cancellable: cancellable(row, nowMs),
    refund_estimate_krw: refundEstimate(row, nowMs),
  };
}

/** 지금 환불을 받으면 얼마인가 (DB topup_refund_quote 와 같은 셈 — 처리할 때 DB 가 다시 센다). 받을 것이 없으면 0 */
export function refundEstimate(row, nowMs = Date.now()) {
  if (!row || row.status !== 'paid' || !(Number(row.remaining) > 0)) return 0;
  if (cancellable(row, nowMs)) return Number(row.amount_krw);
  const rate = Number(row.refund_rate);
  if (!(rate > 0)) return 0;
  return Math.floor(
    ((Number(row.remaining) * Number(row.amount_krw)) / Number(row.credits)) * rate
  );
}

/**
 * 이 충전 줄을 이 사람이 다룰 수 있나 — 개인 충전은 본인, 팩토리 충전은 그 팩토리 대표.
 * 개인 충전은 지금 팩토리 통장을 쓰는 사람이어도 본인이면 된다 (2026-12-09 — 팩토리에 들어가기 전에 충전해 둔 것을
 * 탈퇴 창에서 환불 신청할 수 있게. 내역(listTopups)은 지금 쓰는 통장 것만 보이는 그대로다)
 */
async function ownRow(env, user, row) {
  if (!row) return false;
  if (!row.company_id) return row.user_id === user.id;
  const w = await walletOf(env, user);
  return w.scope === 'company' && w.company_id === row.company_id && w.owner;
}

/** GET /credit-topups/packs */
export async function listPacks(env) {
  const rows =
    (await selectMany(env, 'credit_topup_packs', {
      active: 'eq.true',
      select: 'amount_krw,credits,refund_rate,sort',
      order: 'sort.asc',
    })) || [];
  return rows.map((r) => ({
    amount_krw: r.amount_krw,
    credits: r.credits,
    refund_rate: Number(r.refund_rate),
  }));
}

/** GET /credit-topups */
export async function listTopups(env, user, nowMs = Date.now()) {
  const w = await walletOf(env, user);
  const query = {
    select: TOPUP_COLUMNS,
    status: 'in.(paid,cancelled,refunded,expired)',
    order: 'created_at.desc',
    limit: '50',
  };
  if (w.scope === 'company') query.company_id = `eq.${w.company_id}`;
  else Object.assign(query, { company_id: 'is.null', user_id: `eq.${user.id}` });
  const rows = (await selectMany(env, 'credit_topups', query)) || [];
  return {
    scope: w.scope,
    can_buy: w.owner,
    items: rows.map((r) => publicTopup(r, nowMs)),
  };
}

/** POST /credit-topups/checkout */
export async function startTopup(env, { user, body }) {
  const b = body || {};
  const amount = Number(b.amount_krw);
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new TopupError(422, 'invalid', '충전 금액을 골라 주세요.');
  }
  // 결제 바로 전 확인 칸(금액 · 크레딧 · 5년 · 환불 기준)을 켰는지 — 화면이 켜야 보낸다
  if (b.agreed !== true) {
    throw new TopupError(422, 'agree_required', '충전 내용을 확인하고 동의해 주세요.');
  }
  const w = await walletOf(env, user);
  if (w.scope === 'company' && !w.owner) {
    throw new TopupError(403, 'not_owner', RAISED.not_owner[1]);
  }
  const orderId = `${TOPUP_PREFIX}${crypto.randomUUID().replace(/-/g, '')}`;
  const opened = first(
    await call(env, 'topup_open', {
      p_user: user.id,
      p_company: w.company_id,
      p_amount: amount,
      p_order_id: orderId,
      p_auto: false,
    })
  );
  if (!opened || !opened.id) throw new DbError('topup_open returned nothing', 500);
  return {
    order_id: orderId,
    amount: opened.amount_krw,
    credits: opened.credits,
    order_name: `SEGAN 크레딧 ${Number(opened.credits).toLocaleString('ko-KR')}`,
    customer_key: `dadam-${user.id}`,
    client_key: env.TOSS_CLIENT_KEY || '',
  };
}

/** 취소 금액 합 — 토스 결제의 cancels[] (없으면 CANCELED 는 전액) */
function canceledAmount(payment) {
  const list = Array.isArray(payment.cancels) ? payment.cancels : [];
  const sum = list.reduce((s, c) => s + (Number(c && c.cancelAmount) || 0), 0);
  if (sum > 0) return sum;
  return payment.status === 'CANCELED' ? Number(payment.totalAmount) || 0 : 0;
}

/**
 * 토스 결제(승인 응답 · 조회)를 충전 줄에 반영한다 — 같은 상태는 다시 와도 그대로.
 * @returns 고친 충전 줄 (publicTopup)
 */
export async function applyTopupPayment(env, row, payment) {
  if (!row || !payment || payment.orderId !== row.order_id) return publicTopup(row);
  switch (payment.status) {
    case 'DONE':
      if (row.status === 'ready') {
        try {
          await call(env, 'topup_mark_paid', {
            p_order_id: row.order_id,
            p_payment_key: payment.paymentKey,
            p_method: payment.method || null,
            p_amount: Number(payment.totalAmount),
          });
        } catch (e) {
          // 금액이 다르면 채우지 않는다 — 사람이 본다 (결제사에는 돈이 들어왔다)
          if (e instanceof TopupError && e.code === 'amount_mismatch') {
            console.error(
              `[topup] paid amount differs: order=${row.order_id} paid=${payment.totalAmount} expected=${row.amount_krw}`
            );
          } else throw e;
        }
      }
      break;
    case 'CANCELED':
    case 'PARTIAL_CANCELED':
      // 결제사에서 취소됐는데 아직 쓸 수 있는 충전분이면 맞춘다 (화면 취소가 DB 적기 전에 끊긴 때 · 결제사에서 직접 취소한 때)
      if (row.status === 'paid' && Number(row.remaining) > 0) {
        try {
          await call(env, 'topup_record_refund', {
            p_topup: row.id,
            p_amount: Math.min(canceledAmount(payment), Number(row.amount_krw)),
            p_note: `결제사 취소 (${payment.status})`,
          });
        } catch (e) {
          if (!(e instanceof TopupError && e.code === 'not_refundable')) throw e;
        }
      }
      break;
    case 'ABORTED':
    case 'EXPIRED':
      if (row.status === 'ready')
        await call(env, 'topup_mark_failed', { p_order_id: row.order_id });
      break;
    default:
      break;
  }
  return publicTopup(
    await selectOne(env, 'credit_topups', { id: `eq.${row.id}`, select: TOPUP_COLUMNS })
  );
}

/** POST /credit-topups/confirm */
export async function confirmTopup(env, { user, body }) {
  const b = body || {};
  const paymentKey = typeof b.paymentKey === 'string' ? b.paymentKey : '';
  const orderId = typeof b.orderId === 'string' ? b.orderId : '';
  const amount = Number(b.amount);
  if (
    !paymentKey ||
    paymentKey.length > 200 ||
    !orderId.startsWith(TOPUP_PREFIX) ||
    orderId.length > 64
  ) {
    throw new TopupError(422, 'invalid', '결제 정보가 올바르지 않습니다.');
  }
  const row = await selectOne(env, 'credit_topups', {
    order_id: `eq.${orderId}`,
    select: TOPUP_COLUMNS,
  });
  // 연 사람 본인만 — 다른 사람의 주문이면 있는지 알리지 않는다
  if (!row || row.user_id !== user.id)
    throw new TopupError(404, 'not_found', '충전을 찾을 수 없습니다.');
  if (row.status !== 'ready') return { topup: publicTopup(row) }; // 이미 처리됨 — 그대로
  if (!Number.isInteger(amount) || amount !== Number(row.amount_krw)) {
    await call(env, 'topup_mark_failed', { p_order_id: orderId });
    throw new TopupError(422, 'amount_mismatch', RAISED.amount_mismatch[1]);
  }
  let payment;
  try {
    payment = await confirmPayment(env, { paymentKey, orderId, amount });
  } catch (e) {
    if (e instanceof TossError && CONFIRM_UNSURE.has(e.code)) {
      return { topup: await settleUnsure(env, row, e) };
    }
    if (e instanceof TossError && e.statusCode < 500) {
      await call(env, 'topup_mark_failed', { p_order_id: orderId });
    }
    throw e;
  }
  return { topup: await applyTopupPayment(env, row, payment) };
}

/**
 * 승인이 겹쳤거나 이미 승인된 결제 — 줄을 실패로 적지 않는다 (ready 로 둔다).
 * 결제사가 이미 끝냈으면(주문번호 조회 = DONE) 여기서 채우고, 아직이면 409 confirm_pending —
 * 먼저 온 승인이나 웹훅이 채운다.
 */
async function settleUnsure(env, row, err) {
  let after = null;
  try {
    after = await applyTopupPayment(env, row, await getPaymentByOrderId(env, row.order_id));
  } catch (e) {
    console.warn(
      `[topup] confirm unsure, lookup failed: order=${row.order_id} code=${err.code} ${String((e && e.message) || e).slice(0, 120)}`
    );
  }
  if (after && after.status !== 'ready') return after;
  console.warn(`[topup] confirm unsure — left ready: order=${row.order_id} code=${err.code}`);
  throw new TopupError(
    409,
    'confirm_pending',
    '결제를 확인하고 있습니다. 다시 결제하지 말고, 잠시 뒤 구독 화면의 충전 내역을 확인해 주세요.'
  );
}

/** POST /credit-topups/cancel — 7일 안 · 하나도 안 쓴 충전분 전액 취소 */
export async function cancelTopup(env, { user, body }) {
  const id = body && body.id;
  if (!UUID_RE.test(String(id || '')))
    throw new TopupError(404, 'not_found', '충전을 찾을 수 없습니다.');
  const row = await selectOne(env, 'credit_topups', {
    id: `eq.${id}`,
    select: `${TOPUP_COLUMNS},payment_key`,
  });
  if (!(await ownRow(env, user, row)))
    throw new TopupError(404, 'not_found', '충전을 찾을 수 없습니다.');
  const quote = first(await call(env, 'topup_refund_quote', { p_topup: row.id }));
  if (!quote || quote.full_cancel !== true || !row.payment_key) {
    throw new TopupError(
      409,
      'not_cancellable',
      '결제 후 7일이 지났거나 이미 쓴 충전분은 바로 취소할 수 없습니다. 남은 크레딧은 환불 신청으로 돌려받을 수 있습니다.'
    );
  }
  // 결제사 취소 먼저 — 끊겨도 같은 멱등키로 다시 부르면 같은 답이고, 웹훅(CANCELED)이 DB 를 맞춘다
  await cancelPayment(env, row.payment_key, {
    cancelReason: '크레딧 충전 취소 (결제 후 7일 안 · 미사용)',
    idempotencyKey: `topup-cancel-${row.id}`,
  });
  try {
    const taken = await call(env, 'topup_record_refund', {
      p_topup: row.id,
      p_amount: Number(row.amount_krw),
      p_note: '7일 안 전액 취소',
    });
    // 확인과 취소 사이에 그 충전분을 썼으면 (드물다) 결제는 전액 취소됐고 쓴 몫은 돌려받지 못한다 — 기록만
    if (Number(taken) !== Number(row.credits)) {
      console.warn(
        `[topup] cancelled after use: id=${row.id} credits=${row.credits} remaining_at_cancel=${taken}`
      );
    }
  } catch (e) {
    // 웹훅이 먼저 적었으면 그대로
    if (!(e instanceof TopupError && e.code === 'not_refundable')) throw e;
  }
  return {
    topup: publicTopup(
      await selectOne(env, 'credit_topups', { id: `eq.${row.id}`, select: TOPUP_COLUMNS })
    ),
  };
}

/** POST /credit-topups/refund-request — 7일 안 · 미사용이면 「결제 취소」로 안내, 그 밖은 신청만 적는다 */
export async function requestRefund(env, { user, body }, nowMs = Date.now()) {
  const id = body && body.id;
  if (!UUID_RE.test(String(id || '')))
    throw new TopupError(404, 'not_found', '충전을 찾을 수 없습니다.');
  const row = await selectOne(env, 'credit_topups', { id: `eq.${id}`, select: TOPUP_COLUMNS });
  if (!(await ownRow(env, user, row)))
    throw new TopupError(404, 'not_found', '충전을 찾을 수 없습니다.');
  if (cancellable(row, nowMs)) {
    throw new TopupError(
      409,
      'use_cancel',
      '결제 후 7일 안이고 쓰지 않은 충전분은 「결제 취소」로 바로 전액 돌려받습니다.'
    );
  }
  if (row.status !== 'paid' || !(Number(row.remaining) > 0)) {
    throw new TopupError(409, 'not_refundable', RAISED.not_refundable[1]);
  }
  if (!row.refund_requested_at) {
    await updateById(env, 'credit_topups', row.id, {
      refund_requested_at: new Date(nowMs).toISOString(),
    });
  }
  return {
    topup: publicTopup(
      await selectOne(env, 'credit_topups', { id: `eq.${row.id}`, select: TOPUP_COLUMNS }),
      nowMs
    ),
  };
}

// ── 본사 (관리자) ─────────────────────────────────────────

/** GET /admin/credit-topups — 환불 신청(처리 전) 먼저, 그다음 최근 충전 50 */
export async function adminListTopups(env) {
  const cols = `${TOPUP_COLUMNS},note`;
  const requested =
    (await selectMany(env, 'credit_topups', {
      select: cols,
      status: 'eq.paid',
      refund_requested_at: 'not.is.null',
      order: 'refund_requested_at.asc',
      limit: '200',
    })) || [];
  const recent =
    (await selectMany(env, 'credit_topups', {
      select: cols,
      status: 'in.(paid,cancelled,refunded,expired)',
      order: 'created_at.desc',
      limit: '50',
    })) || [];
  const view = (r) => ({
    ...publicTopup(r),
    user_id: r.user_id || null,
    company_id: r.company_id || null,
    note: r.note || null,
  });
  return { requested: requested.map(view), recent: recent.map(view) };
}

/** POST /admin/credit-topups/refund */
export async function adminRefund(env, { admin, body }) {
  const b = body || {};
  if (!UUID_RE.test(String(b.id || '')))
    throw new TopupError(404, 'not_found', '충전을 찾을 수 없습니다.');
  const row = await selectOne(env, 'credit_topups', {
    id: `eq.${b.id}`,
    select: `${TOPUP_COLUMNS},payment_key`,
  });
  if (!row) throw new TopupError(404, 'not_found', '충전을 찾을 수 없습니다.');
  if (row.status !== 'paid' || !(Number(row.remaining) > 0)) {
    throw new TopupError(409, 'not_refundable', RAISED.not_refundable[1]);
  }
  const quote = first(await call(env, 'topup_refund_quote', { p_topup: row.id }));
  const amount = b.amount_krw == null ? Number(quote && quote.amount_krw) : Number(b.amount_krw);
  if (!Number.isInteger(amount) || amount < 0 || amount > Number(row.amount_krw)) {
    throw new TopupError(422, 'bad_amount', `환불 금액은 0 ~ ${row.amount_krw}원입니다.`);
  }
  const manual = b.manual === true;
  const note =
    `${manual ? '본사가 직접 돌려줌' : '결제사 취소'} · ${String(b.note || '').slice(0, 200)} · ${admin.id}`.slice(
      0,
      300
    );
  if (!manual && amount > 0) {
    if (!row.payment_key)
      throw new TopupError(
        409,
        'no_payment_key',
        '결제 키가 없어 결제사 취소를 할 수 없습니다. 직접 돌려준 뒤 「직접 돌려줌」으로 적어 주세요.'
      );
    // 전액이면 cancelAmount 없이 (전액 취소), 아니면 부분 취소
    await cancelPayment(env, row.payment_key, {
      cancelReason: '크레딧 충전 환불 (남은 크레딧)',
      idempotencyKey: `topup-refund-${row.id}`,
      cancelAmount: amount === Number(row.amount_krw) ? undefined : amount,
    });
  }
  try {
    await call(env, 'topup_record_refund', { p_topup: row.id, p_amount: amount, p_note: note });
  } catch (e) {
    // 웹훅(결제사 취소)이 먼저 적었으면 그대로
    if (!(e instanceof TopupError && e.code === 'not_refundable')) throw e;
  }
  return {
    topup: publicTopup(
      await selectOne(env, 'credit_topups', { id: `eq.${row.id}`, select: TOPUP_COLUMNS })
    ),
  };
}

/** 웹훅 — 조회한 토스 결제가 충전이면 반영한다. 충전이 아니면 false */
export async function applyTopupWebhook(env, payment) {
  if (!payment || typeof payment.orderId !== 'string' || !payment.orderId.startsWith(TOPUP_PREFIX))
    return false;
  const row = await selectOne(env, 'credit_topups', {
    order_id: `eq.${payment.orderId}`,
    select: TOPUP_COLUMNS,
  });
  if (!row) return false;
  await applyTopupPayment(env, row, payment);
  return true;
}

/** cron — 기간이 끝난 충전분을 닫는다. 닫은 수 */
export async function expireTopups(env) {
  const n = Number(await call(env, 'topup_expire', {})) || 0;
  if (n) console.log(`[topup] expired ${n}`);
  return n;
}

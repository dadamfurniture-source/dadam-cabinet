/**
 * Dadam Payments API — Cloudflare Worker
 *
 * 라우트:
 *   GET  /health
 *   GET  /plans                  — 플랜 + Toss client_key (공개)
 *   GET  /subscription           — 현재 구독 (인증). 협력업체 구성원이면 업체 구독 · 업체
 *   POST /issue-billing-key      — authKey → billingKey + 첫 과금 = 업체 구독 시작 (인증)
 *   POST /subscription/retry     — 지금 다시 결제 (인증, 결제 실패 재시도 중일 때만)
 *   POST /subscription/card      — 카드 바꾸기: authKey → 새 billingKey, 재시도 중이면 바로 결제 (인증)
 *   POST /subscription/takeover  — 구독 이어받기: 대표를 넘겨받은 새 대표가 자기 카드를 등록해 팩토리 구독의 결제자가 된다
 *                                  (2026-12-10 대표님 r1). 결제하지 않는다. 열기 전(env.TAKEOVER_OPEN 이 'all' 이 아니면) 관리자만
 *   POST /charge                 — 예전 경로. /subscription/retry 와 같다
 *   POST /cancel                 — 구독 취소 (인증)
 *   POST /admin/refund           — 결제 1건 환불 (관리자, is_admin())
 *   POST /order-payments/checkout — 수주 수금 일정 결제창 열기 (인증, 그 수주의 고객 본인 · 다담 공장 수주만 — src/order-pay.js)
 *   POST /order-payments/confirm  — 결제창이 돌아오면 토스 승인 (인증)
 *   POST /webhook                — Toss 웹훅 (공개, 결제 조회 API 로 재확인). 수주 결제는 PAYMENT_STATUS_CHANGED · DEPOSIT_CALLBACK
 *   GET  /credit-topups/packs    — 크레딧 충전 값 (공개) — src/topup.js (DB 0093)
 *   GET  /credit-topups          — 내 충전 내역 (인증)
 *   POST /credit-topups/checkout — 충전 결제창 열기 (인증)
 *   POST /credit-topups/confirm  — 충전 결제창이 돌아오면 토스 승인 → 크레딧 채움 (인증)
 *   POST /credit-topups/cancel   — 7일 안 · 미사용 충전분 전액 취소 (인증)
 *   POST /credit-topups/refund-request — 그 밖의 충전분 환불 신청 (인증)
 *   GET  /admin/credit-topups · POST /admin/credit-topups/refund — 본사 환불 처리 (관리자)
 *   GET  /credit-topups/auto · POST /credit-topups/auto · POST /credit-topups/auto/card — 자동충전 (src/auto-topup.js, DB 0095)
 *   cron 10분마다 자동충전 결제 · 하루 한 번 충전 크레딧 끝나기 30일 전 알림
 *   충전은 고객에게 열기 전(env.TOPUP_OPEN 이 'all' 이 아니면) 관리자만 쓴다.
 *   업체 구독의 결제 · 카드 · 해지는 업체 대표(owner)만 한다.
 *
 * cron (wrangler.toml [triggers]) — 하루 한 번 src/lifecycle.js:
 *   정기 결제(30일) · 실패 재시도(1일 · 3일) · 해지 만료 강등
 *
 * customerKey 규칙: `dadam-${supabase_user.id}`
 * 첫 과금: 빌링키 발급 즉시 1회차 + next_charge_at = now+30d
 * Manager · Expert · Agent 결제는 모두 업체 구독이다 (src/company.js). 등급은 DB 트리거가 맞춘다 — profiles 를 쓰지 않는다.
 */

import { handleOptions, jsonResponse } from './cors.js';
import {
  issueBillingKey,
  chargeBillingKey,
  cancelPayment,
  getPayment,
  getPaymentByOrderId,
  TossError,
} from './toss.js';
import {
  startCheckout,
  confirmCheckout,
  applyOrderPaymentWebhook,
  OrderPayError,
  ORDER_PAY_PREFIX,
} from './order-pay.js';
import {
  AuthError,
  ForbiddenError,
  DbError,
  verifyJwt,
  verifyAdmin,
  selectOne,
  insertOne,
  updateById,
  updateBy,
  deleteBy,
} from './supabase.js';
import { PLAN_NAMES, PLAN_LABELS, PAID_PLANS, priceFor } from './plans.js';
import {
  TopupError,
  topupOpen,
  listPacks,
  listTopups,
  startTopup,
  confirmTopup,
  cancelTopup,
  requestRefund,
  adminListTopups,
  adminRefund,
  applyTopupWebhook,
  expireTopups,
} from './topup.js';
import { getAuto, saveAuto, saveCard, runAutoTopups, expiringNotices } from './auto-topup.js';

/** 자동충전 결제 cron — wrangler.toml [triggers] 의 둘째 줄과 같다 */
export const AUTO_TOPUP_CRON = '*/10 * * * *';
import { TRIAL_DAYS, resolveTrial, isTrialTaken } from './trial.js';
import {
  runDailyLifecycle,
  refundPayment,
  RefundError,
  historyRow,
  chargePastDueNow,
  SUB_COLUMNS_FOR_CHARGE,
  lockFreeFilter,
  clock,
} from './lifecycle.js';
import {
  readMembership,
  publicCompany,
  liveCompanySubscription,
  resetCompanyCredits,
  LIVE_SUB_STATUSES,
} from './company.js';

// GET /subscription 이 브라우저에 돌려주는 칸. billing.html 이 쓰는 것만 둔다.
// billing_key 는 서버 안에서만 쓰는 값이라 넣지 않는다.
// failed_attempts · first_failed_at · cancel_reason · ended_at 은 결제 실패·해지 안내에 쓴다
// (database/payments-lifecycle.sql).
const SUBSCRIPTION_COLUMNS = [
  'plan',
  'status',
  'amount_krw',
  'current_period_start',
  'current_period_end',
  'next_charge_at',
  'cancel_at',
  'failed_attempts',
  'first_failed_at',
  'cancel_reason',
  'ended_at',
].join(',');

/** 브라우저에 돌려줄 구독 — 위 칸만. billing_key · 잠금 · 주문번호 같은 내부 값은 싣지 않는다. */
function publicSubscription(row) {
  if (!row) return null;
  const out = {};
  for (const k of SUBSCRIPTION_COLUMNS.split(',')) {
    if (k in row) out[k] = row[k];
  }
  return out;
}

// 웹훅 본문 상한. 결제 객체 하나는 몇 KB 라 넉넉하다.
const WEBHOOK_MAX_BYTES = 64 * 1024;

const UNDO_REASON = '구독 저장 실패로 자동 취소';

function customerKeyFor(user) {
  return `dadam-${user.id}`;
}

function genOrderId(userId) {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `dadam-sub-${userId}-${rand}`;
}

function nowIso() {
  return new Date().toISOString();
}

function plus30dIso() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 30);
  return d.toISOString();
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** 본문을 maxBytes 까지만 읽는다. 넘으면 null. */
async function readTextLimited(request, maxBytes) {
  const declared = parseInt(request.headers.get('Content-Length') || '0', 10);
  if (declared > maxBytes) return null;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(buf);
}

// ===== 핸들러 =====

async function handlePlans(request, env) {
  return jsonResponse(request, env, {
    success: true,
    data: {
      client_key: env.TOSS_CLIENT_KEY || '',
      // 사업자등록증을 확인받은 새 팩토리의 무료 기간 (src/trial.js) — 받을 수 있는가는 account-api GET /partner/cert
      trial_days: TRIAL_DAYS,
      plans: PAID_PLANS.map((id) => ({
        id,
        name: PLAN_LABELS[id],
        price_krw: priceFor(env, id),
        order_name: PLAN_NAMES[id],
      })),
    },
  });
}

/**
 * 구독 이어받기(POST /subscription/takeover)를 모두에게 열었나 — 2026-12-10 대표님 r1 「결제가 걸린 일이라 처음에는 관리자에게만」.
 * 크레딧 충전의 TOPUP_OPEN 과 같은 모양: 'all' 이면 모두, 아니면 관리자만. 시험 카드로 확인한 뒤 wrangler.toml 에 'all' 을 적는다.
 */
export function takeoverOpen(env) {
  return String((env && env.TAKEOVER_OPEN) || '').trim() === 'all';
}

/** 이 요청을 보낸 사람이 관리자인가 — 던지지 않는다 (확인하지 못하면 관리자가 아닌 것으로) */
async function isAdminCaller(request, env) {
  try {
    await verifyAdmin(request, env);
    return true;
  } catch (e) {
    if (e instanceof ForbiddenError) return false;
    throw e;
  }
}

/** 이 사람이 구독 이어받기를 쓸 수 있나 — 모두에게 열었거나 관리자 */
async function takeoverAllowed(request, env) {
  return takeoverOpen(env) || isAdminCaller(request, env);
}

/**
 * 협력업체 구성원이면 업체 구독. 대표는 구독 + company, 실장 · 직원은 구독 칸 없이 company · role.
 * 그 밖(본사 구성원 · 구성원 아님)은 예전처럼 본인 구독 — 업체 구독 행은 빼고 본다.
 * 대표에게는 takeover 도 싣는다 (2026-12-10 r1 — segan/billing.js · segan/partner.js 가 본다):
 *   { open: 이 사람이 구독 이어받기를 쓸 수 있나, needed: 살아 있는 구독 · 해지 예약한 구독(이용 기간 남음)이
 *     다른 사람(넘겨준 옛 대표)의 카드에 묶여 있나 }
 *   누가 결제하는지(user_id)는 싣지 않는다 — 내 카드인가 아닌가만.
 */
async function handleSubscription(request, env) {
  const user = await verifyJwt(request, env);
  const member = await readMembership(env, user.id);
  if (member && member.company.kind === 'partner') {
    const company = publicCompany(member.company);
    if (member.role !== 'owner') {
      return jsonResponse(request, env, { success: true, data: null, company, role: member.role });
    }
    const companySub = await selectOne(env, 'subscriptions', {
      company_id: `eq.${member.company.id}`,
      select: `${SUBSCRIPTION_COLUMNS},user_id`,
      order: 'created_at.desc',
    });
    const needed =
      !!companySub &&
      (LIVE_SUB_STATUSES.includes(companySub.status) ||
        isPendingCancel(companySub, clock.now())) &&
      companySub.user_id !== user.id;
    return jsonResponse(request, env, {
      success: true,
      data: publicSubscription(companySub),
      company,
      role: member.role,
      takeover: { open: await takeoverAllowed(request, env), needed },
    });
  }
  const sub = await selectOne(env, 'subscriptions', {
    user_id: `eq.${user.id}`,
    company_id: 'is.null',
    select: SUBSCRIPTION_COLUMNS,
    order: 'created_at.desc',
  });
  if (!sub) {
    return jsonResponse(request, env, {
      success: true,
      data: { plan: 'free', status: 'active', provider: null },
    });
  }
  return jsonResponse(request, env, { success: true, data: publicSubscription(sub) });
}

// 업체 이름 · 지역 길이 (companies · partner_applications 의 CHECK 와 같다)
const COMPANY_INPUT_MAX = { name: 100, sido: 20, gugun: 40 };

/** body.company → { value: {name, sido, gugun} } 또는 { field } (앞뒤 공백은 자른다). */
function readCompanyInput(raw) {
  const value = {};
  for (const [field, max] of Object.entries(COMPANY_INPUT_MAX)) {
    const v =
      raw && typeof raw === 'object' && typeof raw[field] === 'string' ? raw[field].trim() : '';
    if (!v || v.length > max) return { field };
    value[field] = v;
  }
  return { value };
}

function refuse(status, code, message, extra = {}) {
  return { refuse: { status, body: { success: false, code, message, ...extra } } };
}

/**
 * 해지 · 정지된(active 아닌) 업체를 다른 등급으로 다시 시작할 때 — 세 등급 모두 승인 없이 (2026-12-04 Agent 도).
 * 예약(next_plan)은 지운다: 등급을 새로 골라 결제했으니 옛 예약은 뜻이 없다.
 * 돌려주는 값: { planChange: { nextPlan } }
 */
function restartWithOtherPlan() {
  return { planChange: { nextPlan: null } };
}

/**
 * 결제 전 판단 — 어느 업체로 결제하는가. 막을 것은 모두 여기서 막는다 (결제 뒤에 막으면 되돌릴 일이 생긴다).
 *   본사 구성원 → hq_member
 *   협력업체 구성원 → 대표만, 살아 있는 구독이 없을 때 그 업체로 (다시 시작 · 관리자가 만든 업체).
 *     업체 등급과 같은 plan 이면 그대로. 다른 plan 은 해지 · 정지된(active 아닌) 업체만 (restartWithOtherPlan),
 *     active 업체의 등급 바꾸기는 예약(account-api POST /partner/plan · 승인)으로만 → plan_mismatch
 *   구성원 아님 → 새 업체. 세 등급 모두 신청 없이 body.company (이름 · 시·도 · 시·군·구 — 2026-12-04 Agent 도).
 *                 옛 Agent 신청이 승인된 채 남아 있으면(아직 안 씀) 그 신청을 쓴 것으로 적는다 — body.company 가 없으면 이름 · 지역도 신청 값.
 * 돌려주는 값: { refuse } | { company, planChange? } (기존 업체) | { create, application? } (새 업체)
 */
async function resolveCompanyForPayment(env, user, plan, body) {
  const member = await readMembership(env, user.id);
  if (member) {
    const c = member.company;
    if (c.kind !== 'partner') {
      return refuse(409, 'hq_member', '본사 구성원은 팩토리 구독을 시작할 수 없습니다.');
    }
    if (member.role !== 'owner') {
      return refuse(403, 'not_owner', '팩토리 구독은 대표만 결제할 수 있습니다.');
    }
    if (await liveCompanySubscription(env, c.id)) {
      return refuse(409, 'already_subscribed', '이미 이용 중인 팩토리 구독이 있습니다.');
    }
    if (c.plan === plan) return { company: c };
    if (c.status === 'active') {
      return refuse(409, 'plan_mismatch', '팩토리 등급과 같은 등급으로만 결제할 수 있습니다.');
    }
    return { company: c, planChange: restartWithOtherPlan().planChange };
  }
  const application = await selectOne(env, 'partner_applications', {
    user_id: `eq.${user.id}`,
    kind: 'eq.new',
    status: 'eq.approved',
    used_at: 'is.null',
    select: 'id,company_name,sido,gugun',
    order: 'created_at.desc',
  });
  const input = readCompanyInput(body.company);
  if (!input.value && application) {
    return {
      create: { name: application.company_name, sido: application.sido, gugun: application.gugun },
      application,
    };
  }
  if (!input.value) {
    return refuse(422, 'invalid', '팩토리 이름과 지역(시·도, 시·군·구)을 확인해 주세요.', {
      field: input.field,
    });
  }
  return application ? { create: input.value, application } : { create: input.value };
}

async function handleIssueBillingKey(request, env) {
  const user = await verifyJwt(request, env);
  const body = await readJson(request);
  if (!body || !body.auth_key || !body.customer_key || !body.plan) {
    return jsonResponse(request, env, { success: false, message: '필수 필드 누락' }, 400);
  }
  const amount = priceFor(env, body.plan);
  if (!amount) {
    return jsonResponse(
      request,
      env,
      { success: false, message: `유효하지 않은 플랜: ${body.plan}` },
      400
    );
  }
  const expectedKey = customerKeyFor(user);
  if (body.customer_key !== expectedKey) {
    return jsonResponse(request, env, { success: false, message: 'customerKey 불일치' }, 400);
  }

  // 결제 전에 읽을 것은 먼저 읽는다 — 결제 뒤에 읽다 실패하면 되돌릴 일이 생긴다.
  const target = await resolveCompanyForPayment(env, user, body.plan, body);
  if (target.refuse) {
    return jsonResponse(request, env, target.refuse.body, target.refuse.status);
  }
  // 사업자등록증 첫 달 무료 (src/trial.js) — 화면이 trial: true 를 실은 때만. 받을 수 없으면 카드를 등록하기 전에 멈춘다
  //   (무료인 줄 알고 눌렀는데 결제되는 일이 없게). 싣지 않았으면 지금처럼 바로 결제한다.
  const trial = body.trial === true ? await resolveTrial(env, user, target) : null;
  if (trial && trial.refuse) {
    return jsonResponse(request, env, trial.refuse.body, trial.refuse.status);
  }
  // 새 업체의 id 는 여기서 정한다 — 저장 응답을 못 받아도 되돌릴 행을 찾을 수 있게.
  const companyId = target.company ? target.company.id : crypto.randomUUID();

  // 1. authKey → billingKey
  const billing = await issueBillingKey(env, {
    authKey: body.auth_key,
    customerKey: body.customer_key,
  });
  const billingKey = billing.billingKey;

  // 2. 첫 과금 — 무료로 시작하면 건너뛴다 (빌링키만 받아 두고, 30일째 cron 이 첫 결제를 한다)
  const orderId = genOrderId(user.id);
  const charge = trial
    ? null
    : await chargeBillingKey(env, {
        billingKey,
        customerKey: body.customer_key,
        amount,
        orderId,
        orderName: PLAN_NAMES[body.plan],
        customerEmail: user.email,
        customerName: user.name,
        idempotencyKey: orderId,
      });

  // 3. 저장. 여기서 실패하면 방금 한 결제를 토스에서 취소하고 만든 행을 지운다 —
  //    카드는 긁혔는데 구독이 없는 상태를 남기지 않는다.
  //    순서: 결제 기록 → (새 업체) 업체 → 대표 구성원 → (승인 등급) 신청 씀 / (기존 업체) 다시 active
  //          → 구독 행(마지막).
  //    구독 행은 cron 이 다음 달에 결제하는 근거다. 마지막에 써야, 중간에 실패해서
  //    결제를 취소했는데 구독 행만 남아 다음 달에 다시 결제되는 일이 없다.
  //    등급(profiles.tier)은 쓰지 않는다 — 구성원 · 업체가 바뀌면 트리거가 맞춘다.
  //    업체 이력(company_events)은 지울 수 없어 저장이 다 끝난 뒤에 넣는다 (아래 4).
  const start = nowIso();
  const next = plus30dIso();
  const done = {
    historyId: null,
    companyAttempted: false,
    memberAttempted: false,
    applicationId: null,
    prevStatus: null,
    prevPlan: null, // 다른 등급으로 다시 시작했으면 { plan, next_plan } (되돌릴 값)
    newPlan: null,
    bizPatched: false, // 기존 업체에 사업자 정보를 적었다 (무료 시작)
    grantBizNo: null, // 무료 준 기록을 넣으려 했다 (그 번호)
    subscriptionAttempted: false,
  };
  // 무료로 시작한 업체에 남기는 확인된 사업자 정보 (DB 0077)
  const bizInfo = trial
    ? {
        biz_no: trial.cert.biz_no,
        representative_name: trial.cert.representative_name || null,
        biz_verified_at: start,
      }
    : null;
  let subId = null;
  try {
    if (!trial) {
      const hist = await insertOne(
        env,
        'payment_history',
        historyRow({ userId: user.id, orderId, plan: body.plan, amount, charge })
      );
      done.historyId = hist?.id || null;
    }

    if (target.create) {
      done.companyAttempted = true;
      await insertOne(env, 'companies', {
        id: companyId,
        kind: 'partner',
        name: target.create.name,
        plan: body.plan,
        status: 'active',
        sido: target.create.sido,
        gugun: target.create.gugun,
        created_by: user.id,
        ...(bizInfo || {}),
      });
      done.memberAttempted = true;
      await insertOne(env, 'company_members', {
        company_id: companyId,
        user_id: user.id,
        role: 'owner',
        status: 'active',
      });
      if (target.application) {
        done.applicationId = target.application.id;
        const used = await updateBy(
          env,
          'partner_applications',
          { id: `eq.${target.application.id}`, status: 'eq.approved', used_at: 'is.null' },
          { company_id: companyId, used_at: start }
        );
        if (!used || !used.length) throw new Error('application is no longer usable');
      }
    } else if (target.company.status !== 'active') {
      // 정지 · 해지된 업체를 다시 시작한다. 다른 등급이면 업체 등급도 그 등급으로 —
      // 구성원 등급(profiles.tier) · 업체 통장은 DB 트리거가 맞춘다 (0011 company_tier_sync · company_credits_reset_on_plan)
      const c = target.company;
      done.prevStatus = c.status;
      const filter = { id: `eq.${companyId}`, status: `eq.${c.status}` };
      const patch = { status: 'active' };
      if (target.planChange) {
        // 읽은 등급 · 예약 그대로일 때만 (승인 예약을 보고 판단했다)
        filter.plan = `eq.${c.plan}`;
        filter.next_plan = c.next_plan ? `eq.${c.next_plan}` : 'is.null';
        patch.plan = body.plan;
        patch.next_plan = target.planChange.nextPlan;
        done.prevPlan = { plan: c.plan, next_plan: c.next_plan ?? null };
        done.newPlan = body.plan;
      }
      const reopened = await updateBy(env, 'companies', filter, patch);
      if (!reopened || !reopened.length) throw new Error('company status changed');
    }

    if (trial) {
      // 관리자가 만들어 둔 업체(구독 없이 active)의 첫 시작이면 사업자 정보를 그 업체에 적는다
      if (target.company) {
        done.bizPatched = true;
        await updateBy(env, 'companies', { id: `eq.${companyId}` }, bizInfo);
      }
      // 무료 준 기록 — 구독 행보다 먼저. 사업자번호당 1회는 DB(biz_no 유니크)가 지킨다:
      // 같은 번호가 그 사이 받았으면 여기서 멈추고 되돌린다.
      done.grantBizNo = trial.cert.biz_no;
      await insertOne(env, 'trial_grants', {
        biz_no: trial.cert.biz_no,
        certificate_id: trial.cert.id,
        user_id: user.id,
        company_id: companyId,
        plan: body.plan,
        started_at: start,
        ends_at: next,
      });
    }

    const subData = {
      company_id: companyId,
      user_id: user.id,
      plan: body.plan,
      provider: 'toss',
      provider_customer_id: body.customer_key,
      provider_subscription_id: billingKey,
      billing_key: billingKey,
      amount_krw: amount,
      // 무료로 시작하면 trialing — 30일 뒤(next_charge_at) cron 이 이 금액으로 첫 결제를 한다
      status: trial ? 'trialing' : 'active',
      current_period_start: start,
      current_period_end: next,
      next_charge_at: next,
      cancel_at: null,
      cancel_reason: null,
      ended_at: null,
      failed_attempts: 0,
      first_failed_at: null,
      charge_lock_until: null,
      charge_order_id: null,
      updated_at: start,
    };
    done.subscriptionAttempted = true;
    const inserted = await insertOne(env, 'subscriptions', subData);
    subId = inserted?.id || null;
  } catch (e) {
    if (trial) {
      // 결제한 것이 없다 — 써 둔 행만 되돌린다
      console.error(
        `[payments] trial start save failed: user=${user.id} cause=${e && e.message ? String(e.message).slice(0, 80) : '-'}`
      );
      const taken = isTrialTaken(e) && done.grantBizNo && !done.subscriptionAttempted;
      await undoSavedRows(env, { user, billingKey, companyId, done, keepGrant: taken });
      return jsonResponse(
        request,
        env,
        taken
          ? {
              success: false,
              code: 'trial_used',
              message: '이 사업자등록번호는 이미 첫 달 무료를 받았습니다. 결제된 금액은 없습니다.',
            }
          : {
              success: false,
              code: 'SUBSCRIPTION_SAVE_FAILED',
              message:
                '구독 정보를 저장하지 못했습니다. 결제된 금액은 없습니다. 잠시 후 다시 시도해 주세요.',
            },
        taken ? 409 : 500
      );
    }
    const undone = await undoFirstPayment(env, {
      user,
      orderId,
      charge,
      billingKey,
      companyId,
      done,
      cause: e,
    });
    return jsonResponse(
      request,
      env,
      {
        success: false,
        code: 'SUBSCRIPTION_SAVE_FAILED',
        message: undone
          ? '구독 정보를 저장하지 못해 결제를 취소했습니다. 잠시 후 다시 시도해 주세요.'
          : '결제는 되었지만 구독 정보를 저장하지 못했습니다. 고객센터로 문의해 주세요.',
      },
      500
    );
  }

  // 4. 따라붙는 일. 실패해도 결제를 되돌리지 않는다 — 구독은 이미 섰다.
  if (trial) {
    //    무료 준 기록에 구독을, 사업자등록증 줄에 업체를 잇는다 (본사 화면이 본다)
    if (subId) {
      await bestEffort('link trial grant', () =>
        updateBy(env, 'trial_grants', { biz_no: `eq.${trial.cert.biz_no}` }, { subscription_id: subId })
      );
    }
    await bestEffort('link certificate to company', () =>
      updateBy(env, 'business_certificates', { id: `eq.${trial.cert.id}` }, { company_id: companyId })
    );
  }
  if (subId && done.historyId) {
    await bestEffort('link history to subscription', () =>
      updateById(env, 'payment_history', done.historyId, { subscription_id: subId })
    );
  }
  //    다시 시작한 업체: 결제한 달의 크레딧이 시작되도록 업체 통장 기간을 끊는다 (새 업체는 통장이 아직 없다).
  //    개인 크레딧(user_credits)은 건드리지 않는다.
  if (target.company) {
    await bestEffort('company credit period reset', () =>
      resetCompanyCredits(env, companyId, Date.now())
    );
  }
  //    업체 이력 — 맨 마지막 (지울 수 없다)
  await bestEffort('company event', () =>
    insertOne(env, 'company_events', {
      company_id: companyId,
      actor_user_id: user.id,
      actor_kind: 'member',
      type: 'subscribed',
      subject_type: 'company',
      subject_id: companyId,
      payload: trial ? { plan: body.plan, trial: true } : { plan: body.plan },
    })
  );

  const company = target.company
    ? {
        ...publicCompany(target.company),
        status: 'active',
        ...(target.planChange ? { plan: body.plan, next_plan: target.planChange.nextPlan } : {}),
      }
    : publicCompany({ id: companyId, name: target.create.name, plan: body.plan, status: 'active' });
  if (trial) {
    // 오늘 낸 돈은 없다. first_charge_amount_krw = next_charge_at 에 처음 결제될 금액
    return jsonResponse(request, env, {
      success: true,
      message: `${body.plan} 플랜을 첫 달 무료로 시작했습니다.`,
      data: {
        plan: body.plan,
        amount_krw: 0,
        trial: true,
        trial_days: TRIAL_DAYS,
        first_charge_amount_krw: amount,
        next_charge_at: next,
        receipt_url: null,
        company,
      },
    });
  }
  return jsonResponse(request, env, {
    success: true,
    message: `${body.plan} 플랜 구독이 시작되었습니다.`,
    data: {
      plan: body.plan,
      amount_krw: amount,
      next_charge_at: next,
      receipt_url: charge.receipt?.url || null,
      company,
    },
  });
}

/**
 * 첫 결제 뒤 저장이 실패했을 때: 토스 결제를 취소하고, 써 둔 것을 되돌린다.
 * 지우는 순서는 FK 를 따른다: 구독 → 신청 되돌림 → 업체 status 되돌림 → 구성원 → 업체.
 * 취소가 됐으면 true. 취소마저 실패하면 false — 로그에 남기고 사람이 환불한다.
 */
async function undoFirstPayment(
  env,
  { user, orderId, charge, billingKey, companyId, done, cause }
) {
  console.error(
    `[payments] first payment save failed: user=${user.id} order=${orderId} cause=${cause && cause.message}`
  );
  if (!charge || !charge.paymentKey) {
    console.error(
      `[payments] MANUAL CHECK: no paymentKey to cancel user=${user.id} order=${orderId}`
    );
    return false;
  }
  try {
    await cancelPayment(env, charge.paymentKey, {
      cancelReason: UNDO_REASON,
      idempotencyKey: `dadam-undo-${orderId}`,
    });
    console.error(
      `[payments] first payment auto-cancelled: user=${user.id} order=${orderId} paymentKey=${charge.paymentKey}`
    );
  } catch (e) {
    console.error(
      `[payments] AUTO-CANCEL FAILED — manual refund needed: user=${user.id} order=${orderId} paymentKey=${charge.paymentKey} code=${e.code || '-'}`
    );
    return false;
  }

  // 결제는 취소됐다. 아래는 되돌릴 수 있는 만큼만 (실패해도 고객 카드에는 영향 없다).
  await undoSavedRows(env, { user, billingKey, companyId, done });
  return true;
}

/**
 * 첫 결제 · 무료 시작에서 써 둔 행을 되돌린다 (결제 취소는 부르는 쪽이 먼저 한다 — 무료 시작은 취소할 결제가 없다).
 * 응답을 못 받았어도 행이 써졌을 수 있다 — 시도한 것은 모두 지운다. 새 빌링키 · 이 업체 id 로 거른다.
 * 지우는 순서는 FK 를 따른다: 구독 → 무료 준 기록 → 신청 되돌림 → 업체 되돌림 → 구성원 → 업체.
 * keepGrant: 무료 준 기록이 「다른 업체가 먼저 받아서」 못 들어간 것이면 그 줄은 남의 것이라 지우지 않는다.
 */
async function undoSavedRows(env, { user, billingKey, companyId, done, keepGrant = false }) {
  const now = nowIso();
  if (done.subscriptionAttempted) {
    // 구독 행이 남으면 다음 달에 결제된다
    await bestEffort('undo subscription', () =>
      deleteBy(env, 'subscriptions', {
        company_id: `eq.${companyId}`,
        billing_key: `eq.${billingKey}`,
      })
    );
  }
  if (done.grantBizNo && !keepGrant) {
    // 이 업체로 넣은 줄만 — 구독 저장이 실패했는데 번호가 「이미 받음」으로 남지 않게
    await bestEffort('undo trial grant', () =>
      deleteBy(env, 'trial_grants', {
        biz_no: `eq.${done.grantBizNo}`,
        company_id: `eq.${companyId}`,
      })
    );
  }
  if (done.bizPatched) {
    await bestEffort('undo company biz info', () =>
      updateBy(
        env,
        'companies',
        { id: `eq.${companyId}` },
        { biz_no: null, representative_name: null, biz_verified_at: null }
      )
    );
  }
  if (done.applicationId) {
    await bestEffort('undo application', () =>
      updateBy(
        env,
        'partner_applications',
        { id: `eq.${done.applicationId}`, company_id: `eq.${companyId}` },
        { company_id: null, used_at: null }
      )
    );
  }
  if (done.prevStatus) {
    // 다른 등급으로 다시 시작했으면 등급 · 예약도 되돌린다
    await bestEffort('undo company status', () =>
      updateBy(
        env,
        'companies',
        {
          id: `eq.${companyId}`,
          status: 'eq.active',
          ...(done.prevPlan ? { plan: `eq.${done.newPlan}` } : {}),
        },
        { status: done.prevStatus, ...(done.prevPlan || {}) }
      )
    );
  }
  if (done.memberAttempted) {
    await bestEffort('undo member', () =>
      deleteBy(env, 'company_members', {
        company_id: `eq.${companyId}`,
        user_id: `eq.${user.id}`,
      })
    );
  }
  if (done.companyAttempted) {
    await bestEffort('undo company', () => deleteBy(env, 'companies', { id: `eq.${companyId}` }));
  }
  if (done.historyId) {
    await bestEffort('undo history', () =>
      updateById(env, 'payment_history', done.historyId, {
        status: 'refunded',
        refunded_at: now,
        refund_reason: UNDO_REASON,
      })
    );
  }
}

async function bestEffort(label, fn) {
  try {
    await fn();
  } catch (e) {
    console.error(`[payments] ${label} failed:`, e && e.message);
  }
}

// 고객이 직접 누르는 결제(지금 다시 결제 · 카드 바꾼 뒤 결제)의 결과 → 응답.
// 실패해도 재시도 일정(+1일 · +3일)·횟수·등급은 그대로다 (lifecycle.js chargePastDueNow).
const NOW_CHARGE_REPLY = {
  charged: { status: 200, message: '결제했습니다. 구독을 다시 이용하실 수 있습니다.' },
  declined: { status: 402, message: null }, // 토스 실패 문구를 그대로 보여 준다
  merchant: {
    status: 502,
    message: '결제 서비스에 문제가 있어 지금은 결제할 수 없습니다. 잠시 후 다시 시도해 주세요.',
  },
  uncertain: {
    status: 202,
    message:
      '결제 결과를 아직 확인하지 못했습니다. 몇 분 뒤 이 화면을 새로 고쳐 확인해 주세요. 다시 누르셔도 두 번 결제되지 않습니다.',
  },
  busy: { status: 409, message: '결제를 처리하고 있습니다. 잠시 후 다시 확인해 주세요.' },
  not_past_due: {
    status: 409,
    message: '결제 실패로 재시도 중인 구독만 지금 다시 결제할 수 있습니다.',
  },
};

function nowChargeSummary(r) {
  const reply = NOW_CHARGE_REPLY[r.outcome] || NOW_CHARGE_REPLY.uncertain;
  const summary = {
    result: r.outcome,
    message: reply.message || (r.error && r.error.message) || '결제가 거절되었습니다.',
  };
  if (r.outcome === 'declined' && r.error && r.error.code) summary.code = r.error.code;
  return { reply, summary };
}

/**
 * 결제 · 카드 · 해지가 다룰 구독의 필터.
 * 협력업체 구성원이면 그 업체의 구독 — 대표만 (아니면 null → 403 not_owner).
 * 그 밖은 본인 구독 (업체 구독 행은 빼고).
 */
async function ownSubscriptionFilter(env, user) {
  const member = await readMembership(env, user.id);
  if (member && member.company.kind === 'partner') {
    if (member.role !== 'owner') return null;
    return { company_id: `eq.${member.company.id}` };
  }
  return { user_id: `eq.${user.id}`, company_id: 'is.null' };
}

function notOwner(request, env) {
  return jsonResponse(
    request,
    env,
    { success: false, code: 'not_owner', message: '팩토리 구독은 대표만 관리할 수 있습니다.' },
    403
  );
}

async function readOwnSubscription(env, filter, statuses, select = SUB_COLUMNS_FOR_CHARGE) {
  return selectOne(env, 'subscriptions', {
    ...filter,
    provider: 'eq.toss',
    status: `in.(${statuses.join(',')})`,
    select,
    order: 'created_at.desc',
  });
}

async function readPublicSubscription(env, subId) {
  return publicSubscription(
    await selectOne(env, 'subscriptions', { id: `eq.${subId}`, select: SUBSCRIPTION_COLUMNS })
  );
}

/**
 * 지금 다시 결제. 결제 실패로 재시도 중(past_due)인 본인 구독만.
 * 저장된 빌링키로 cron 과 같은 길(chargePastDueNow → 잠금 · 멱등키 · 같은 결제 기록)로 결제한다.
 */
async function handleRetry(request, env) {
  const user = await verifyJwt(request, env);
  const filter = await ownSubscriptionFilter(env, user);
  if (!filter) return notOwner(request, env);
  const sub = await readOwnSubscription(env, filter, ['active', 'past_due']);
  if (!sub || sub.status !== 'past_due') {
    const { reply, summary } = nowChargeSummary({ outcome: 'not_past_due' });
    return jsonResponse(
      request,
      env,
      { success: false, code: 'NOT_PAST_DUE', message: summary.message },
      reply.status
    );
  }
  const r = await chargePastDueNow(env, sub, { profile: { email: user.email, name: user.name } });
  const { reply, summary } = nowChargeSummary(r);
  return jsonResponse(
    request,
    env,
    {
      success: r.outcome === 'charged',
      code: summary.code,
      message: summary.message,
      data: { charge: summary, subscription: await readPublicSubscription(env, sub.id) },
    },
    reply.status
  );
}

/**
 * 카드 바꾸기. billing.html → 토스 requestBillingAuth → billing.html?card=ok&authKey&customerKey →
 * 여기로 { auth_key, customer_key }.
 * customerKey 는 이 구독의 고객 키와 같아야 한다(아니면 거절, 토스를 부르지 않는다).
 * 새 빌링키로 바꾸고, 재시도 중(past_due)이면 그 자리에서 새 카드로 결제해 본다.
 * 예전 빌링키는 응답에 싣지도, 로그에 남기지도 않는다.
 */
async function handleCardChange(request, env) {
  const user = await verifyJwt(request, env);
  const body = await readJson(request);
  if (!body || typeof body.auth_key !== 'string' || typeof body.customer_key !== 'string') {
    return jsonResponse(request, env, { success: false, message: '필수 필드 누락' }, 400);
  }
  const filter = await ownSubscriptionFilter(env, user);
  if (!filter) return notOwner(request, env);
  // 무료 이용 중(trialing)에도 카드를 바꿀 수 있다 — 30일째 첫 결제가 새 카드로 나간다
  const sub = await readOwnSubscription(env, filter, ['active', 'past_due', 'trialing']);
  if (!sub) {
    return jsonResponse(
      request,
      env,
      { success: false, message: '카드를 바꿀 구독이 없습니다.' },
      400
    );
  }
  if (
    body.customer_key !== sub.provider_customer_id ||
    body.customer_key !== customerKeyFor(user)
  ) {
    return jsonResponse(
      request,
      env,
      { success: false, code: 'CUSTOMER_KEY_MISMATCH', message: 'customerKey 불일치' },
      400
    );
  }

  const issued = await issueBillingKey(env, {
    authKey: body.auth_key,
    customerKey: body.customer_key,
  });
  if (!issued || !issued.billingKey) {
    return jsonResponse(
      request,
      env,
      { success: false, message: '새 카드를 등록하지 못했습니다.' },
      502
    );
  }

  // 결제 중(잠금)이면 바꾸지 않는다 — 결제 한 건이 어느 카드로 나갔는지 흐려진다.
  const rows = await updateBy(
    env,
    'subscriptions',
    {
      id: `eq.${sub.id}`,
      status: 'in.(active,past_due,trialing)',
      or: lockFreeFilter(),
    },
    {
      billing_key: issued.billingKey,
      provider_subscription_id: issued.billingKey,
      updated_at: nowIso(),
    }
  );
  const updated = rows && rows.length ? rows[0] : null;
  if (!updated) {
    return jsonResponse(
      request,
      env,
      {
        success: false,
        code: 'BUSY',
        message: '결제를 처리하고 있어 지금은 카드를 바꿀 수 없습니다. 잠시 후 다시 시도해 주세요.',
      },
      409
    );
  }
  console.log(`[payments] card changed: sub=${sub.id} user=${user.id}`);

  let charge = null;
  if (updated.status === 'past_due') {
    const r = await chargePastDueNow(env, updated, {
      profile: { email: user.email, name: user.name },
    });
    charge = nowChargeSummary(r).summary;
  }
  return jsonResponse(request, env, {
    success: true,
    message: charge
      ? charge.result === 'charged'
        ? '카드를 바꾸고 결제했습니다. 구독을 다시 이용하실 수 있습니다.'
        : `카드를 바꿨습니다. 다만 결제는 되지 않았습니다: ${charge.message}`
      : '카드를 바꿨습니다. 다음 결제부터 새 카드로 결제됩니다.',
    data: {
      card_changed: true,
      charge,
      subscription: await readPublicSubscription(env, sub.id),
    },
  });
}

// 구독 이어받기 뒤 안내 — 결제는 하지 않는다. 다음에 나가는 결제부터 새 카드다 (상태마다 그 결제의 이름이 다르다)
const TAKEOVER_DONE = {
  active: '구독을 이어받았습니다. 다음 결제일부터 내 카드로 결제됩니다.',
  // 해지 예약을 풀고 이어받았을 때 (2026-12-11 대표님 q3 ①) — 풀린 뒤 상태가 active 또는 trialing
  resumed_active: '구독을 이어받았습니다. 해지 예약이 풀려 계속 이용하며, 다음 결제일부터 내 카드로 결제됩니다.',
  resumed_trialing: '구독을 이어받았습니다. 해지 예약이 풀려 계속 이용하며, 첫 결제부터 내 카드로 결제됩니다.',
  trialing: '구독을 이어받았습니다. 첫 결제부터 내 카드로 결제됩니다.',
  past_due:
    '구독을 이어받았습니다. 다음 결제 시도부터 내 카드로 결제됩니다. 바로 결제하려면 「지금 다시 결제」를 눌러 주세요.',
};

/**
 * 해지 예약한 구독인가 — 사용자가 해지(cancel_reason user_request)했고 아직 이용 기간이 남았다(current_period_end > 지금 ·
 * ended_at 없음). 기간이 끝난 구독 · 결제 실패로 해지된 구독(payment_failed — 기간이 이미 지났다) · 환불은 아니다.
 * 하루 한 번 cron(lifecycle.js expireCancelled)은 current_period_end <= 지금 인 해지 구독만 끝낸다 — 여기와 겹치지 않는다.
 */
function isPendingCancel(sub, nowMs) {
  return (
    !!sub &&
    sub.status === 'cancelled' &&
    sub.cancel_reason === 'user_request' &&
    !sub.ended_at &&
    !!sub.current_period_end &&
    Date.parse(sub.current_period_end) > nowMs
  );
}

/**
 * 해지 예약을 풀면 돌아갈 상태 — 해지(handleCancel)는 이전 상태를 남기지 않는다. 그래서 무료 이용 중에 해지했는지만 본다:
 * 첫 달 무료 기록(trial_grants)의 끝(ends_at)이 이 구독의 이번 기간 끝과 같으면 아직 첫 결제 전이다 → trialing, 아니면 active.
 * (재시도 중에 해지한 구독은 기간이 이미 지나 isPendingCancel 이 아니다.) 다음 결제일 = 이번 기간 끝 — 해지 전과 같은 값이다.
 */
async function resumeStatusOf(env, sub) {
  const grant = await selectOne(env, 'trial_grants', {
    company_id: `eq.${sub.company_id}`,
    ends_at: `eq.${sub.current_period_end}`,
    select: 'company_id',
  });
  return grant ? 'trialing' : 'active';
}

/** 이어받은 뒤 글 — 해지 예약을 풀었으면(resume) 그 글로 */
function takeoverDoneMessage(status, resume) {
  return resume
    ? TAKEOVER_DONE[`resumed_${status}`] || TAKEOVER_DONE.resumed_active
    : TAKEOVER_DONE[status] || TAKEOVER_DONE.active;
}

function takeoverRefused(request, env, status, code, message) {
  return jsonResponse(request, env, { success: false, code, message }, status);
}

/**
 * 구독 이어받기 (2026-12-10 대표님 r1 「새 대표가 카드를 등록해 구독을 이어받는 길」).
 * billing.html → 토스 requestBillingAuth(카드 바꾸기와 같은 창) → billing.html?card=take&authKey&customerKey →
 * 여기로 { auth_key, customer_key }.
 *
 *   누가: 그 팩토리의 지금 대표만 (실장 · 직원 403 not_owner). 열기 전이면 관리자만 (takeoverOpen).
 *   무엇을: 살아 있는(active · past_due · trialing) 팩토리 구독의 결제자를 나로 — user_id · 고객 키 · 빌링키를 바꾼다.
 *           살아 있는 구독이 없고 해지 예약한 구독(isPendingCancel)이 있으면 그 구독을 — 해지 예약을 풀고 이어받는다
 *           (2026-12-11 대표님 q3 ①): 해지가 바꾼 칸만 되돌린다 — status(resumeStatusOf) · cancel_at · cancel_reason 비움 ·
 *           next_charge_at = 이번 기간 끝. 기간이 끝난 구독은 대상이 아니다.
 *           등급 · 금액 · 이용 기간 · 다음 결제일 · 재시도 횟수는 그대로. 이어받는 순간 결제하지 않는다
 *           (재시도 중이면 다음 재시도부터 새 카드 — 바로 내려면 「지금 다시 결제」).
 *           옛 대표의 빌링키는 이 구독에서 떨어진다 (새 값으로 덮는다 · 응답 · 로그에 싣지 않는다).
 *           그러면 옛 대표는 탈퇴 판정(account-api withdrawal.js withdrawalGate 의 subscription_holder —
 *           user_id 가 나인, 끝나지 않은 팩토리 구독)에서 더는 막히지 않는다.
 *   거절: 이미 내 카드로 결제하는 구독(already_payer) · 이어받을 구독 없음(no_subscription) · customerKey 가 내 것이 아님 ·
 *         결제 중(잠금) 또는 결과를 아직 모르는 결제가 있음(BUSY — 결제 한 건이 어느 카드로 나갔는지 흐려지지 않게).
 *         막을 것은 모두 토스를 부르기 전에 본다.
 *   겹침(두 번 누름): 바꾸기는 읽은 결제자 그대로일 때만 (user_id 조건). 먼저 끝난 쪽이 이기고, 늦은 쪽은 다시 읽어
 *         이미 내가 결제자면 성공으로 답한다 (늦은 쪽의 빌링키는 쓰지 않는다).
 */
async function handleTakeover(request, env) {
  const user = await verifyJwt(request, env);
  const body = await readJson(request);
  if (!body || typeof body.auth_key !== 'string' || typeof body.customer_key !== 'string') {
    return jsonResponse(request, env, { success: false, message: '필수 필드 누락' }, 400);
  }
  if (!(await takeoverAllowed(request, env))) {
    return takeoverRefused(request, env, 403, 'takeover_closed', '구독 이어받기는 준비 중입니다.');
  }
  const member = await readMembership(env, user.id);
  if (!member || member.company.kind !== 'partner' || member.role !== 'owner') {
    return takeoverRefused(
      request,
      env,
      403,
      'not_owner',
      '팩토리 대표만 구독을 이어받을 수 있습니다.'
    );
  }
  if (body.customer_key !== customerKeyFor(user)) {
    return takeoverRefused(request, env, 400, 'CUSTOMER_KEY_MISMATCH', 'customerKey 불일치');
  }
  let sub = await readOwnSubscription(
    env,
    { company_id: `eq.${member.company.id}` },
    LIVE_SUB_STATUSES
  );
  // 살아 있는 구독이 없으면 해지 예약한 구독 (이용 기간이 남은 것만)
  if (!sub) {
    const pending = await readOwnSubscription(
      env,
      { company_id: `eq.${member.company.id}` },
      ['cancelled'],
      `${SUB_COLUMNS_FOR_CHARGE},cancel_reason,ended_at`
    );
    sub = isPendingCancel(pending, clock.now()) ? pending : null;
  }
  const resume = sub && sub.status === 'cancelled' ? await resumeStatusOf(env, sub) : null;
  if (!sub) {
    return takeoverRefused(request, env, 400, 'no_subscription', '이어받을 구독이 없습니다.');
  }
  if (sub.user_id === user.id) {
    return takeoverRefused(
      request,
      env,
      409,
      'already_payer',
      '이미 내 카드로 결제하는 구독입니다.'
    );
  }
  const busy = () =>
    takeoverRefused(
      request,
      env,
      409,
      'BUSY',
      '결제를 처리하고 있어 지금은 구독을 이어받을 수 없습니다. 잠시 후 다시 시도해 주세요.'
    );
  const locked = sub.charge_lock_until && Date.parse(sub.charge_lock_until) >= clock.now();
  if (locked || sub.charge_order_id) return busy();

  const issued = await issueBillingKey(env, {
    authKey: body.auth_key,
    customerKey: body.customer_key,
  });
  if (!issued || !issued.billingKey) {
    return jsonResponse(
      request,
      env,
      { success: false, message: '카드를 등록하지 못했습니다.' },
      502
    );
  }

  const now = nowIso();
  const rows = await updateBy(
    env,
    'subscriptions',
    {
      id: `eq.${sub.id}`,
      company_id: `eq.${member.company.id}`,
      // 해지 예약을 풀 때는 읽은 그대로(해지 예약 · 기간 남음)일 때만 — 그사이 기간이 끝나 cron 이 닫았으면 바꾸지 않는다
      ...(resume
        ? {
            status: 'eq.cancelled',
            cancel_reason: 'eq.user_request',
            ended_at: 'is.null',
            current_period_end: `gt.${new Date(clock.now()).toISOString()}`,
          }
        : { status: `in.(${LIVE_SUB_STATUSES.join(',')})` }),
      user_id: sub.user_id ? `eq.${sub.user_id}` : 'is.null',
      charge_order_id: 'is.null',
      or: lockFreeFilter(),
    },
    {
      user_id: user.id,
      provider_customer_id: body.customer_key,
      billing_key: issued.billingKey,
      provider_subscription_id: issued.billingKey,
      ...(resume
        ? {
            status: resume,
            cancel_at: null,
            cancel_reason: null,
            next_charge_at: sub.current_period_end,
          }
        : {}),
      updated_at: now,
    }
  );
  const updated = rows && rows.length ? rows[0] : null;
  if (!updated) {
    // 그사이 바뀌었다 — 두 번 누름으로 내가 먼저 이어받았으면 성공, 그 밖(결제 중 · 해지됨)은 다시 시도하게
    const cur = await selectOne(env, 'subscriptions', {
      id: `eq.${sub.id}`,
      select: 'id,user_id,status',
    });
    if (!cur || cur.user_id !== user.id || !LIVE_SUB_STATUSES.includes(cur.status)) return busy();
    return jsonResponse(request, env, {
      success: true,
      message: takeoverDoneMessage(cur.status, resume),
      data: { taken_over: true, subscription: await readPublicSubscription(env, sub.id) },
    });
  }
  console.log(`[payments] subscription taken over: sub=${sub.id} company=${member.company.id} user=${user.id}`);

  // 업체 이력 — 결제자가 바뀐 것만 (누구에게서인지 · 카드는 싣지 않는다). 실패해도 이어받기는 그대로
  await bestEffort('company event', () =>
    insertOne(env, 'company_events', {
      company_id: member.company.id,
      actor_user_id: user.id,
      actor_kind: 'member',
      type: 'subscription_taken_over',
      subject_type: 'company',
      subject_id: member.company.id,
      payload: {
        plan: updated.plan || sub.plan,
        status: updated.status || resume || sub.status,
        ...(resume ? { resumed: true } : {}),
      },
    })
  );

  const status = updated.status || resume || sub.status;
  const message = takeoverDoneMessage(status, resume);
  return jsonResponse(request, env, {
    success: true,
    message,
    data: { taken_over: true, subscription: await readPublicSubscription(env, sub.id) },
  });
}

async function handleCancel(request, env) {
  const user = await verifyJwt(request, env);
  const body = (await readJson(request)) || {};
  const filter = await ownSubscriptionFilter(env, user);
  if (!filter) return notOwner(request, env);
  // 결제 실패로 재시도 중(past_due)인 구독도 해지할 수 있다 — 해지하면 더는 결제하지 않는다.
  // 무료 이용 중(trialing)에 해지하면 첫 결제 없이, 무료 기간 끝까지 쓰고 끝난다.
  const sub = await readOwnSubscription(env, filter, ['active', 'past_due', 'trialing'], '*');
  if (!sub) {
    return jsonResponse(
      request,
      env,
      { success: false, message: '활성 Toss 구독이 없습니다.' },
      400
    );
  }
  // 결제 중(잠금)이면 해지하지 않는다 — 그 결제가 성공하면 해지가 덮인다.
  const cancelled = await updateBy(
    env,
    'subscriptions',
    {
      id: `eq.${sub.id}`,
      status: 'in.(active,past_due,trialing)',
      or: lockFreeFilter(),
    },
    {
      status: 'cancelled',
      cancel_reason: 'user_request',
      cancel_at: sub.current_period_end,
      next_charge_at: null,
      updated_at: nowIso(),
    }
  );
  if (!cancelled || !cancelled.length) {
    return jsonResponse(
      request,
      env,
      { success: false, message: '결제를 처리하고 있습니다. 잠시 후 다시 시도해 주세요.' },
      409
    );
  }

  // 등급은 지금 내리지 않는다 — 이번 기간까지는 이미 낸 값이다 (약관 제9조).
  // 기간이 끝나면 하루 한 번 도는 cron(lifecycle.js expireCancelled)이 내린다.
  // 결제로 받은 등급(tier_source='subscription')일 때만. 업체 구독은 그때 업체를 closed 로.
  console.log(`Toss subscription cancelled: user=${user.id} reason=${body.reason || '-'}`);
  const pastDue = sub.status === 'past_due';
  const wasTrial = sub.status === 'trialing';
  return jsonResponse(request, env, {
    success: true,
    message: pastDue
      ? '구독이 해지되었습니다. 더 이상 결제를 시도하지 않습니다.'
      : wasTrial
        ? '구독이 해지되었습니다. 결제 없이 무료 기간이 끝나면 종료됩니다.'
        : '구독이 현재 기간 종료 후 취소됩니다.',
    data: { cancel_at: sub.current_period_end, past_due: pastDue, trial: wasTrial },
  });
}

/**
 * 관리자 환불 — 결제 1건 (payment_history.id).
 * 본문: { payment_id, override?: true, reason?: string }
 * 조건(결제 후 7일 이내 · 크레딧 미사용)을 벗어나면 409 + reasons. override:true 로 다시 보내야 한다.
 */
async function handleAdminRefund(request, env) {
  const admin = await verifyAdmin(request, env);
  const body = (await readJson(request)) || {};
  const result = await refundPayment(env, {
    paymentId: body.payment_id,
    adminId: admin.id,
    override: body.override === true,
    reason: typeof body.reason === 'string' ? body.reason.slice(0, 200) : undefined,
  });
  return jsonResponse(request, env, {
    success: true,
    message: result.override_used ? '관리자 예외로 환불했습니다.' : '환불했습니다.',
    data: result,
  });
}

// 토스 웹훅.
//
// 이 워커가 받는 이벤트는 PAYMENT_STATUS_CHANGED 하나다 (자동결제는 승인 때는 오지 않고,
// 취소처럼 결제 상태가 바뀔 때 온다). 이 이벤트에는 서명 헤더가 없다
// (tosspayments-webhook-signature 는 지급대행 payout.changed · seller.changed 에만 붙는다).
// 그래서 본문은 믿지 않고, 본문의 paymentKey 로 결제 조회 API 를 시크릿 키로 다시 불러
// 그 응답만 기록한다. 토스에 없는 결제거나 주문번호·금액이 다르면 401.
//   https://docs.tosspayments.com/reference/using-api/webhook-events
//   https://docs.tosspayments.com/guides/v2/get-started/llms-quick-reference
//
// 그 밖의 이벤트는 기록하지 않고 200 으로 넘긴다 — 2xx 가 아니면 토스가 최대 7회 다시 보낸다.
async function handleWebhook(request, env) {
  const text = await readTextLimited(request, WEBHOOK_MAX_BYTES);
  if (text === null) {
    return jsonResponse(request, env, { status: 'payload_too_large' }, 413);
  }
  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }
  if (!payload || typeof payload !== 'object') {
    return jsonResponse(request, env, { status: 'invalid_payload' }, 400);
  }

  const eventType = payload.eventType;
  if (eventType === 'DEPOSIT_CALLBACK') return handleDepositCallback(request, env, payload);
  if (eventType !== 'PAYMENT_STATUS_CHANGED') {
    console.log(`Toss webhook ignored: type=${String(eventType || '-').slice(0, 64)}`);
    return jsonResponse(request, env, { status: 'ignored' });
  }

  const posted = payload.data || {};
  const paymentKey = posted.paymentKey;
  if (typeof paymentKey !== 'string' || !paymentKey || paymentKey.length > 200) {
    return jsonResponse(request, env, { status: 'invalid_payload' }, 400);
  }

  let payment;
  try {
    payment = await getPayment(env, paymentKey);
  } catch (e) {
    // 토스에 없는 결제 = 토스가 보낸 웹훅이 아니다.
    // 그 밖의 오류(토스 장애 등)는 그대로 던져 2xx 가 아니게 한다 → 토스가 다시 보낸다.
    if (e instanceof TossError && e.statusCode === 404) {
      return jsonResponse(request, env, { status: 'unverified' }, 401);
    }
    throw e;
  }
  if (
    !payment ||
    payment.paymentKey !== paymentKey ||
    payment.orderId !== posted.orderId ||
    payment.totalAmount !== posted.totalAmount
  ) {
    return jsonResponse(request, env, { status: 'unverified' }, 401);
  }

  // 수주 결제면 결제 기록 · 수금 줄을 고친다 — 같은 상태가 다시 와도 그대로라, 기록(아래)보다 먼저 한다
  // (반영이 실패하면 2xx 가 아니게 되어 토스가 다시 보낸다)
  await applyOrderPaymentWebhook(env, payment);
  // 크레딧 충전이면 충전 줄을 맞춘다 (승인 응답이 끊긴 결제 · 결제사에서 한 취소) — 같은 상태는 다시 와도 그대로
  await applyTopupWebhook(env, payment);

  // 같은 결제의 같은 상태는 한 번만 남긴다. 조회한 값으로 만든다 (본문 값이 아니라).
  const eventId = `${payment.paymentKey}:${payment.status}:${payment.lastTransactionKey || '-'}`;

  const existing = await selectOne(env, 'payment_events', {
    provider: 'eq.toss',
    event_id: `eq.${eventId}`,
    select: 'id',
  });
  if (existing) {
    return jsonResponse(request, env, { status: 'duplicate' });
  }
  await insertOne(env, 'payment_events', {
    provider: 'toss',
    event_id: eventId,
    event_type: eventType,
    payload: { eventType, data: payment },
  });
  console.log(`Toss webhook: type=${eventType} id=${eventId}`);
  return jsonResponse(request, env, { status: 'ok' });
}

/**
 * 가상계좌 입금 알림 (DEPOSIT_CALLBACK) — 본문에는 paymentKey 가 없다. orderId 로 결제 조회 API 를 다시 불러 그 값을 믿는다.
 * 수주 결제가 아니면 넘긴다.
 */
async function handleDepositCallback(request, env, payload) {
  const orderId = payload.orderId;
  if (typeof orderId !== 'string' || !orderId.startsWith(ORDER_PAY_PREFIX) || orderId.length > 64) {
    return jsonResponse(request, env, { status: 'ignored' });
  }
  let payment;
  try {
    payment = await getPaymentByOrderId(env, orderId);
  } catch (e) {
    if (e instanceof TossError && e.statusCode === 404) {
      return jsonResponse(request, env, { status: 'unverified' }, 401);
    }
    throw e;
  }
  if (!payment || payment.orderId !== orderId) {
    return jsonResponse(request, env, { status: 'unverified' }, 401);
  }
  const applied = await applyOrderPaymentWebhook(env, payment);
  return jsonResponse(request, env, { status: applied ? 'ok' : 'ignored' });
}

// ===== 수주 결제 (src/order-pay.js) =====

async function handleOrderCheckout(request, env) {
  const user = await verifyJwt(request, env);
  const body = (await readJson(request)) || {};
  return jsonResponse(request, env, {
    success: true,
    data: await startCheckout(env, { user, body }),
  });
}

async function handleOrderConfirm(request, env) {
  const user = await verifyJwt(request, env);
  const body = (await readJson(request)) || {};
  return jsonResponse(request, env, {
    success: true,
    data: await confirmCheckout(env, { user, body }),
  });
}

// ===== 크레딧 충전 (src/topup.js) =====

/** 로그인 + (고객에게 열기 전이면) 관리자만 */
async function topupUser(request, env) {
  if (topupOpen(env)) return verifyJwt(request, env);
  try {
    return await verifyAdmin(request, env);
  } catch (e) {
    if (e instanceof AuthError && e.statusCode === 403) {
      throw new TopupError(403, 'topup_closed', '크레딧 충전은 준비 중입니다.');
    }
    throw e;
  }
}

async function handleTopupPacks(request, env) {
  return jsonResponse(request, env, { success: true, data: { packs: await listPacks(env), open: topupOpen(env) } });
}

async function handleTopupList(request, env) {
  const user = await topupUser(request, env);
  return jsonResponse(request, env, { success: true, data: await listTopups(env, user) });
}

async function handleTopupCheckout(request, env) {
  const user = await topupUser(request, env);
  const body = (await readJson(request)) || {};
  return jsonResponse(request, env, { success: true, data: await startTopup(env, { user, body }) });
}

async function handleTopupConfirm(request, env) {
  const user = await topupUser(request, env);
  const body = (await readJson(request)) || {};
  return jsonResponse(request, env, { success: true, data: await confirmTopup(env, { user, body }) });
}

async function handleTopupCancel(request, env) {
  const user = await topupUser(request, env);
  const body = (await readJson(request)) || {};
  return jsonResponse(request, env, { success: true, data: await cancelTopup(env, { user, body }) });
}

async function handleTopupRefundRequest(request, env) {
  const user = await topupUser(request, env);
  const body = (await readJson(request)) || {};
  return jsonResponse(request, env, { success: true, data: await requestRefund(env, { user, body }) });
}

async function handleAdminTopups(request, env) {
  await verifyAdmin(request, env);
  return jsonResponse(request, env, { success: true, data: await adminListTopups(env) });
}

async function handleAdminTopupRefund(request, env) {
  const admin = await verifyAdmin(request, env);
  const body = (await readJson(request)) || {};
  return jsonResponse(request, env, { success: true, data: await adminRefund(env, { admin, body }) });
}

async function handleAutoGet(request, env) {
  const user = await topupUser(request, env);
  return jsonResponse(request, env, { success: true, data: await getAuto(env, user) });
}

async function handleAutoSave(request, env) {
  const user = await topupUser(request, env);
  const body = (await readJson(request)) || {};
  return jsonResponse(request, env, { success: true, data: await saveAuto(env, { user, body }) });
}

async function handleAutoCard(request, env) {
  const user = await topupUser(request, env);
  const body = (await readJson(request)) || {};
  return jsonResponse(request, env, { success: true, data: await saveCard(env, { user, body }) });
}

// ===== 라우터 =====

const ROUTES = [
  {
    method: 'GET',
    path: '/health',
    handler: (req, env) =>
      jsonResponse(req, env, { status: 'ok', service: 'dadam-payments-api', worker: true }),
  },
  { method: 'GET', path: '/plans', handler: handlePlans },
  { method: 'GET', path: '/subscription', handler: handleSubscription },
  { method: 'POST', path: '/issue-billing-key', handler: handleIssueBillingKey },
  { method: 'POST', path: '/subscription/retry', handler: handleRetry },
  { method: 'POST', path: '/subscription/card', handler: handleCardChange },
  { method: 'POST', path: '/subscription/takeover', handler: handleTakeover },
  // 예전 「수동 재시도」 경로. 잠금 없는 결제 길을 남기지 않으려고 같은 처리로 보낸다.
  { method: 'POST', path: '/charge', handler: handleRetry },
  { method: 'POST', path: '/cancel', handler: handleCancel },
  { method: 'POST', path: '/admin/refund', handler: handleAdminRefund },
  { method: 'POST', path: '/order-payments/checkout', handler: handleOrderCheckout },
  { method: 'POST', path: '/order-payments/confirm', handler: handleOrderConfirm },
  { method: 'POST', path: '/webhook', handler: handleWebhook },
  { method: 'GET', path: '/credit-topups/packs', handler: handleTopupPacks },
  { method: 'GET', path: '/credit-topups', handler: handleTopupList },
  { method: 'POST', path: '/credit-topups/checkout', handler: handleTopupCheckout },
  { method: 'POST', path: '/credit-topups/confirm', handler: handleTopupConfirm },
  { method: 'POST', path: '/credit-topups/cancel', handler: handleTopupCancel },
  { method: 'POST', path: '/credit-topups/refund-request', handler: handleTopupRefundRequest },
  { method: 'GET', path: '/credit-topups/auto', handler: handleAutoGet },
  { method: 'POST', path: '/credit-topups/auto', handler: handleAutoSave },
  { method: 'POST', path: '/credit-topups/auto/card', handler: handleAutoCard },
  { method: 'GET', path: '/admin/credit-topups', handler: handleAdminTopups },
  { method: 'POST', path: '/admin/credit-topups/refund', handler: handleAdminTopupRefund },
];

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return handleOptions(request, env);

    const url = new URL(request.url);
    const route = ROUTES.find((r) => r.method === request.method && r.path === url.pathname);
    if (!route) {
      return jsonResponse(request, env, { success: false, message: 'Not found' }, 404);
    }

    try {
      return await route.handler(request, env);
    } catch (err) {
      if (err instanceof AuthError) {
        return jsonResponse(
          request,
          env,
          { success: false, message: err.message },
          err.statusCode || 401
        );
      }
      if (err instanceof OrderPayError) {
        return jsonResponse(
          request,
          env,
          { success: false, code: err.code, message: err.message, ...err.extra },
          err.statusCode
        );
      }
      if (err instanceof TopupError) {
        return jsonResponse(
          request,
          env,
          { success: false, code: err.code, message: err.message, ...err.extra },
          err.statusCode
        );
      }
      if (err instanceof RefundError) {
        return jsonResponse(
          request,
          env,
          { success: false, code: err.code, message: err.message, ...err.extra },
          err.statusCode
        );
      }
      if (err instanceof TossError) {
        return jsonResponse(
          request,
          env,
          { success: false, code: err.code, message: err.message },
          err.statusCode
        );
      }
      if (err instanceof DbError) {
        console.error('DB error:', err.message);
        return jsonResponse(request, env, { success: false, message: 'DB 오류' }, err.statusCode);
      }
      console.error('Unhandled:', err && err.stack ? err.stack : String(err));
      return jsonResponse(request, env, { success: false, message: '서버 오류' }, 500);
    }
  },

  /**
   * 하루 한 번 (wrangler.toml [triggers]). 정기 결제 · 실패 재시도 · 해지 만료.
   * 기준 시각은 cron 이 잡힌 시각(scheduledTime) — 재시도 「1일 뒤 · 3일 뒤」가 다음 cron 과 딱 맞는다.
   */
  async scheduled(controller, env, ctx) {
    const nowMs = Number(controller && controller.scheduledTime) || Date.now();
    // 10분마다 — 크레딧 자동충전만 (DB 0095)
    if (controller && controller.cron === AUTO_TOPUP_CRON) {
      ctx.waitUntil(
        runAutoTopups(env, nowMs).catch((e) => {
          console.error('[payments] auto topup failed:', e && e.message ? e.message : String(e));
        })
      );
      return;
    }
    // 충전 크레딧이 30일 뒤 끝나면 알림 (약관 제7조의2 3호)
    ctx.waitUntil(
      expiringNotices(env, nowMs).catch((e) => {
        console.error('[payments] topup expiring notice failed:', e && e.message ? e.message : String(e));
      })
    );
    ctx.waitUntil(
      runDailyLifecycle(env, nowMs).catch((e) => {
        console.error('[payments] lifecycle failed:', e && e.message ? e.message : String(e));
      })
    );
    // 크레딧 충전 — 쓸 수 있는 기간(5년)이 끝난 충전분을 닫는다 (DB 0093 topup_expire)
    ctx.waitUntil(
      expireTopups(env).catch((e) => {
        console.error('[payments] topup expire failed:', e && e.message ? e.message : String(e));
      })
    );
  },
};

/**
 * CD-5: 수주 · 실적 원가.
 *
 * 업무 루프의 마지막 칸. 고객이 확인서를 승인해도 그 다음이 없었다 —
 * design_documents 와 수주를 잇는 경로가 아예 없어 승인 이후는 시스템 밖이었다.
 *
 * 동시에 CD-6 의 "견적·원가 정확도" 를 닫는다. 견적은 스냅샷에 있었지만
 * **실적 원가를 받을 곳이 없어** 대조가 불가능했다.
 */

import {
  selectOne,
  selectMany,
  insertOne,
  updateById,
  restDelete,
  asActor,
  assertDesignAccess,
  designAccess,
  companyAccess,
  hqCompanyId,
  ValidationError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  DbError,
} from './supabase.js';
import { assertCounterparty, NEED_SQL as COUNTERPARTY_NEED_SQL } from './counterparties.js';
import { assertDepositFor } from './order-events.js';
import { assertBalanceFor, installDayOfOrder } from './order-balance.js';
import { assertNotFactoryLed, factoryLeadOf } from './order-factory.js';
import { isMissingRelation } from './work-order-data.js';
import { createSchedules } from './schedules.js';
import { DRAFT_ID_RE } from './planner-drafts.js';
import { EVIDENCE_TYPES, idempotencyKeyOf } from './ledger/checks.js';
import { planStatusChange, requestStatusChange, applyStatusChange, statusPatch, statusClears, assertNoPendingEvent, staleError } from './order-events.js';
import { exVat } from './order-vat.js';

export const ORDER_STATUSES = ['confirmed', 'in_production', 'delivered', 'completed', 'cancelled'];

/**
 * 수주 구분 — 고객(customer) · 거래처(partner, 인테리어 업체). 2026-10-19 대표: 수주에 거래처 칸.
 * 칸은 database/orders-price-tier.sql 로 생긴다. 그 SQL 을 실행하기 전에도 수주 · 목록이 막히지 않게
 * 읽기 · 쓰기마다 칸이 없으면 빼고 다시 한다.
 */
export const PRICE_TIERS = ['customer', 'partner'];

/** 구분 칸이 아직 DB 에 없다 (PostgREST 가 모르는 칸이라고 거절) */
export const isMissingTierColumn = (e) => e instanceof DbError && /price_tier/.test(e.message);

/** 수주 읽기 — 구분 칸까지. 칸이 아직 없으면 빼고 다시 읽는다 */
export async function selectOrders(env, query) {
  try {
    return (await selectMany(env, 'orders', { ...query, select: `${query.select},price_tier` })) || [];
  } catch (e) {
    if (!isMissingTierColumn(e)) throw e;
    return (await selectMany(env, 'orders', query)) || [];
  }
}

/**
 * 고객 · 거래처. 수주에 적힌 구분이 정본이다. 없으면(옛 수주 · SQL 실행 전) 예전처럼
 * 계약금이 거래처 견적과 1,000원 안이면 거래처로 본다.
 */
export function tierOf(order, quote) {
  if (order && PRICE_TIERS.includes(order.price_tier)) return order.price_tier;
  const contract = Number(order && order.contract_amount);
  return quote && quote.partner && Math.abs(contract - Number(quote.partner.total)) < 1000 ? 'partner' : 'customer';
}

/**
 * 원가 분류. 견적(quote)과 **같은 축**으로 나눠야 대조가 의미를 갖는다.
 * 견적은 캐비닛·상판·설비·시공으로 나오므로 자재/부자재/노무/외주/물류/기타로 받는다.
 */
export const COST_CATEGORIES = ['material', 'hardware', 'labor', 'outsourcing', 'logistics', 'other'];

// 경영 대시보드(management/summary.js)도 이 이름을 쓴다 — ERP 화면과 같은 말로 부르게
export const COST_LABELS = {
  material: '자재',
  hardware: '부자재',
  labor: '노무',
  outsourcing: '외주',
  logistics: '물류',
  other: '기타',
};

/** 번호가 겹칠 때 순번을 붙여 다시 넣어 보는 횟수 (첫 번호까지 — '…-A1B2' · '…-A1B2-2' … '…-A1B2-5') */
export const ORDER_NO_TRIES = 5;

/**
 * 수주 번호 'SO-20260809-A1B2' — 'SO-' + 계약한 날(한국 날짜) + 설계 id 앞 4자. 번호는 표 전체에서 하나뿐이다(orders_order_no_key).
 * 같은 설계로 같은 날 다시 계약하거나(취소 → 새 확인서로 다시) 앞 4자가 같은 다른 설계와 겹치면 뒤에 순번을 붙인다 — n 번째(2부터) = '…-A1B2-2'.
 * 모양은 push/messages.js safeOrderNo 가 안다 — 바꾸면 거기도 같이.
 */
export function buildOrderNo(designId, nowMs = Date.now(), n = 1) {
  const day = new Date(nowMs + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  const short = String(designId).replace(/-/g, '').slice(0, 4).toUpperCase();
  return `SO-${day}-${short}${n > 1 ? `-${n}` : ''}`;
}

/** 수주 번호가 겹쳤다 (유니크 orders_order_no_key) — 다른 유니크(같은 문서의 수주 orders_document_id_key)와 가른다 */
const isOrderNoTaken = (e) => e instanceof ConflictError && /order_no/.test(`${e.message} ${typeof e.details === 'string' ? e.details : ''}`);

/** 계약 만들기를 막는 까닭 — 화면이 가르는 code 를 붙인 409 */
function contractError(message, code) {
  const e = new ConflictError(message);
  e.code = code;
  return e;
}

/**
 * 계약을 만들 수 있는 프로젝트인가 — 휴지통에 있거나 보류 · 그만둔 프로젝트면 409 (2026-12-09 — 전에는 서버가 보지 않았다).
 * 프로젝트에 잇지 않은 설계는 묻지 않는다. 휴지통 칸(DB 0096) · 보류 상태(DB 0078) 전이면 그 값이 없어 그대로 지나간다.
 */
async function assertProjectOpen(env, design) {
  if (!design || !design.project_id) return;
  const project = await selectOne(env, 'projects', { id: `eq.${design.project_id}`, select: '*' });
  if (!project) return;
  if (project.trashed_at) {
    throw contractError('휴지통에 있는 프로젝트는 계약을 만들 수 없습니다 — 프로젝트를 되살린 뒤 다시 해 주세요', 'project_trashed');
  }
  if (project.status === 'on_hold') {
    throw contractError('보류한 프로젝트는 계약을 만들 수 없습니다 — 「다시 진행」으로 바꾼 뒤 다시 해 주세요', 'project_on_hold');
  }
  if (project.status === 'cancelled') {
    throw contractError('그만둔 프로젝트는 계약을 만들 수 없습니다 — 「다시 진행」으로 바꾼 뒤 다시 해 주세요', 'project_cancelled');
  }
}

/** 계약 금액 위 끝 — 100억 원 (잘못 누른 자릿수를 막는다) */
const CONTRACT_MAX = 10_000_000_000;

function toAmount(v, field) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new ValidationError(`${field} 는 0 이상의 숫자여야 합니다`);
  return Math.round(n);
}

/**
 * 그 설계의 설치 일정 — 취소하지 않은 설치 일정 가운데 가장 늦은 것 { id, scheduled_at } | null.
 * 일정 표가 없으면(옛 DB) undefined — 설치일 먼저를 묻지 않는다.
 */
async function installOfDesign(env, designId) {
  try {
    return (
      (await selectOne(env, 'design_schedules', {
        design_id: `eq.${designId}`,
        type: 'eq.installation',
        status: 'neq.cancelled',
        select: 'id,scheduled_at',
        order: 'scheduled_at.desc',
      })) || null
    );
  } catch (e) {
    if (isMissingRelation(e)) return undefined;
    throw e;
  }
}

function installError(message, code, details = null) {
  const e = code === 'not_manager' ? new ForbiddenError(message, code) : new ConflictError(message, details);
  e.code = code;
  return e;
}

/**
 * 그 설계로 낸 제작 의뢰에 적힌 설치일 'YYYY-MM-DD' | null (2026-12-08 — 의뢰 전에 설치일을 정한다).
 * 앱 설계로 낸 의뢰 · 그 플래너 설계로 낸 의뢰 가운데 거두지 않은 가장 최근 것. 못 읽으면 null (설치일 창이 비어 뜰 뿐이다)
 */
async function requestInstallDay(env, design) {
  const or = [`design_id.eq.${design.id}`];
  if (design.source === 'planner-lite' && DRAFT_ID_RE.test(String(design.source_ref || '')))
    or.push(`draft_id.eq.${design.source_ref}`);
  try {
    const row = await selectOne(env, 'production_requests', {
      or: `(${or.join(',')})`,
      company_id: `eq.${design.company_id}`,
      status: 'neq.cancelled',
      wanted_done_date: 'not.is.null',
      select: 'wanted_done_date',
      order: 'created_at.desc',
    });
    return (row && row.wanted_done_date) || null;
  } catch (e) {
    if (isMissingRelation(e)) return null;
    throw e;
  }
}

/**
 * 승인된 고객 확인서 → 수주.
 *
 * 멱등하다: 같은 문서로 두 번 부르면 기존 수주를 돌려준다.
 * (DB 의 document_id UNIQUE 가 최후 방어선이고, 여기서는 먼저 조회해 409 를 피한다 — 동시에 두 번이면 먼저 들어간 수주를 돌려준다)
 *
 * 계약의 근거 (2026-12-09): 고객이 승인한 고객 확인서이고, 거두지 않았고(409 document_revoked), 그 설계의 가장 새 판이며
 *   (새 판에 밀렸으면 409 document_superseded), 프로젝트가 휴지통 · 보류 · 그만둠이 아니어야 한다
 *   (409 project_trashed · project_on_hold · project_cancelled). 이미 있는 수주(같은 문서)는 그대로 돌려준다.
 * 수주 번호 (2026-12-09): 번호가 겹치면 순번을 붙여 다시 넣는다 (buildOrderNo — ORDER_NO_TRIES 번까지, 그래도 겹치면 409 order_no_taken).
 *   수주를 못 만들면 이번 요청이 먼저 넣은 설치 일정은 지운다 — 일정만 남지 않는다.
 *
 * 설치일 먼저 (2026-12-08 대표님 「설치일은 수주, 계약금 받기 전에 정해야함」 — 계약 만들 때 필수 · 모든 업체):
 *   그 설계에 설치 일정(취소 아닌 installation)이 없으면 새 수주를 만들지 않는다 — 409 install_date_required.
 *   installAt(설치 일정 scheduled_at — 「YYYY-MM-DDTHH:MM:00+09:00」)을 같이 보내면 그 일정을 먼저 넣고 만든다
 *   (넣기는 일정 규칙 그대로 대표 · 실장만 — 아니면 403 not_manager, 모양 검사도 createSchedules).
 *   이미 있는 수주(같은 문서)는 그대로 돌려준다. 일정 표가 없는 옛 DB 면 묻지 않는다.
 *   돌려주는 install = 이번에 넣은 일정 (알림은 부르는 쪽 — worker.js handleCreateOrder 가 일정 넣기와 같은 길로).
 *
 * 계약 금액 · 수금 일정 (2026-12-08 대표님 「계약 만들기」 창):
 *   contractAmount 를 보내면 그 금액으로 계약한다 (1원 이상 정수). 확인서 합계와 다른 금액은 대표 · 실장만 — 아니면 403 not_manager.
 *   보내지 않으면 확인서 합계 그대로.
 *   새 수주에는 수금 일정 두 줄을 저절로 넣는다 — 계약금 = 계약 금액의 절반(원 아래 버림) · 받기로 한 날 오늘,
 *   잔금 = 나머지 · 받기로 한 날 설치일(없으면 오늘). 수금 표가 없는 옛 DB 면 넣지 않는다. 줄은 수금 칸에서 고칠 수 있다.
 */
export async function createOrderFromDocument(env, { documentId, user, installAt = null, installNotes = null, contractAmount = null, vatIncluded = true, ctx = null, nowMs = Date.now() }) {
  const doc = await selectOne(env, 'design_documents', { id: `eq.${documentId}`, select: '*' });
  if (!doc) throw new NotFoundError('문서를 찾을 수 없습니다');
  // 수주는 업체 구성원 누구나 만든다 — 응답의 계약금 · 수금액은 원가 · 수금 권한으로 가린다
  const { design, money } = await designAccess(env, doc.design_id, user);
  const view = { partner: design.company_id !== (await hqCompanyId(env)) };

  const existing = await selectOne(env, 'orders', { document_id: `eq.${documentId}`, select: '*' });
  if (existing) return { order: orderForViewer(existing, money, view), reused: true };

  // 아무 문서나 수주가 되면 안 된다. 고객이 승인한 확인서만이 계약의 근거다.
  if (doc.doc_type !== 'customer_confirmation') {
    throw new ValidationError('고객 확인서만 수주로 전환할 수 있습니다');
  }
  if (doc.decision !== 'approved') {
    throw new ConflictError('고객이 승인한 확인서만 수주로 전환할 수 있습니다');
  }
  // 승인된 뒤에 거뒀거나 새 판에 밀린 확인서는 계약의 근거가 아니다 (2026-12-09 — 전에는 종류 · 승인만 봤다).
  //   거두기는 승인된 확인서도 거둔다(documents.js revokeDocument — status revoked),
  //   새 판을 내면 승인된 옛 판은 상태를 지킨 채 superseded_by 만 찬다(supersedePriorRevisions)
  if (doc.status === 'revoked') {
    throw contractError('거둔 확인서로는 계약을 만들 수 없습니다 — 확인서를 다시 보내 고객 확인을 받아 주세요', 'document_revoked');
  }
  if (doc.superseded_by || doc.status === 'superseded') {
    throw contractError('고친 확인서가 새로 나와 이 확인서로는 계약을 만들 수 없습니다 — 가장 최근 확인서로 만들어 주세요', 'document_superseded');
  }
  await assertProjectOpen(env, design);

  const totals = doc.totals || {};
  const total = toAmount(totals.total || 0, 'contract_amount');
  if (total <= 0) {
    throw new ValidationError('확인서에 금액이 없어 수주로 전환할 수 없습니다');
  }
  // 부가세 미포함 계약 — 계약 금액이 확인서 합계 ÷ 1.1 (부가세를 받지 않는 계약, 2026-12-08 대표님). 금액이 달라지니 대표 · 실장만
  const noVat = vatIncluded === false;
  if (noVat && !money) throw installError('부가세 미포함 계약은 팩토리 대표 · 실장이 정합니다', 'not_manager');
  const base = noVat ? exVat(total) : total;
  // 계약 금액 — 따로 적지 않으면 확인서 합계(미포함이면 ÷ 1.1). 다른 금액으로 고쳐 적기는 대표 · 실장만
  let contract = base;
  if (contractAmount !== null && contractAmount !== undefined && contractAmount !== '') {
    const n = Number(contractAmount);
    if (!Number.isInteger(n) || n <= 0 || n > CONTRACT_MAX) {
      throw new ValidationError('계약 금액은 1원 이상의 정수여야 합니다', { field: 'contract_amount' });
    }
    if (n !== base && !money) throw installError('계약 금액은 팩토리 대표 · 실장이 고칩니다', 'not_manager');
    contract = n;
  }

  let install = null;
  if ((await installOfDesign(env, doc.design_id)) === null) {
    if (!installAt) {
      // 제작 의뢰에 적은 설치일이 있으면 창에 미리 채우게 실어 준다 (details.install_date)
      const day = await requestInstallDay(env, design);
      throw installError(
        '설치일을 먼저 정해 주세요 — 계약을 만들 때 설치일이 필요합니다',
        'install_date_required',
        day ? { install_date: day } : null
      );
    }
    if (!money) throw installError('설치일은 팩토리 대표 · 실장이 정합니다', 'not_manager');
    const item = { type: 'installation', scheduled_at: installAt };
    if (typeof installNotes === 'string' && installNotes.trim()) item.notes = installNotes.trim();
    const made = await createSchedules(env, ctx, { designId: doc.design_id, user, body: { items: [item] } });
    install = (made && made.schedules && made.schedules[0]) || null;
  }

  const row = {
    design_id: doc.design_id,
    document_id: doc.id,
    snapshot_id: doc.snapshot_id,
    customer_name: doc.customer_name || null,
    contract_amount: contract,
    // 미포함일 때만 싣는다 — 기본값(포함)은 DB 가 넣는다 (DB 0103)
    ...(noVat ? { vat_included: false } : {}),
    status: 'confirmed',
    created_by: user.id,
    // 업체 · 프로젝트는 설계 것을 그대로 — DB 복합 FK (design_id, company_id) 가 같은 업체만 받는다
    company_id: design.company_id,
    project_id: design.project_id,
  };
  // 구분은 확인서를 낸 금액 종류(고객용 · 거래처용)를 그대로 옮긴다. 칸이 아직 없으면 빼고 넣는다
  const tier = totals.price_tier === 'partner' ? 'partner' : 'customer';
  // 주문한 거래처도 확인서 것을 그대로 (2026-12-02 대표님 「어느 거래처인지 이어지게」 — documents.js issueDocument 가 render_payload.partner 에 적는다).
  //   거래처 칸은 본사 수주에만 (ORDER_HQ_FIELDS) — 거래처 금액은 본사 설계에만 있어 협력업체 확인서에는 없다
  const rpPartner = doc.render_payload && doc.render_payload.partner;
  const partnerId = tier === 'partner' && !view.partner && rpPartner && typeof rpPartner.id === 'string' ? rpPartner.id : null;
  /** 그 번호로 한 번 넣기 — 거래처 · 구분 칸 사정은 예전 그대로 */
  const insertWith = async (orderNo) => {
    const numbered = { order_no: orderNo, ...row };
    try {
      return await insertOne(env, 'orders', { ...numbered, price_tier: tier, ...(partnerId ? { partner_id: partnerId } : {}) });
    } catch (e) {
      // 거래처 줄이 그사이 없어졌다(외래 키) — 거래처 없이 넣는다 (수주는 막지 않는다, 거래처는 수주 창에서 다시 고른다)
      if (partnerId && !isMissingTierColumn(e) && /partner_id/.test(String(e && e.message))) {
        return insertOne(env, 'orders', { ...numbered, price_tier: tier });
      }
      if (!isMissingTierColumn(e)) throw e;
      return insertOne(env, 'orders', numbered);
    }
  };
  let order = null;
  try {
    // 번호가 겹치면 뒤에 순번을 붙여 다시 (ORDER_NO_TRIES 번까지)
    for (let n = 1; n <= ORDER_NO_TRIES && !order; n += 1) {
      try {
        order = await insertWith(buildOrderNo(doc.design_id, nowMs, n));
      } catch (e) {
        if (!isOrderNoTaken(e)) throw e;
      }
    }
    if (!order) throw contractError('수주 번호가 겹쳐 계약을 만들지 못했습니다 — 잠시 뒤 다시 해 주세요', 'order_no_taken');
  } catch (e) {
    // 수주를 못 만들었다 — 이번 요청이 먼저 넣은 설치 일정이 혼자 남지 않게 지운다
    await dropInstall(env, install);
    const dbConflict = e instanceof ConflictError && !e.code;
    // 같은 문서로 동시에 두 번 눌렀다 (유니크 orders_document_id_key) — 먼저 들어간 수주를 그대로 돌려준다 (멱등)
    const first = dbConflict ? await selectOne(env, 'orders', { document_id: `eq.${documentId}`, select: '*' }).catch(() => null) : null;
    if (first) return { order: orderForViewer(first, money, view), reused: true };
    // DB 원문(유니크 위반 글)을 그대로 내보내지 않는다
    if (dbConflict) throw contractError('계약을 만들지 못했습니다 — 목록을 새로 불러온 뒤 다시 해 주세요', 'order_conflict');
    throw e;
  }
  await seedPayments(env, order, user, nowMs);
  return { order: orderForViewer(order, money, view), reused: false, install };
}

/** 이번 요청이 넣은 설치 일정 지우기 — 수주를 못 만들었을 때. 던지지 않는다 (원래 오류가 나가야 한다) */
async function dropInstall(env, install) {
  if (!install || !install.id) return;
  try {
    await restDelete(env, 'design_schedules', { id: `eq.${install.id}` });
  } catch (e) {
    console.warn('[orders] 설치 일정 되돌리기 실패:', e && (e.code || e.statusCode) ? e.code || e.statusCode : 'error');
  }
}

/**
 * 새 수주의 수금 일정 두 줄 — 계약금(절반, 원 아래 버림 · 오늘) · 잔금(나머지 · 설치일, 없으면 오늘). 던지지 않는다 —
 * 수주는 이미 만들어졌다 (같은 문서로 다시 불러도 기존 수주가 돌아와 줄을 두 번 넣지 않는다). 못 넣으면 수금 칸에서 손으로 넣는다.
 */
async function seedPayments(env, order, user, nowMs) {
  const contract = Math.max(0, Number(order && order.contract_amount) || 0);
  const deposit = Math.floor(contract / 2);
  const balance = contract - deposit;
  const today = new Date(nowMs + 9 * 3600 * 1000).toISOString().slice(0, 10);
  try {
    const installDay = (await installDayOfOrder(env, order.id)) || today;
    const base = { order_id: order.id, created_by: (user && user.id) || null };
    if (deposit > 0) await insertOne(env, 'order_payments', { ...base, stage: 'deposit', amount: deposit, due_on: today });
    if (balance > 0) await insertOne(env, 'order_payments', { ...base, stage: 'balance', amount: balance, due_on: installDay });
  } catch (e) {
    if (!isMissingRelation(e)) console.warn('[orders] 수금 일정 넣기 실패:', e && (e.code || e.statusCode) ? e.code || e.statusCode : 'error');
  }
}

/** 원가 · 수금 권한이 있을 때만 싣는 수주 칸 — 계약금 · 수금액 */
export const ORDER_MONEY_FIELDS = Object.freeze(['contract_amount', 'received_amount']);
/** 본사 수주에만 쓰는 칸 — 구분(고객 · 거래처) · 주문한 거래처. 협력업체 수주에는 싣지 않고 받지도 않는다 */
export const ORDER_HQ_FIELDS = Object.freeze(['price_tier', 'partner_id']);

/**
 * 보는 사람에게 맞춘 수주 행.
 *   money 가 아니면(업체 staff) 계약금 · 수금액을 뺀다 — 수주 목록 · 상태 · 날짜 · 메모만 본다.
 *   partner(협력업체 수주)면 구분 · 거래처 칸을 뺀다 — 화면은 칸이 없으면 고칠 곳을 숨긴다.
 */
export function orderForViewer(order, money, { partner = false } = {}) {
  if (!order || (money && !partner)) return order;
  const out = { ...order };
  if (!money) for (const k of ORDER_MONEY_FIELDS) delete out[k];
  if (partner) for (const k of ORDER_HQ_FIELDS) delete out[k];
  return out;
}

// project_id — 화면이 그 프로젝트의 색 띠를 줄에 그린다 (2026-12-08 책갈피 개편)
const ORDER_LIST_SELECT =
  'id,order_no,design_id,project_id,document_id,snapshot_id,customer_name,contract_amount,vat_included,received_amount,status,ordered_at,delivered_at,completed_at,note,created_at';

function orderListQuery() {
  return { select: ORDER_LIST_SELECT, order: 'ordered_at.desc', limit: '200' };
}

/**
 * 수주 목록 — designAccess 와 같은 규칙.
 *   업체 구성원 → 그 업체 수주 전부, 관리자 → 본사 수주 전부, 그 밖에는 내가 만든 본사 설계의 수주.
 *   계약금 · 수금액은 줄마다 원가 · 수금 권한(owner · manager · 본사 주인 · 관리자)이 있을 때만.
 *   구분 · 거래처 칸은 본사 수주에만 (orderForViewer).
 * RLS 는 service_role 에 적용되지 않으므로 여기서 직접 거른다.
 */
export async function listOrders(env, { user, designId }) {
  const query = orderListQuery();
  const hq = await hqCompanyId(env);
  if (designId) {
    const { design, money } = await designAccess(env, designId, user);
    query.design_id = `eq.${designId}`;
    const view = { partner: design.company_id !== hq };
    return (await selectOrders(env, query)).map((o) => orderForViewer(o, money, view));
  }
  const access = await companyAccess(env, user, { hq });
  // 내가 만든 본사 설계 (주인 규칙) — 본사 원가 · 수금 권한이 이미 있으면 따로 볼 것이 없다
  const own = access.money.has(hq) ? [] : await ownHqDesignIds(env, user, hq);
  const or = [];
  if (access.all.size) or.push(`company_id.in.(${[...access.all].join(',')})`);
  if (own.length && !access.all.has(hq)) or.push(`design_id.in.(${own.join(',')})`);
  if (or.length === 0) return [];
  query.or = `(${or.join(',')})`;
  // 업체는 줄마다 권한을 보는 데만 쓰고, 응답 칸은 예전 그대로 둔다
  query.select = `${query.select},company_id`;
  const ownSet = new Set(own);
  return (await selectOrders(env, query)).map((o) => {
    const out = { ...orderForViewer(o, access.money.has(o.company_id) || ownSet.has(o.design_id), { partner: o.company_id !== hq }) };
    delete out.company_id;
    return out;
  });
}

/** 내가 만든 본사 설계 id (예전 수주 목록의 기준) */
async function ownHqDesignIds(env, user, hq) {
  const designs = (await selectMany(env, 'designs', {
    select: 'id',
    user_id: `eq.${user.id}`,
    company_id: `eq.${hq}`,
    limit: '500',
  })) || [];
  return designs.map((d) => d.id);
}

/**
 * 생산 계획 · 월 마감 보고의 입력 — 내가 만든 본사 설계의 수주 (예전 listOrders 와 같은 범위).
 * 계획 · 아침 요약은 본사 Slack 으로 나가므로 본사 수주만 싣는다.
 */
export async function listOwnHqOrders(env, { user }) {
  const hq = await hqCompanyId(env);
  const ids = await ownHqDesignIds(env, user, hq);
  if (ids.length === 0) return [];
  return selectOrders(env, { ...orderListQuery(), company_id: `eq.${hq}`, design_id: `in.(${ids.join(',')})` });
}

/** 'YYYY-MM' 의 다음 달 */
function nextMonthOf(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

/**
 * 본사 월 손익(/production/monthly)의 입력 — 그 달(KST)에 들어온 본사 수주 전부 (누가 만든 설계든).
 * 칸은 listOwnHqOrders 와 같다.
 */
export async function listHqOrdersOfMonth(env, month) {
  const hq = await hqCompanyId(env);
  return selectOrders(env, {
    select: ORDER_LIST_SELECT,
    company_id: `eq.${hq}`,
    and: `(ordered_at.gte.${month}-01T00:00:00+09:00,ordered_at.lt.${nextMonthOf(month)}-01T00:00:00+09:00)`,
    order: 'ordered_at.desc',
    limit: '5000',
  });
}

/** 수주 하나 + 설계 접근 — { order, money }. money: 원가 · 수금 권한 */
export async function orderAccess(env, orderId, user) {
  const order = await selectOne(env, 'orders', { id: `eq.${orderId}`, select: '*' });
  if (!order) throw new NotFoundError('수주를 찾을 수 없습니다');
  const { money } = await designAccess(env, order.design_id, user);
  return { order, money };
}

/**
 * 수주 하나 + 설계 접근 확인. money: 원가 · 수금 · 재작업 비용을 다루는 경로면 true (기본) — 권한이 없으면 403.
 */
export async function loadOwnedOrder(env, orderId, user, { money = true } = {}) {
  const order = await selectOne(env, 'orders', { id: `eq.${orderId}`, select: '*' });
  if (!order) throw new NotFoundError('수주를 찾을 수 없습니다');
  await assertDesignAccess(env, order.design_id, user, { money });
  return order;
}

/** 협력업체 수주인가 (본사 수주가 아니다) — orderForViewer 의 partner */
async function viewOf(env, order) {
  return { partner: order.company_id !== (await hqCompanyId(env)) };
}

/**
 * 수주 상세. 원가 · 마진 · 수금은 원가 · 수금 권한이 있을 때만 — 없으면 수주 기본 정보(계약금 · 수금액 뺀 수주 행)만.
 * money 는 부르는 쪽(worker.js)이 수금 일정 · 재작업 비용을 붙일지 정하는 데 쓴다 (응답에 싣지 않는다).
 */
export async function getOrder(env, { orderId, user }) {
  const { order, money } = await orderAccess(env, orderId, user);
  const view = await viewOf(env, order);
  // 받은 팩토리가 이끄는 수주 — 화면은 상태 바꾸기 · 완료 보고 · 작업 배정을 감추고 팩토리 단계를 읽기만 (2026-12-05 리허설 F30)
  const factory_led = await factoryLeadOf(env, order).catch(() => null);
  if (!money) return { order: orderForViewer(order, false, view), factory_led, money: false };
  const costs = (await selectMany(env, 'order_costs', {
    select: '*',
    order_id: `eq.${orderId}`,
    order: 'created_at.desc',
    limit: '500',
  })) || [];
  const snapshot = await selectOne(env, 'design_snapshots', {
    id: `eq.${order.snapshot_id}`,
    select: 'rev,quote_payload',
  });
  return { order: orderForViewer(order, true, view), factory_led, costs, margin: summarizeMargin(order, costs, snapshot && snapshot.quote_payload), money: true };
}

/**
 * CD-6: 견적 대비 실적.
 * 계약금액(고객이 승인한 금액)에서 실제 나간 원가를 빼 마진을 낸다.
 * 견적 상세(quote.items)가 있으면 함께 실어 항목 단위 비교의 재료로 남긴다.
 */
export function summarizeMargin(order, costs, quote) {
  const list = Array.isArray(costs) ? costs : [];
  const byCategory = {};
  let total = 0;
  for (const c of list) {
    const amt = Number(c.amount) || 0;
    total += amt;
    byCategory[c.category] = (byCategory[c.category] || 0) + amt;
  }
  const contract = Number(order.contract_amount) || 0;
  const received = Number(order.received_amount) || 0;
  const margin = contract - total;

  return {
    contract_amount: contract,
    received_amount: received,
    outstanding: contract - received,
    cost_total: total,
    cost_by_category: byCategory,
    cost_labels: COST_LABELS,
    margin,
    // 계약금액이 0 이면 비율은 의미가 없다 — null 로 두고 화면이 '-' 를 그린다
    margin_rate: contract > 0 ? Math.round((margin / contract) * 1000) / 10 : null,
    // 견적은 VAT 포함 합계다. 원가와 직접 빼면 안 되므로 참고값으로만 싣는다.
    quoted_total: quote && Number.isFinite(Number(quote.total)) ? Number(quote.total) : null,
    quoted_items: quote && Array.isArray(quote.items) ? quote.items.length : 0,
  };
}

/**
 * 수주 고치기. 상태 · 날짜 · 메모 · 구분 · 거래처는 업체 구성원 누구나,
 * 수금액(received_amount)은 원가 · 수금 권한이 있을 때만 (없으면 403). 응답의 계약금 · 수금액도 같은 권한으로 가린다.
 * 구분(price_tier) · 거래처(partner_id)는 본사 수주에만 — 협력업체 수주에 보내면 422 (다른 칸도 쓰지 않는다).
 *
 * 상태는 order-events.js 의 규칙으로만 바뀐다 ({ status, reason }).
 *   바로 바뀌면 다른 칸과 함께 한 번에 쓰고 기록(order_events)을 한 줄 남긴다 → { order, event }
 *   대표 승인이 필요한데 대표가 아니면 요청만 남기고 수주는 손대지 않는다 (같이 보낸 다른 칸도) → { pending: true, event }
 *   승인을 기다리는 요청이 있으면 누구도(대표도) 상태를 못 바꾼다 — 409 pending_exists (먼저 승인 · 반려).
 *   지금 상태와 같은 status 는 바꾸기가 아니다 — 다른 칸만 고친다.
 *   expect_status (AI 비서 승인 카드) — 보낸 사람이 본 상태. 지금 상태가 그것도 아니고 바꿀 상태도 아니면 409 stale
 *   (이미 바꿀 상태면 위처럼 그대로 성공 — 끊겨 다시 보낸 승인이 두 번 바꾸지 않는다).
 */
export async function updateOrder(env, { orderId, user, patch }) {
  const { order, money } = await orderAccess(env, orderId, user);
  if (patch.expect_status !== undefined) {
    if (!ORDER_STATUSES.includes(patch.expect_status)) {
      throw new ValidationError(`expect_status 는 ${ORDER_STATUSES.join(', ')} 중 하나여야 합니다`);
    }
    if (order.status !== patch.expect_status && order.status !== patch.status) throw staleError();
  }
  if (patch.received_amount !== undefined && !money) {
    throw new ForbiddenError('원가 · 수금은 팩토리 대표 · 실장만 볼 수 있습니다');
  }
  const view = await viewOf(env, order);
  if (view.partner && ORDER_HQ_FIELDS.some((k) => patch[k] !== undefined)) {
    throw new ValidationError('팩토리 수주에는 구분(고객 · 거래처) · 거래처를 적지 않습니다');
  }
  const allowed = {};
  let plan = null;

  if (patch.status !== undefined) {
    if (!ORDER_STATUSES.includes(patch.status)) {
      throw new ValidationError(`status 는 ${ORDER_STATUSES.join(', ')} 중 하나여야 합니다`);
    }
    if (patch.status !== order.status) {
      await assertNoPendingEvent(env, order.id);
      await assertDepositFor(env, order, patch.status);
      // 받은 팩토리가 이끄는 수주는 팩토리가 옮긴다 — 설치를 마친 뒤의 「완료」만 (2026-12-05 리허설 F30)
      await assertNotFactoryLed(env, order, patch.status);
      // 잔금이 남았으면 완료로 바꾸지 않는다 — 남은 돈만큼 잔금 일정을 만들고 409 balance_due (2026-12-07 리허설 D1 · D2)
      await assertBalanceFor(env, order, patch.status, user);
      plan = await planStatusChange(env, { order, user, to: patch.status, reason: patch.reason });
      if (plan.pending) {
        return { pending: true, order: null, event: await requestStatusChange(env, { order, user, plan }) };
      }
      // 배송 · 완료로 옮기면 그날을 자동으로 찍는다 (완료일은 DB CHECK 가 요구한다)
      Object.assign(allowed, statusPatch(order, patch.status, patch));
    }
  }
  if (patch.received_amount !== undefined) {
    allowed.received_amount = toAmount(patch.received_amount, 'received_amount');
  }
  for (const k of ['delivered_at', 'completed_at']) {
    if (patch[k] === undefined) continue;
    if (patch[k] === null || patch[k] === '') {
      allowed[k] = null;
      continue;
    }
    const when = new Date(patch[k]);
    if (Number.isNaN(when.getTime())) throw new ValidationError(`${k} 가 올바르지 않습니다`);
    allowed[k] = when.toISOString();
  }
  // 완료를 되돌리면 완료일, 배송에서 생산 중으로 돌아가면 배송일을 지운다 (보낸 날짜보다 앞선다)
  if (plan) Object.assign(allowed, statusClears(plan.from, plan.to));
  if (patch.note !== undefined) {
    allowed.note = patch.note ? String(patch.note).slice(0, 2000) : null;
  }
  if (patch.price_tier !== undefined) {
    if (patch.price_tier !== null && !PRICE_TIERS.includes(patch.price_tier)) {
      throw new ValidationError(`price_tier 는 ${PRICE_TIERS.join(', ')} 중 하나여야 합니다`);
    }
    allowed.price_tier = patch.price_tier;
  }
  // 주문한 거래처 (2단계 — 거래처 파레토). null 이면 뗀다. 수주 업체(본사)의 거래처만
  if (patch.partner_id !== undefined) {
    const p = await assertCounterparty(env, patch.partner_id || null, 'partner', order.company_id);
    allowed.partner_id = p ? p.id : null;
  }

  if (Object.keys(allowed).length === 0) {
    // 지금 상태 그대로 보낸 것뿐이면 바꿀 것이 없다 — 예전처럼 성공으로 돌려준다
    if (patch.status !== undefined) return { pending: false, order: orderForViewer(order, money, view), event: null };
    throw new ValidationError('변경할 필드가 없습니다');
  }
  try {
    if (plan) {
      const { order: changed, event } = await applyStatusChange(env, { order, user, plan, patch: allowed });
      return { pending: false, order: orderForViewer(changed, money, view), event };
    }
    return { pending: false, order: orderForViewer(await updateById(env, 'orders', orderId, allowed), money, view), event: null };
  } catch (e) {
    if (isMissingTierColumn(e)) throw new ValidationError('수주 구분 칸이 아직 DB 에 없습니다 — database/orders-price-tier.sql 을 실행해 주세요');
    if (isMissingRelation(e) && /partner_id/.test(e.message)) throw new ValidationError(COUNTERPARTY_NEED_SQL);
    throw e;
  }
}

/** 같은 수주 · 같은 키로 이미 넣은 원가 줄 (DB 0041 order_costs.idempotency_key) */
function costByKey(env, orderId, key) {
  return selectOne(env, 'order_costs', { order_id: `eq.${orderId}`, idempotency_key: `eq.${key}`, select: '*' });
}

/** 원가 줄 넣기 → { cost, reused } — X-Idempotency-Key 가 같으면 먼저 넣은 줄을 그대로 돌려준다 */
export async function addCost(env, { orderId, user, body, idempotencyKey }) {
  const order = await loadOwnedOrder(env, orderId, user, { money: true });
  const key = idempotencyKeyOf(idempotencyKey);
  if (key) {
    const prev = await costByKey(env, orderId, key);
    if (prev) return { cost: prev, reused: true };
  }
  const category = String(body.category || '').trim();
  if (!COST_CATEGORIES.includes(category)) {
    throw new ValidationError(`category 는 ${COST_CATEGORIES.join(', ')} 중 하나여야 합니다`);
  }
  const row = {
    order_id: orderId,
    category,
    amount: toAmount(body.amount, 'amount'),
    description: body.description ? String(body.description).slice(0, 300) : null,
    vendor_name: body.vendor_name ? String(body.vendor_name).slice(0, 100) : null,
    created_by: user.id,
  };
  // 금액은 부가세 뺀 공급가, 공제되는 부가세는 따로 (database/migrations/0027). 안 보내면 NULL — 「미기재」
  if (body.vat_amount !== undefined && body.vat_amount !== null && body.vat_amount !== '') {
    const vat = Number(body.vat_amount);
    if (!Number.isSafeInteger(vat) || vat < 0) throw new ValidationError('vat_amount 는 0 이상 정수(원)여야 합니다');
    row.vat_amount = vat;
  }
  if (body.evidence_type !== undefined && body.evidence_type !== null && body.evidence_type !== '') {
    if (!EVIDENCE_TYPES.includes(body.evidence_type)) throw new ValidationError(`evidence_type 은 ${EVIDENCE_TYPES.join(', ')} 중 하나여야 합니다`);
    row.evidence_type = body.evidence_type;
  }
  // 돈을 낸 공급처 (2단계 — 외주 성적표). 고르면 이름도 그 공급처로 맞춘다. 수주 업체의 공급처만
  if (body.counterparty_id) {
    const s = await assertCounterparty(env, body.counterparty_id, 'supplier', order.company_id);
    row.counterparty_id = s.id;
    row.vendor_name = s.name;
  }
  if (body.spent_on) {
    const d = new Date(body.spent_on);
    if (Number.isNaN(d.getTime())) throw new ValidationError('spent_on 이 올바르지 않습니다');
    row.spent_on = d.toISOString().slice(0, 10);
  }
  // 지급 예정일 (2단계 — 현금흐름). 낸 날(spent_on)이 비고 이 날이 있으면 아직 안 낸 돈
  if (body.due_on) {
    const d = new Date(body.due_on);
    if (Number.isNaN(d.getTime())) throw new ValidationError('due_on 이 올바르지 않습니다');
    row.due_on = d.toISOString().slice(0, 10);
  }
  if (key) row.idempotency_key = key;
  try {
    // 바꾼 사람 — 원가 줄은 장부 바꾼 기록(ledger_events)에 남는다
    return { cost: await insertOne(asActor(env, user), 'order_costs', row), reused: false };
  } catch (e) {
    // 같은 키로 동시에 두 번 — 먼저 들어간 줄
    if (e instanceof ConflictError && key) {
      const prev = await costByKey(env, orderId, key);
      if (prev) return { cost: prev, reused: true };
    }
    if (isMissingRelation(e) && /due_on/.test(e.message)) throw new ValidationError('지급 예정일 칸이 아직 DB 에 없습니다 — database/management-phase2.sql 을 실행해 주세요');
    throw e;
  }
}

export async function deleteCost(env, { orderId, costId, user }) {
  await loadOwnedOrder(env, orderId, user, { money: true });
  const cost = await selectOne(env, 'order_costs', { id: `eq.${costId}`, select: 'id,order_id' });
  if (!cost || cost.order_id !== orderId) throw new NotFoundError('원가 항목을 찾을 수 없습니다');
  await restDelete(asActor(env, user), 'order_costs', { id: `eq.${costId}` });
  return { deleted: costId };
}

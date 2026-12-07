/**
 * 문서 발행 / 조회 / 고객 열람 · 승인.
 *
 * append-only 다. 재발행하면 새 rev 를 만들고 구 문서는 삭제하지 않고
 * status='superseded' + superseded_by 로 연결한다 (감사 추적 보존).
 * 이미 승인된 문서는 status='approved' 를 유지하고 superseded_by 만 채운다.
 */

import { notifyCustomer } from './push/customer-hooks.js';
import { missingPricesOf } from './quote-sheet.js';
import {
  ValidationError,
  ConflictError,
  NotFoundError,
  GoneError,
  ForbiddenError,
  assertDesignAccess,
  designAccess,
  hqCompanyId,
  insertOne,
  selectOne,
  selectMany,
  updateById,
  updateBy,
} from './supabase.js';
import { sha256Hex } from './util/hash.js';
import { getSnapshotWithDesign, latestHash, quoteForViewer } from './snapshots.js';
import { cleanReason, reasonRequiredError, recordEarlyWorkOrder } from './order-events.js';
import { assertCounterparty } from './counterparties.js';
import {
  generateShareToken,
  hashShareToken,
  hashAccessPin,
  hashIp,
  buildShareUrl,
  shareExpiryIso,
  checkAccessible,
  verifyPin,
  maskName,
} from './share.js';
import { renderCustomerConfirmation } from './templates/customer-confirmation.js';
import { renderWorkOrder } from './templates/work-order.js';
import { renderInstallationOrder } from './templates/installation-order.js';
import { renderSiteOrder } from './templates/site-order.js';
import { getSiteInfo, listSchedulesForDoc } from './site-info.js';
import { gatherWorkOrderPayload, workOrderTotals, collectRenders, collectPhotos, DRAWING_VERSION, hardwareOf } from './work-order-data.js';
import { companySettings } from './production/service.js';
import { hardwareSuppliersOf, hardwareMatchKey, noMaker } from './hardware-names.js';
import { frozenCheckList } from './work/check-items.js';
import { specialNotesOf, withNoteChecks } from './work/special-notes.js';
import { createSignedUrls, RENDERS_BUCKET, SIGNED_URL_TTL_SEC } from './storage.js';
import { designMeasureOf, measureMismatches, toleranceOf } from './company-project-measure.js';
import { recordDocumentIssued } from './reports/service.js';

// CD-4: 설치 작업지시서 추가. 여기만 고치면 안 된다 —
// DB 의 design_documents_doc_type_check 와 renderDocument 분기(아래)가 함께 맞아야 한다.
// 2026-11-17: 철거 지시서 · 납품 지시서 (사장님 「철거 · 납품 지시서를 새로 · 따로 발행」) — DB 0068 이 doc_type 제약에 둘을 더했다.
//   적용 전의 DB 는 둘을 거절한다 → 발행이 409 db_pending (아래 issueDocument).
export const DOC_TYPES = ['customer_confirmation', 'work_order', 'installation_order', 'demolition_order', 'delivery_order'];
const DOC_TYPE_CODE = { customer_confirmation: 'CC', work_order: 'WO', installation_order: 'IO', demolition_order: 'DM', delivery_order: 'DV' };
/** 현장 문서 — 발행 때 현장 정보 · 일정을 문서 안에 고정한다 (설치 · 철거 · 납품) */
export const SITE_DOC_TYPES = Object.freeze(['installation_order', 'demolition_order', 'delivery_order']);
/** 철거 · 납품 지시서 (templates/site-order.js) */
export const SITE_ORDER_TYPES = Object.freeze(['demolition_order', 'delivery_order']);

/**
 * 문서를 낼 수 있는 협력업체 등급 (companies.plan, 2026-11-08 · DB 0047 — manager < expert < agent).
 *   고객 확인서 Manager 이상 · 작업지시서 · 설치 · 철거 · 납품 지시서 Expert 이상 (외주 발주도 Expert 이상 — OUTSOURCE_PLANS).
 * 설계 업체가 다담 공장(hq) · 다담 본사(platform)면 등급을 보지 않는다 (관리자는 본사 설계만 연다 — designAccess).
 * ★ 업체 plan 만 본다 — company_members.role 의 manager(실장)는 등급이 아니다.
 * 막는 것은 새로 내기(issueDocument) · 외주 발주 처리뿐 — 이미 낸 문서 보기 · 인쇄 · 회수 · 고객 링크는 그대로.
 */
export const DOC_PLANS = Object.freeze({
  customer_confirmation: Object.freeze(['manager', 'expert', 'agent']),
  work_order: Object.freeze(['expert', 'agent']),
  installation_order: Object.freeze(['expert', 'agent']),
  demolition_order: Object.freeze(['expert', 'agent']),
  delivery_order: Object.freeze(['expert', 'agent']),
});
/** 외주 발주(reports/outsource.js) — 작업지시서와 같다 */
export const OUTSOURCE_PLANS = DOC_PLANS.work_order;
export const PLAN_REQUIRED_CODE = 'plan_required';
const DOC_LABELS = { customer_confirmation: '고객 확인서', work_order: '작업지시서', installation_order: '설치 지시서', demolition_order: '철거 지시서', delivery_order: '납품 지시서' };

/** DB 가 새 문서 종류를 아직 모른다 (0068 적용 전 — doc_type 제약 23514) → 409 db_pending. 그 밖의 오류는 그대로 */
function docTypePending(e, docType) {
  if (!SITE_ORDER_TYPES.includes(docType) || !/23514/.test(String((e && e.message) || ''))) return e;
  const err = new ConflictError('DB 0068 적용 전입니다 — 철거 · 납품 지시서는 적용 뒤에 낼 수 있습니다');
  err.code = 'db_pending';
  return err;
}
const PLAN_LABELS = { manager: 'Manager', expert: 'Expert', agent: 'Agent' };

/** 순수 판정 — 업체 행 { kind, plan } 이 plans 등급 안인가. 다담 공장 · 본사는 언제나, 모르는 업체 · 등급은 아니다 */
export function companyPlanAllows(company, plans) {
  if (!company) return false;
  if (company.kind === 'hq' || company.kind === 'platform') return true;
  return company.kind === 'partner' && Array.isArray(plans) && plans.includes(company.plan);
}

/**
 * 설계 업체의 등급 확인 — 모자라면 403 plan_required (details { min_plan }).
 * what 은 글에 쓰는 이름 (예: '작업지시서는'), 다담 공장 설계는 업체 행을 읽지 않는다.
 */
export async function assertCompanyPlan(env, companyId, plans, what) {
  if (companyId && companyId === (await hqCompanyId(env))) return;
  const company = companyId
    ? await selectOne(env, 'companies', { id: `eq.${companyId}`, select: 'id,kind,plan' })
    : null;
  if (companyPlanAllows(company, plans)) return;
  const min = plans[0];
  const err = new ForbiddenError(`${what} ${PLAN_LABELS[min]} 등급 팩토리부터 쓸 수 있습니다`, PLAN_REQUIRED_CODE);
  err.details = { min_plan: min };
  throw err;
}

/** 이 설계에 이 종류 문서를 낼 수 있어야 한다 */
export function assertDocPlan(env, design, docType) {
  return assertCompanyPlan(env, design && design.company_id, DOC_PLANS[docType], `${DOC_LABELS[docType]}는`);
}

function todayCompact() {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}

/** 'DD-20260803-A1B2-CC-r1' */
function buildDocNo(designId, docType, rev) {
  const short = String(designId).replace(/-/g, '').slice(0, 4).toUpperCase();
  return `DD-${todayCompact()}-${short}-${DOC_TYPE_CODE[docType]}-r${rev}`;
}

async function nextDocRev(env, designId, docType) {
  const rows = await selectMany(env, 'design_documents', {
    design_id: `eq.${designId}`,
    doc_type: `eq.${docType}`,
    select: 'rev',
    order: 'rev.desc',
    limit: '1',
  });
  return rows && rows.length ? Number(rows[0].rev) + 1 : 1;
}

/** 승인 전 작업지시서의 특기사항 첫 줄 (예전 화면이 직접 적던 문구 그대로) */
export const EARLY_WORK_ORDER_PREFIX = '고객 승인 전 발행 — 사유: ';

/**
 * 고객 확인서 승인 전 작업지시서의 사유. 이 설계에 승인된 확인서가 있으면 null (사유가 필요 없다).
 * 없으면 body.early_reason 이 있어야 한다 — 비면 422 reason_required.
 */
export async function earlyWorkOrderReason(env, { designId, body }) {
  const approved = await selectOne(env, 'design_documents', {
    design_id: `eq.${designId}`,
    doc_type: 'eq.customer_confirmation',
    decision: 'eq.approved',
    select: 'id',
  });
  if (approved) return null;
  const reason = cleanReason(body.early_reason);
  if (!reason) {
    throw reasonRequiredError('고객 확인서 승인 전입니다 — 작업지시서를 먼저 내는 사유(early_reason)를 적어 주세요');
  }
  return reason;
}

/** 특기사항 맨 앞에 승인 전 발행 사유 한 줄 (같이 보낸 특기사항은 그 아래) */
function withEarlyLine(instructions, reason) {
  const rest = typeof instructions === 'string' ? instructions.trim() : '';
  const line = EARLY_WORK_ORDER_PREFIX + reason;
  return rest ? `${line}\n${rest}` : line;
}

/**
 * 고객 확인서 외관 입체도가 빠진 품목 (2026-12-03 견적 정확도 4단계 「ISO 가 빠지면 서버 그림으로 조용히 바뀐다」) —
 *   간편 플래너가 보낸 설계(design.source planner-lite)만 본다. 발행 때 고정한 iso_renders 에 그 품목의 그림이 없으면 한 줄
 *   [{ item_index, name, stale }] (stale = 다른 판의 그림만 있다). 확인서는 막지 않는다 — 정면도로 낸다. 플래너가 아니면 null.
 */
export function drawingMissingOf(design, isoRenders) {
  if (!design || design.source !== 'planner-lite' || !Array.isArray(design.items)) return null;
  const list = Array.isArray(isoRenders) ? isoRenders : [];
  return design.items
    .map((it, i) => ({ it: it || {}, i, r: list.find((x) => x && x.item_index === i) || null }))
    .filter(({ r }) => !(r && r.path))
    .map(({ it, i, r }) => ({ item_index: i, name: String(it.labelName || it.name || `품목 ${i + 1}`).slice(0, 60), stale: !!(r && r.stale) }));
}

/** 지시서 틀 판 — 2 = 원장 그림 중심 재단 · 도어재 발주 (templates/work-order-layout2.js) */
export const SHEET_LAYOUT = 2;

/** 고객 확인서 연출 사진 장수 — 2026-12-07 대표님 「플래너에서 고른 연출컷 1장 고른 것만 넣으면 됨」 (보낸 차례로 첫 장) */
export const CONFIRM_PHOTO_MAX = 1;

/**
 * 문서 종류마다 발행 때 고정하는 칸 — 현장 · 일정 · 그림 · 작업지시서 자료 · 라벨 차례 · 특별 지시 · 필수 확인 목록.
 *   발행(issueDocument)과 간편 플래너 미리보기(planner-preview.js — 저장 없이 같은 틀로 그린다)가 같이 쓴다.
 *   collect(kind, items, by) = 그 종류의 그림 목록 (발행 = design_renders, 미리보기 = 본문의 그림),
 *   site = { site_info, schedules } 를 주면 읽지 않는다 · prevRev false 면 이전 판 차이를 읽지 않는다.
 */
/** 설치 때 챙길 것 — 설계가 속한 팩토리(미리보기는 보낸 팩토리)의 생산 설정. 못 읽으면 빈 목록 */
async function installConsumablesOf(env, { designId, companyId }) {
  try {
    let id = companyId;
    if (!id && designId) {
      const d = await selectOne(env, 'designs', { id: `eq.${designId}`, select: 'company_id' });
      id = d && d.company_id ? d.company_id : null;
    }
    if (!id) return [];
    return (await companySettings(env, id)).settings.install.consumables;
  } catch (err) {
    console.warn('[documents] 설치 때 챙길 것을 읽지 못했습니다 — 빈 목록으로 냅니다:', err && err.message);
    return [];
  }
}

export async function docPayloadOf(env, { docType, snapshot, designId, body = {}, collect = null, site = null, prevRev = true, companyId = null }) {
  const out = {};
  const take = collect || ((kind, items, by) => collectRenders(env, designId, items, kind, by));
  const items = snapshot.design_payload && Array.isArray(snapshot.design_payload.items) ? snapshot.design_payload.items : [];
  const by = { contentHash: snapshot.content_hash || null };
  // CD-4: 설치 작업지시서는 발행 시점의 현장 정보·일정을 **문서 안에 동결**한다.
  // 주소가 나중에 바뀌어도 이미 나간 지시서의 내용은 그대로여야 한다.
  // (현장 정보는 설계에 붙어 있고 스냅샷에는 없다 — 주소 수정이 설계 rev 를
  //  올리면 안 되기 때문이다)
  if (SITE_DOC_TYPES.includes(docType)) {
    out.site_info = site ? site.site_info : await getSiteInfo(env, designId);
    out.schedules = site ? site.schedules : await listSchedulesForDoc(env, designId);
  }
  if (docType === 'customer_confirmation') {
    // 외관 입체도 (2026-12-02 대표님 「확인서 입체도로」) — 플래너가 보낸 ISO 도면을 발행 때 고정. 없으면 칸 없음
    //   2026-12-07 「정면도는 빼자」 — 확인서 외관 도면은 이 입체도만. 입체도가 없는 품목만 서버 그림(정면도 · 코너 아이소)으로 대신한다
    //   (templates/customer-confirmation.js exteriorSheet · 발행 답 drawing_missing).
    //   3D 앞모습 · 속 구조 정면도는 고객 문서에 넣지 않는다 (결정 D6 — 12-07 대표님 「3D는 안넣어도됨」으로 다시 확인)
    const iso = await take('iso', items, by);
    if (iso.some((r) => r.path)) out.iso_renders = iso;
    // 연출 사진 (2026-12-02 대표님 「확인서에 연출사진 칸을 두고 넣어줘. 플래너에서 고른 사진만 넣어줘」) — 이 판과 같이 온 것만 고정, 없으면 칸 없음
    //   2026-12-07 대표님 「플래너에서 고른 연출컷 1장 고른 것만」 — 첫 장(보낸 차례)만 고정
    const photos = collect ? (await take('photo', items, by)).filter((r) => r && r.path) : await collectPhotos(env, designId, by);
    if (photos.length) out.photo_renders = photos.slice(0, CONFIRM_PHOTO_MAX).map((r) => ({ path: r.path, width: r.width || null, height: r.height || null }));
    // 배치 평면은 싣지 않는다 (2026-12-07 넣었다가 같은 날 대표님 「탑뷰는 필요 없음」으로 뺌)
  }
  if (docType === 'installation_order') {
    // 정면 렌더도 발행 때 고정 (2026-11-05 사장님 C · E — 설치 지시서에도 그림). 없으면 빈 목록
    out.renders = await take('front', items, by);
    const iso = await take('iso', items, by);
    if (iso.some((r) => r.path)) out.iso_renders = iso;
    // 상판 탑뷰 · 배치 평면 · 속 구조 정면도 (2026-11-19 사장님 「설치: 배치 평면 · 상판 탑뷰 · 모듈 속 정면도」) — 있을 때만 (다른 판의 그림뿐이면 그 사실만)
    for (const [key, kind] of [['plan_renders', 'plan'], ['layout_renders', 'layout'], ['inside_renders', 'inside']]) {
      const list = await take(kind, items, by);
      if (list.some((r) => r.path || r.stale)) out[key] = list;
    }
    out.drawing_version = DRAWING_VERSION;
    // 챙길 것 (2026-12-04 대표님 「설치 지시서에 챙겨야할 품목 나와야함」) — 이 판부터 낸 문서만 표지에 「챙길 것」 표 (옛 문서는 그대로).
    //   부자재(소모품) 이름은 그 팩토리 생산 설정 「설치 때 챙길 것」을 발행 때 고정한다. 못 읽으면 기본 목록 없이 빈 목록 (표는 그대로)
    out.pack = 1;
    out.install_consumables = await installConsumablesOf(env, { designId, companyId });
  }
  // 납품 지시서 — 벽마다 ISO · 3D 앞모습 (싣는 품목을 그림으로 알아보게), 철거 지시서 — 배치 평면 (2026-11-19). 발행 때 고정
  if (SITE_ORDER_TYPES.includes(docType)) {
    const kinds = docType === 'delivery_order' ? [['renders', 'front'], ['iso_renders', 'iso']] : [['layout_renders', 'layout']];
    for (const [key, kind] of kinds) {
      const list = await take(kind, items, by);
      if (list.some((r) => r.path || r.stale)) out[key] = list;
    }
    out.drawing_version = DRAWING_VERSION;
  }

  // B5: 작업지시서 v2 — 정면 렌더·색 스와치·재단 배치·부재 요약·이전 rev 차이를 발행 시점에 동결한다.
  // 렌더를 다시 찍거나 카탈로그가 바뀌어도 이미 나간 지시서는 그대로여야 한다 (work-order-data.js).
  if (docType === 'work_order') {
    Object.assign(out, await gatherWorkOrderPayload(env, { designId, snapshot, collect: collect || undefined, prevRev }));
  }
  // 주문 거래처 (2026-11-21 사장님 「조절 다리발 · 선반 브라켓 · 걸레받이카바 · 손잡이는 주문 거래처 회사로 해줘」) — 회사를 모르는 철물 줄의
  //   재고 짝 품목 공급처 이름을 발행 때 고정한다 { 'H|분류|품명': 거래처 }. 짝이 없으면 칸째 없다 (옛 문서도 없다 — 품명만)
  //   거래처 이름은 표시용이라 못 읽어도 발행은 된다 (렌더 서명 URL 과 같다 — 품명만 나간다)
  const noMakerRows = docType === 'work_order' && designId ? hardwareOf(snapshot).filter(noMaker) : [];
  if (noMakerRows.length) {
    try {
      const d = await selectOne(env, 'designs', { id: `eq.${designId}`, select: 'company_id' });
      const sup = d && d.company_id ? await hardwareSuppliersOf(env, d.company_id) : new Map();
      const mine = {};
      noMakerRows.forEach((h) => {
        const k = hardwareMatchKey(h.category, h.item);
        if (k && sup.has(k.key)) mine[k.key] = sup.get(k.key);
      });
      if (Object.keys(mine).length) out.hardware_suppliers = mine;
    } catch (err) {
      console.warn('[documents] 주문 거래처를 읽지 못했습니다 — 품명만 싣습니다:', err && err.message);
    }
  }
  // 라벨 번호 차례 — 재단 차례로 고정 (2026-11-05 사장님 A 「재단 차례」 — 원장 1 조각부터). 옛 문서는 이 칸이 없어 자재 행 차례 그대로
  if (docType === 'work_order') out.label_order = 'cut';
  // 지시서 새 판 (2026-11-20 사장님 「작업지시서 미리보기 … 정리」 — templates/work-order-layout2.js). 이 판부터 낸 문서만 새 틀로 그린다
  if (docType === 'work_order') out.sheet_layout = SHEET_LAYOUT;
  // 작업자 필수 확인 목록 — 발행 때의 판을 고정한다 (src/work/check-items.js). 종이 칸과 작업자 포털 체크가 이 목록을 쓴다.
  //   특별 지시(자동 + 사무실 글 body.notes, src/work/special-notes.js)도 이때 고정 — 재단 · 조립 · 설치 지시는 필수 확인 항목으로도 들어간다
  if (docType === 'work_order' || docType === 'installation_order') {
    if (body.notes !== undefined && body.notes !== null && (typeof body.notes !== 'object' || Array.isArray(body.notes))) {
      throw new ValidationError('notes 는 { cut, assembly, door, top, install } 글 묶음이어야 합니다');
    }
    const roles = docType === 'work_order' ? ['cut', 'assembly', 'door', 'top'] : ['install'];
    const notes = specialNotesOf(snapshot, body.notes, { roles, cutPlan: out.cut_plan || null });
    out.special_notes = notes;
    out.check_list = withNoteChecks(frozenCheckList(), notes);
  }
  // 철거 · 납품 지시서 — 필수 확인 목록만 고정한다 (철거 후 사진 · 납품 수량 확인 · 하차 후 사진). 사무실 글은 작업 줄의 메모로 (work_jobs.sheet_memo)
  if (SITE_ORDER_TYPES.includes(docType)) out.check_list = frozenCheckList();
  // 현장 지시서 새 틀 (2026-11-20 사장님 「1.철거 : 배치 평면은 필요없음」 · 「납품 및 시공 : 설치 확인 필요없음, 크기 및 정렬, 정확도 개선」)
  if (SITE_DOC_TYPES.includes(docType)) out.sheet_layout = SHEET_LAYOUT;
  return out;
}

/** 문서 발행. customer_confirmation 이면 평문 토큰을 함께 돌려준다 (1회만). */
export async function issueDocument(env, { user, body }) {
  const docType = body.doc_type;
  if (!DOC_TYPES.includes(docType)) {
    throw new ValidationError(`doc_type 은 ${DOC_TYPES.join(' 또는 ')} 여야 합니다`);
  }
  if (!body.snapshot_id) throw new ValidationError('snapshot_id 가 필요합니다');

  // 설계 접근까지 확인한다 (업체 구성원 누구나 발행한다 — 응답의 totals 는 고객 금액뿐)
  const { snapshot, design } = await getSnapshotWithDesign(env, { snapshotId: body.snapshot_id, user });
  const designId = snapshot.design_id;
  // 협력업체 등급 — 확인서 Manager 이상, 작업지시서 · 설치 지시서 Expert 이상 (DOC_PLANS). 아무것도 쓰기 전에
  await assertDocPlan(env, design, docType);

  // 실측 (2026-12-03 대표님 「실측과 설계가 어긋나면 확인서 발행을 막는다」 · 「철거는 실측 때 확정」 — DB 0089).
  //   실측이 없으면 지금처럼 낸다 (확인서의 「실측 결과에 따라 조정」 문구). 이미 나간 문서는 그대로다
  const measured = docType === 'customer_confirmation' || docType === 'demolition_order' ? await designMeasureOf(env, design) : null;
  if (docType === 'customer_confirmation' && measured && measured.measure) {
    const tolerance = await toleranceOf(env, design.company_id);
    const mismatches = measureMismatches(snapshot.design_payload, measured.measure, tolerance);
    if (mismatches.length) {
      const first = mismatches[0];
      const err = new ValidationError(
        `실측과 설계가 어긋납니다 — ${first.wall} ${first.field === 'length' ? '길이' : '천장 높이'} 설계 ${first.design} · 실측 ${first.measured} (차이 ${first.diff}mm, 허용 ${tolerance}mm). 설계를 실측에 맞춘 뒤 다시 보내 주세요`,
        { mismatches, tolerance },
      );
      err.code = 'measure_mismatch';
      throw err;
    }
  }
  const demolition = measured && measured.measure ? measured.measure.demolition : null;
  if (docType === 'demolition_order' && demolition && demolition.state === 'none') {
    const err = new ConflictError('실측에서 철거 없음으로 확정한 프로젝트입니다 — 철거 지시서를 내지 않습니다');
    err.code = 'no_demolition';
    throw err;
  }

  // 제작 작업지시서는 고객이 확인서를 승인한 뒤가 기본이다. 그 전이면 사유를 받아 기록하고 특기사항에 남긴다
  const earlyReason = docType === 'work_order' ? await earlyWorkOrderReason(env, { designId, body }) : null;

  const rev = await nextDocRev(env, designId, docType);
  const docNo = buildDocNo(designId, docType, rev);

  const customerName =
    typeof body.customer_name === 'string' ? body.customer_name.trim() : '';

  // 확인서는 고객용(기본)과 거래처(인테리어 업체)용 두 가지 금액 중 하나로 낸다.
  // 거래처용은 스냅샷에 함께 계산해 둔 partner 금액을 쓴다 — 옛 스냅샷(partner 없음)이면 거절한다.
  // 거래처 금액은 본사가 거래처에 파는 값이라 본사 견적에만 있다 (다른 업체 견적은 partner: null).
  const priceTier = body.price_tier === 'partner' ? 'partner' : 'customer';
  const baseQuote = snapshot.quote_payload;
  let quoteForDoc = baseQuote;
  if (priceTier === 'partner') {
    if (baseQuote && baseQuote.partner === null) {
      throw new ValidationError('거래처 금액은 본사 견적에만 있습니다');
    }
    if (!baseQuote || !baseQuote.partner) {
      throw new ValidationError('이 스냅샷에는 거래처 금액이 없습니다. 설계·BOM 을 다시 동결한 뒤 발행해 주세요');
    }
    quoteForDoc = { ...baseQuote.partner, method: baseQuote.method, range: null, skipped: baseQuote.skipped || [], tier: 'partner' };
  }
  // 어느 거래처의 확인서인가 (2026-12-02 대표님 「어느 거래처인지 이어지게」) — 거래처 금액 확인서에만, 설계 업체의 「거래처 · 공급처」 거래처.
  //   수주를 만들 때 orders.partner_id 로 옮긴다 (orders.js createOrderFromDocument). 고객 금액 확인서에는 싣지 않는다
  const partner = priceTier === 'partner' && body.partner_id != null && body.partner_id !== ''
    ? await assertCounterparty(env, body.partner_id, 'partner', design.company_id)
    : null;

  const renderPayload = {
    quote: quoteForDoc,
    price_tier: priceTier,
    ...(partner ? { partner: { id: partner.id, name: partner.name } } : {}),
    instructions: earlyReason ? withEarlyLine(body.instructions, earlyReason) : typeof body.instructions === 'string' ? body.instructions : '',
    issued_by: user.email || null,
  };

  Object.assign(renderPayload, await docPayloadOf(env, { docType, snapshot, designId, body }));
  // 철거 지시서 — 실측에서 확정한 철거 범위를 고정한다 (부위 길이 · 메모). 미확정이면 { state: 'unconfirmed' } (지시서에 「실측 전」).
  //   DB 0089 전이면 칸이 없다 (옛 문서와 같다)
  if (docType === 'demolition_order' && measured && measured.ready) {
    renderPayload.demolition = demolition && demolition.state === 'yes' ? demolition : { state: 'unconfirmed' };
  }

  const totals = quoteForDoc
    ? {
        subtotal: quoteForDoc.subtotal,
        vat: quoteForDoc.vat,
        total: quoteForDoc.total,
        // 거래처용일 때만 표시 — 고객용 totals 모양은 예전 그대로
        ...(priceTier === 'partner' ? { price_tier: 'partner' } : {}),
      }
    : {};
  if (docType === 'work_order') {
    Object.assign(totals, workOrderTotals(snapshot, renderPayload.cut_plan));
  }

  const row = {
    design_id: designId,
    snapshot_id: snapshot.id,
    doc_type: docType,
    rev,
    doc_no: docNo,
    status: 'issued',
    title: (typeof body.title === 'string' && body.title.trim()) || snapshot.design_title || '무제 설계',
    customer_name: customerName || null,
    customer_name_masked: customerName ? maskName(customerName) : null,
    render_payload: renderPayload,
    totals,
    content_hash: await sha256Hex(`${snapshot.content_hash}|${docType}|${rev}`),
    created_by: user.id,
  };

  let plainToken = null;
  if (docType === 'customer_confirmation') {
    plainToken = generateShareToken();
    row.share_token_hash = await hashShareToken(env, plainToken);
    row.expires_at = shareExpiryIso(env, body.valid_days);
    if (body.access_pin) {
      // PIN 해시는 document id 를 섞는데 아직 id 가 없다 → 삽입 후 갱신한다
      row.access_pin_hash = 'pending';
    }
  }

  // 승인 전 작업지시서는 문서를 만들기 전에 기록부터 — 기록 없이 지시서만 나가는 일이 없게
  if (earlyReason) await recordEarlyWorkOrder(env, { design, user, reason: earlyReason });

  let created;
  try {
    created = await insertOne(env, 'design_documents', row);
  } catch (e) {
    throw docTypePending(e, docType);
  }

  // PIN 해시를 실제 id 로 다시 계산
  let finalDoc = created;
  if (docType === 'customer_confirmation' && body.access_pin) {
    finalDoc = await updateById(env, 'design_documents', created.id, {
      access_pin_hash: await hashAccessPin(env, created.id, body.access_pin),
    });
  }

  // 같은 종류의 이전 리비전을 자동으로 대체 처리한다.
  //
  // 예전엔 클라이언트가 body.supersedes 를 보낼 때만 돌았는데 어떤 화면도 그 필드를
  // 보내지 않았다. 그래서 확인서를 재발행해도 **구 공유 링크가 계속 살아 있었고**,
  // 고객이 옛 금액의 확인서를 그대로 열 수 있었다. share.js 의 superseded → 410
  // 분기도 도달할 수 없는 죽은 코드였다. (루프 실주행에서 잡힘)
  //
  // 재발행은 본질적으로 구 리비전을 대체하므로 옵션이 아니라 기본 동작이어야 한다.
  const superseded = await supersedePriorRevisions(env, {
    designId,
    docType,
    newDocId: created.id,
    newRev: rev,
  });

  // 다른 종류의 문서를 명시적으로 대체하려는 경우는 그대로 지원한다
  if (body.supersedes) {
    await supersedeDocument(env, { user, documentId: body.supersedes, replacementId: created.id });
  }

  // 보관함: 작업지시서 · 설치 지시서 색인 (실패해도 발행은 그대로). 보고의 업체는 설계의 업체
  await recordDocumentIssued(env, { user, doc: finalDoc, companyId: design.company_id });

  // 고객 앱 알림 — 확인서가 왔다 (앱 계정이 있는 고객만, 던지지 않는다 — 2026-12-07 D5)
  if (docType === 'customer_confirmation') await notifyCustomer(env, { designId, change: 'confirmation', refId: created.id });

  // 단가 없는 줄 (2026-12-03 견적 정확도 2단계 — 합계에 들지 않았다) — 확인서 발행 답에 「단가 없음 n줄」로 알린다. 예전 동결본이면 칸 없음
  const missingPrices = docType === 'customer_confirmation' ? missingPricesOf(baseQuote) : null;
  // 외관 입체도가 빠진 품목 (2026-12-03 견적 정확도 4단계) — 정면도로 냈다고 플래너 발행 답에 「도면 빠짐」으로 알린다
  const drawingMissing = docType === 'customer_confirmation' ? drawingMissingOf(snapshot.design_payload, renderPayload.iso_renders) : null;
  return {
    document: finalDoc,
    // 설계의 업체 · 프로젝트 — 발행 응답에 고객 전용 링크를 같이 알려 줄 때 쓴다 (worker.js handleIssueDocument, 응답에는 싣지 않는다)
    design_ref: { company_id: design.company_id || null, project_id: design.project_id || null },
    ...(missingPrices ? { missing_prices: missingPrices } : {}),
    ...(drawingMissing && drawingMissing.length ? { drawing_missing: drawingMissing } : {}),
    superseded_count: superseded.total,
    // 그중 공유 링크가 실제로 닫힌 수 (승인·반려된 문서는 열람 가능하게 남는다)
    superseded_closed_count: superseded.closed,
    share_token: plainToken,
    share_url: plainToken ? buildShareUrl(env, plainToken) : null,
  };
}

/**
 * 같은 설계·같은 종류의 **이전 리비전**을 전부 대체 처리한다.
 *
 * 상태 처리 규칙: 고객이 이미 결정한 문서(승인/수정요청)는 **상태를 보존**하고
 * `superseded_by` 만 채운다. 그 결정 자체가 감사 기록이라 'superseded' 로 덮으면
 * "고객이 승인했다"·"고객이 반려했다"는 사실이 사라진다.
 * 결정이 없는 문서만 status='superseded' 로 바꿔 공유 링크를 410 으로 만든다.
 */
export async function supersedePriorRevisions(env, { designId, docType, newDocId, newRev }) {
  const base = {
    design_id: `eq.${designId}`,
    doc_type: `eq.${docType}`,
    rev: `lt.${newRev}`,
    superseded_by: 'is.null',
  };

  const decided = await updateBy(
    env,
    'design_documents',
    { ...base, decision: 'not.is.null' },
    { superseded_by: newDocId },
  );
  const undecided = await updateBy(
    env,
    'design_documents',
    { ...base, decision: 'is.null' },
    { superseded_by: newDocId, status: 'superseded' },
  );

  // PostgREST 가 갱신된 행을 돌려줄 때만 정확히 셀 수 있다
  // (restHeaders 의 기본 Prefer 가 return=representation 이라 배열이 온다).
  // 못 세는 상황이면 **0 으로 속이지 않고 null** 을 준다 —
  // 0 은 "대체된 것이 없다"는 뜻이라 옛 링크가 살아 있다는 오해를 부른다.
  const a = Array.isArray(decided) ? decided.length : null;
  const b = Array.isArray(undecided) ? undecided.length : null;
  if (a === null || b === null) return { total: null, closed: null };

  // total  = 대체된 문서 수
  // closed = 그중 **공유 링크가 실제로 닫힌** 수 (status='superseded' 로 바뀐 것).
  //   고객이 승인·반려한 문서는 상태를 보존하므로 링크가 계속 열린다 —
  //   그 문서가 고객이 확인한 원본이고, 수주의 근거이기 때문이다.
  //   둘을 구분하지 않으면 "옛 링크가 닫혔다" 는 잘못된 안내를 하게 된다.
  return { total: a + b, closed: b };
}

/** 구 문서를 대체 처리. 승인 이력은 지우지 않는다. */
export async function supersedeDocument(env, { user, documentId, replacementId }) {
  const doc = await selectOne(env, 'design_documents', { id: `eq.${documentId}`, select: '*' });
  if (!doc) throw new NotFoundError('대체할 문서를 찾을 수 없습니다');
  // 상태만 바꾸고 문서 내용을 돌려주지 않는다 (발행 경로가 결과를 버린다) — 업체 구성원 누구나
  await assertDesignAccess(env, doc.design_id, user, { money: false });

  const patch = { superseded_by: replacementId };
  // 고객이 이미 결정한 문서(승인/수정요청)는 상태를 유지한다.
  // 예전엔 'approved' 만 봤는데, 그러면 **반려된 문서가 'superseded' 로 덮여**
  // "고객이 수정을 요청했다"는 기록이 사라진다. 승인만큼이나 중요한 이력이다.
  // 상태만 바꾼다. share_token_hash 는 그대로 둔다 — 아래 revokeDocument 주석 참조.
  if (!doc.decision) patch.status = 'superseded';

  return updateById(env, 'design_documents', documentId, patch);
}

export async function revokeDocument(env, { user, documentId }) {
  const doc = await selectOne(env, 'design_documents', { id: `eq.${documentId}`, select: '*' });
  if (!doc) throw new NotFoundError('문서를 찾을 수 없습니다');
  // 응답은 id · status 뿐 — 업체 구성원 누구나
  await assertDesignAccess(env, doc.design_id, user, { money: false });

  // ★ share_token_hash 를 NULL 로 지우지 않는다.
  //   지우면 openSharedDocument 의 토큰 조회가 아예 실패해서 404 가 나가고,
  //   checkAccessible 의 revoked/superseded → 410 분기가 죽은 코드가 된다.
  //   고객 입장에서 404 는 "링크를 다시 확인하세요"(오타 의심)로 읽히지만,
  //   실제로는 담당자가 회수한 것이므로 410 "재발급을 요청하세요" 가 맞다.
  //   접근 차단은 status 검사가 하므로 해시를 남겨도 안전하다
  //   (해시는 역산 불가하고, 토큰은 32바이트 랜덤이라 재사용 충돌도 없다).
  return updateById(env, 'design_documents', documentId, { status: 'revoked' });
}

/**
 * 문서 목록. 각 문서가 최신 스냅샷 기준으로 낡았는지(stale) 계산해서 붙인다.
 * ★ 판정은 content_hash 비교로만 한다 — designs.updated_at 은 트리거가 오염시킨다.
 */
export async function listDocuments(env, { designId, user }) {
  // totals 는 고객 금액(공급가 · 부가세 · 합계) · 장수뿐 — 업체 구성원 누구나 본다
  await assertDesignAccess(env, designId, user, { money: false });

  const [docs, newest] = await Promise.all([
    selectMany(env, 'design_documents', {
      design_id: `eq.${designId}`,
      select:
        'id,doc_type,rev,doc_no,status,title,customer_name_masked,totals,expires_at,' +
        'first_viewed_at,view_count,decision,decided_at,signer_name,superseded_by,' +
        'snapshot_id,created_at',
      order: 'created_at.desc',
      limit: '100',
    }),
    latestHash(env, designId),
  ]);

  if (!docs || docs.length === 0) return [];

  // 문서가 참조하는 스냅샷들의 해시를 한 번에 가져온다
  const snapshotIds = [...new Set(docs.map((d) => d.snapshot_id))];
  const snapshots = await selectMany(env, 'design_snapshots', {
    id: `in.(${snapshotIds.join(',')})`,
    select: 'id,rev,content_hash',
  });
  const hashById = new Map((snapshots || []).map((s) => [s.id, s]));

  return docs.map((d) => {
    const snap = hashById.get(d.snapshot_id);
    return {
      ...d,
      snapshot_rev: snap ? snap.rev : null,
      stale: Boolean(newest && snap && snap.content_hash !== newest),
      has_share_link: d.doc_type === 'customer_confirmation' && d.status === 'issued',
    };
  });
}

/**
 * 문서 + 스냅샷 (+ 설계 접근 확인). 업체 구성원 누구나.
 * money(원가 · 수금 권한)를 함께 돌려준다 — 문서를 그대로 내보내는 쪽은 documentForViewer 로 원가 · 마진을 가린다.
 * 인쇄물(확인서 · 작업지시서 · 설치 지시서)은 원가 · 마진을 그리지 않는다.
 */
export async function getDocumentForOwner(env, { documentId, user }) {
  const doc = await selectOne(env, 'design_documents', { id: `eq.${documentId}`, select: '*' });
  if (!doc) throw new NotFoundError('문서를 찾을 수 없습니다');
  const { design, money } = await designAccess(env, doc.design_id, user);
  const snapshot = await selectOne(env, 'design_snapshots', {
    id: `eq.${doc.snapshot_id}`,
    select: '*',
  });
  if (!snapshot) throw new NotFoundError('문서가 참조하는 스냅샷이 없습니다');
  return { doc, snapshot, money, design };
}

/** 문서 행을 그대로 내보낼 때 — 원가 · 수금 권한이 없으면 render_payload.quote 의 원가 · 마진을 뺀다 */
export function documentForViewer(doc, money) {
  if (money || !doc || !doc.render_payload || !doc.render_payload.quote) return doc;
  return { ...doc, render_payload: { ...doc.render_payload, quote: quoteForViewer(doc.render_payload.quote, false) } };
}

/**
 * B5: 인쇄 시점에만 만드는 자료 — 동결된 렌더 경로의 서명 URL (1시간).
 * 버킷·표가 없거나 서명이 실패해도 인쇄는 되어야 한다 → 빈 Map (표지에 "정면 렌더 없음").
 */
const PRINT_RENDER_DOCS = Object.freeze(['work_order', 'installation_order', 'demolition_order', 'delivery_order']);

export async function resolvePrintAssets(env, doc) {
  const rp = doc && doc.render_payload;
  // 그림을 싣는 문서 — 작업지시서 · 설치 · 철거 · 납품 지시서. 고객 확인서는 외관 입체도(iso_renders)만 (2026-12-02)
  if (doc && doc.doc_type === 'customer_confirmation') {
    // 외관 입체도 + 연출 사진 (2026-12-02). 배치 평면은 싣지 않는다 (2026-12-07 대표님 「탑뷰는 필요 없음」)
    const own = (v) => (Array.isArray(v) ? v : []);
    const iso = rp ? [...own(rp.iso_renders), ...own(rp.photo_renders)] : [];
    const isoPaths = iso.map((r) => r && r.path).filter((p) => typeof p === 'string' && p);
    if (isoPaths.length === 0) return { renderUrls: new Map() };
    try {
      return { renderUrls: await createSignedUrls(env, RENDERS_BUCKET, isoPaths, SIGNED_URL_TTL_SEC) };
    } catch (err) {
      console.warn('[documents] 확인서 입체도 서명 URL 실패 — 정면도로 엽니다:', err && err.message);
      return { renderUrls: new Map() };
    }
  }
  const listOf = (v) => (doc && PRINT_RENDER_DOCS.includes(doc.doc_type) && rp && Array.isArray(v) ? v : []);
  // 정면 렌더 + 플래너 ISO 도면 · 상판 탑뷰 (2026-11-05) + 배치 평면 · 속 구조 정면도 (2026-11-19 — 철거 · 납품 지시서도 그림을 싣는다)
  const renders = [...listOf(rp && rp.renders), ...listOf(rp && rp.iso_renders), ...listOf(rp && rp.plan_renders), ...listOf(rp && rp.layout_renders), ...listOf(rp && rp.inside_renders)];
  const paths = renders.map((r) => r && r.path).filter((p) => typeof p === 'string' && p);
  if (paths.length === 0) return { renderUrls: new Map() };
  try {
    return { renderUrls: await createSignedUrls(env, RENDERS_BUCKET, paths, SIGNED_URL_TTL_SEC) };
  } catch (err) {
    console.warn('[documents] 렌더 서명 URL 실패 — 렌더 없이 인쇄합니다:', err && err.message);
    return { renderUrls: new Map() };
  }
}

export function renderDocument(doc, snapshot, opts = {}) {
  if (doc.doc_type === 'work_order') return renderWorkOrder(doc, snapshot, opts);
  if (doc.doc_type === 'installation_order') return renderInstallationOrder(doc, snapshot, opts);
  if (SITE_ORDER_TYPES.includes(doc.doc_type)) return renderSiteOrder(doc, snapshot, opts);
  return renderCustomerConfirmation(doc, snapshot, opts);
}

// ===== 공개(비로그인) 경로 =====

async function logAccess(env, documentId, event, request) {
  try {
    await insertOne(env, 'document_access_log', {
      document_id: documentId,
      event,
      ip_hash: await hashIp(env, request),
      user_agent: (request.headers.get('User-Agent') || '').slice(0, 500),
    });
  } catch (e) {
    // 로그 실패가 열람을 막아서는 안 된다
    console.error('access log failed:', e && e.message);
  }
}

/**
 * 공유 토큰으로 문서를 연다.
 * 토큰 자체는 해시 조회라 타이밍 공격이 무의미하다.
 */
export async function openSharedDocument(env, request, { token, pin }) {
  if (!token) throw new ValidationError('공유 토큰이 없습니다');

  const tokenHash = await hashShareToken(env, token);
  const doc = await selectOne(env, 'design_documents', {
    share_token_hash: `eq.${tokenHash}`,
    select: '*',
  });

  if (!doc) {
    await logAccess(env, null, 'not_found', request);
    throw new NotFoundError('링크를 찾을 수 없습니다');
  }

  return openDocument(env, request, doc, { pin });
}

/**
 * 이미 찾은 문서 줄을 연다 — 기한 · 회수 · PIN(잠금 포함) 확인, 동결본 읽기, 열람 흔적.
 * 확인서 공유 링크(openSharedDocument)와 고객 전용 링크(src/customer-link.js — 그 프로젝트의 확인서인지는 부르는 쪽이 본다)가 같이 쓴다.
 * viaLink (2026-12-07 대표님 결정 12 「고객 링크가 살아 있는 동안 보기 · 인쇄는 계속, 승인은 지금처럼 14일 안에만」):
 *   살아 있는 고객 전용 링크로 **보기만** 할 때 true — 「기한 지남」만 건너뛴다. 회수 · 새 판에 밀림 · PIN · 잠금은 그대로 막는다.
 *   답하기(recordDecisionForDocument)는 viaLink 없이 열어 기한이 지나면 예전처럼 410 이다.
 * @param {object} doc  design_documents 줄 전체 (select *)
 */
export async function openDocument(env, request, doc, { pin, viaLink = false } = {}) {
  const access = checkAccessible(doc);
  if (!access.ok && !(viaLink === true && access.reason === 'expired')) {
    await logAccess(env, doc.id, access.reason === 'expired' ? 'expired' : 'view', request);
    throw new GoneError(
      access.reason === 'expired'
        ? '링크 유효기간이 지났습니다. 담당자에게 재발급을 요청해 주세요.'
        : '더 이상 유효하지 않은 링크입니다. 최신 확인서를 요청해 주세요.',
    );
  }

  const pinResult = await verifyPin(env, doc, pin);
  if (pinResult.patch) {
    await updateById(env, 'design_documents', doc.id, pinResult.patch);
  }
  if (!pinResult.ok) {
    await logAccess(
      env,
      doc.id,
      pinResult.reason === 'pin_locked' ? 'pin_locked' : 'pin_fail',
      request,
    );
    const err = new ForbiddenError(
      pinResult.reason === 'pin_required'
        ? '접근 번호를 입력해 주세요.'
        : pinResult.reason === 'pin_locked'
          ? '접근 시도가 많아 30분간 잠겼습니다.'
          : '접근 번호가 일치하지 않습니다.',
    );
    err.statusCode = pinResult.status;
    err.reason = pinResult.reason;
    throw err;
  }

  const snapshot = await selectOne(env, 'design_snapshots', {
    id: `eq.${doc.snapshot_id}`,
    select: '*',
  });
  if (!snapshot) throw new NotFoundError('문서 내용을 찾을 수 없습니다');

  // 열람 흔적 — 유출 감지에 실용적이다
  await updateById(env, 'design_documents', doc.id, {
    view_count: (doc.view_count || 0) + 1,
    first_viewed_at: doc.first_viewed_at || new Date().toISOString(),
    status: doc.status === 'issued' ? 'viewed' : doc.status,
  });
  await logAccess(env, doc.id, 'view', request);

  return { doc, snapshot };
}

/**
 * 고객 승인/거절 기록.
 * 승인 시점의 문서가 고객이 본 그 문서인지 content_hash 로 재확인한다.
 */
/**
 * CD-6: 수정 요청 사유 코드.
 *
 * 자유 텍스트 메모만으로는 "왜 반려됐는지" 를 집계할 수 없어
 * 승인률 학습의 라벨이 되지 못했다. 코드로 받되 메모는 그대로 병행한다
 * (코드로 안 잡히는 사유가 반드시 나오므로 메모를 없애면 안 된다).
 */
export const DECISION_REASON_CODES = [
  'dimension',   // 치수
  'layout',      // 배치·구성
  'color',       // 색상·마감
  'price',       // 금액
  'schedule',    // 일정·납기
  'other',       // 기타
];

function normalizeReasons(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  for (const raw of input.slice(0, DECISION_REASON_CODES.length)) {
    const code = String(raw || '').trim();
    if (DECISION_REASON_CODES.includes(code)) seen.add(code);
  }
  return [...seen];
}

/**
 * 고객 확인서 「수정 요청」은 없앴다 (2026-12-07 대표님 — 5차 리허설 F13 「바꿔주세요는 제거」): 고칠 것은 업체에 직접 말하고,
 * 업체가 설계를 고쳐 새 판을 낸다. 예전 화면이 보내면 422 change_by_contact. 이미 받은 수정 요청 줄은 그대로 읽힌다.
 */
export function changeByContactError(message = '고칠 것은 업체에 직접 말씀해 주세요 — 업체가 고친 확인서를 다시 보내 드립니다') {
  const e = new ValidationError(message);
  e.code = 'change_by_contact';
  return e;
}

function assertDecision(decision) {
  if (decision === 'rejected') throw changeByContactError();
  if (decision !== 'approved') throw new ValidationError('decision 은 approved 여야 합니다');
}

export async function recordDecision(env, request, { token, pin, decision, signerName, memo, reasons }) {
  assertDecision(decision);
  if (!signerName || !String(signerName).trim()) {
    throw new ValidationError('성함을 입력해 주세요');
  }

  const { doc, snapshot } = await openSharedDocument(env, request, { token, pin });
  return decideOpened(env, request, { doc, snapshot, decision, signerName, memo, reasons });
}

/**
 * 고객 전용 링크로 연 확인서의 승인 · 수정 요청 (src/customer-link.js) — 받는 값 · 확인 · 기록은 recordDecision 과 같다.
 * @param {object} doc  design_documents 줄 전체 (부르는 쪽이 그 프로젝트의 확인서인지 이미 봤다)
 */
export async function recordDecisionForDocument(env, request, { doc: found, pin, decision, signerName, memo, reasons }) {
  assertDecision(decision);
  if (!signerName || !String(signerName).trim()) {
    throw new ValidationError('성함을 입력해 주세요');
  }
  const { doc, snapshot } = await openDocument(env, request, found, { pin });
  return decideOpened(env, request, { doc, snapshot, decision, signerName, memo, reasons });
}

/** 연 문서에 답을 적는다 — 이미 답한 문서 · 내용이 바뀐 문서는 409 */
async function decideOpened(env, request, { doc, snapshot, decision, signerName, memo, reasons }) {
  if (doc.decision) {
    throw new ConflictError('이미 처리된 확인서입니다');
  }

  // 승인은 PIN 이 설정돼 있으면 반드시 통과해야 한다 (openSharedDocument 가 이미 검증)
  const expected = await sha256Hex(`${snapshot.content_hash}|${doc.doc_type}|${doc.rev}`);
  if (expected !== doc.content_hash) {
    throw new ConflictError('문서 내용이 변경되었습니다. 최신 확인서를 요청해 주세요.');
  }

  const updated = await updateById(env, 'design_documents', doc.id, {
    status: decision === 'approved' ? 'approved' : 'rejected',
    decision,
    decided_at: new Date().toISOString(),
    signer_name: String(signerName).trim().slice(0, 100),
    signer_ip_hash: await hashIp(env, request),
    signer_user_agent: (request.headers.get('User-Agent') || '').slice(0, 500),
    render_payload: {
      ...doc.render_payload,
      decision_memo: String(memo || '').slice(0, 2000),
      // CD-6: 집계 가능한 사유 코드. 승인에도 붙을 수 있으나 보통 비어 있다.
      decision_reasons: normalizeReasons(reasons),
    },
  });

  await logAccess(env, doc.id, 'decision', request);
  return { doc: updated, snapshot };
}

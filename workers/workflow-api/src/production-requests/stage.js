/**
 * 제작 의뢰를 받은 팩토리의 진행 단계 · 완료 보고 (DB 0097 — 2026-12-03 대표님 답, 전체 워크플로우 계획 3차).
 *
 *   1) 제작 의뢰를 받은 팩토리가 설치까지 한다. 영업 사원 · 고객 화면은 팩토리 단계를 따라간다.
 *   2) 설치 날은 영업 사원이 정한다 (영업 사원 설계의 설치 일정 — 고객이 「이 날 좋아요 / 바꿔 주세요」를 누르는 그 줄). 팩토리는 읽기만.
 *   3) 제작 시작(accepted) 뒤 팩토리는 고객 이름 · 전화 · 현장 주소를 본다 (영업 사원 프로젝트 → 고객에서 읽어 줄 뿐, 팩토리 쪽에 적지 않는다).
 *   4) 팩토리 완료 보고(메모 · 사진)는 영업 사원과 고객에게 보인다 — 영업 사원 수주의 완료 보고 줄로 남긴다.
 *
 *   POST /factory/production-requests/:id/stage          { stage: in_production | shipped | installed } — 받은 팩토리 대표 · 실장
 *        앞으로만 (건너뛰기는 된다). 완료 보고(done)는 아래 보고 길로만. 받은(accepted) 의뢰만.
 *        → { request_id, work_stage, stage_at, installed_at, done_at, next_stages, order_synced, order_reason, order_status }
 *   POST /factory/production-requests/:id/report/photo   본문 = 사진 (JPEG · PNG) → { photo_path } — 영업 사원 수주의 사진 경로에 올린다
 *   POST /factory/production-requests/:id/report         { note?, photos?: [photo_path] } — 대표 · 실장, 또는 팩토리 프로젝트 담당자
 *        영업 사원 수주에 완료 보고 줄(install_done · 쓴 팩토리 표시)을 남기고 단계를 완료 보고(done)로.
 *        → { id, request_id, kind, note, photo_count, created_at, work_stage, stage_at, installed_at, done_at, order_synced, order_reason, order_status }
 *
 * 영업 사원 수주 맞추기 (managerOrderOf · syncManagerOrder) — 단계 쓰기가 끝난 뒤, 실패해도 단계는 그대로 (order_synced false + 까닭):
 *   생산 중 → 수주 생산 중 · 출고 → 수주 설치 중(delivered) · 설치 완료 · 완료 보고 → 수주 완료. 앞으로만 (이미 그 상태거나 뒤면 그대로).
 *   수주 상태 바꾸기 규칙(order-events.js)을 그대로 쓴다 — 기다리는 승인 요청 · 계약금 · 겹침(stale)이면 옮기지 않는다.
 *   기록 줄의 누른 사람은 그 팩토리 사람, 영업 사원 프로젝트 일지는 「system」(그 업체 구성원이 아니라 이름을 싣지 않는다).
 *
 * DB 0097 전이면 읽기는 예전 그대로, 새 쓰기 길은 409 db_pending.
 * 고객 이름 · 전화 · 주소는 응답에만 — 로그 · 알림 · 일지에 싣지 않는다.
 */

import { notifyCustomer } from '../push/customer-hooks.js';
import { ForbiddenError, NotFoundError, ValidationError, insertOne, selectMany, selectOne, updateBy } from '../supabase.js';
import { companyOf } from '../distribution/company.js';
import { isMissingRelation } from '../work-order-data.js';
import { logAt, logProject } from '../project-log.js';
import { buildMessage } from '../push/messages.js';
import { notifyRoles } from '../push/outbox.js';
import {
  applyStatusChange,
  assertDepositFor,
  assertNoPendingEvent,
  planStatusChange,
  statusPatch,
} from '../order-events.js';
import { INSTALL_PHOTOS_MIN, NOTE_MAX, PHOTOS_MAX, photoPathRe, photosMinError, storeReportPhoto } from '../order-reports.js';
import { balanceDueOf, ensureBalanceSchedule } from '../order-balance.js';
import {
  ACT_ROLES,
  REQUEST_COLUMNS,
  STAGE_COLUMNS,
  STAGE_MOVES,
  conflict,
  guard,
  isUuid,
  later,
  loadRequestStaged,
  nextStagesOf,
  stagePending,
  stageRank,
  stageView,
} from './common.js';

/** 간편 플래너가 보낸 설계 (planner-handoff.js PLANNER_SOURCE 와 같다) */
const PLANNER_SOURCE = 'planner-lite';
/** 단계 → 영업 사원 수주 상태 (order-events.js — delivered 의 화면 이름은 「설치 중」) */
export const ORDER_OF_STAGE = Object.freeze({
  in_production: 'in_production',
  shipped: 'delivered',
  installed: 'completed',
  done: 'completed',
});
/** 수주 상태 차례 (앞으로만 옮긴다) */
const ORDER_RANK = ['confirmed', 'in_production', 'delivered', 'completed'];
const ORDER_COLUMNS = 'id,company_id,project_id,design_id,status,order_no,ordered_at,delivered_at,completed_at';
const ROW_LIMIT = '500';

const uniq = (list) => [...new Set(list.filter(Boolean))];
const inList = (ids) => (ids.length === 1 ? `eq.${ids[0]}` : `in.(${ids.join(',')})`);
const warn = (what, e) =>
  console.warn(`[production] ${what}:`, e && (e.code || e.statusCode) ? e.code || e.statusCode : 'error');

// ── 영업 사원 수주 찾기 ─────────────────────────────────────────

/**
 * 의뢰마다 영업 사원(의뢰한 업체)의 취소 아닌 수주 — Map(의뢰 id → 수주). 가장 새 것.
 *   ① 의뢰의 앱 설계(design_id) 수주
 *   ② 의뢰의 플래너 설계를 앱으로 보낸 설계(designs.source_ref = draft_id)의 수주
 *   ③ 의뢰의 프로젝트(project_id) 수주
 * (②를 ③보다 먼저 본다 — 한 프로젝트에 품목이 여럿이면 프로젝트 수주가 다른 품목의 것일 수 있다)
 */
export async function managerOrdersOf(env, reqs) {
  const out = new Map();
  const list = (reqs || []).filter((r) => r && isUuid(r.company_id));
  if (!list.length) return out;
  const co = inList(uniq(list.map((r) => r.company_id)));
  const draftIds = uniq(list.map((r) => r.draft_id));
  const linked = draftIds.length
    ? (await selectMany(env, 'designs', {
        company_id: co,
        source: `eq.${PLANNER_SOURCE}`,
        // 설계 id 는 영문 · 숫자 · - 만 (DB planner_drafts_id_check) — 따옴표 없이 싣는다
        source_ref: `in.(${draftIds.join(',')})`,
        select: 'id,company_id,source_ref',
        limit: ROW_LIMIT,
      })) || []
    : [];
  const linkedOf = new Map(linked.map((d) => [`${d.company_id}:${d.source_ref}`, d.id]));
  const designIds = uniq([...list.map((r) => r.design_id).filter(isUuid), ...linked.map((d) => d.id)]);
  const projectIds = uniq(list.map((r) => r.project_id).filter(isUuid));
  const live = (key, ids) =>
    ids.length
      ? selectMany(env, 'orders', {
          company_id: co,
          [key]: inList(ids),
          status: 'neq.cancelled',
          select: ORDER_COLUMNS,
          order: 'ordered_at.desc,created_at.desc',
          limit: ROW_LIMIT,
        })
      : [];
  const [byDesign, byProject] = await Promise.all([live('design_id', designIds), live('project_id', projectIds)]);
  for (const r of list) {
    const mine = (o) => o.company_id === r.company_id;
    const viaDraft = r.draft_id ? linkedOf.get(`${r.company_id}:${r.draft_id}`) : null;
    const order =
      (r.design_id && (byDesign || []).find((o) => mine(o) && o.design_id === r.design_id)) ||
      (viaDraft && (byDesign || []).find((o) => mine(o) && o.design_id === viaDraft)) ||
      (r.project_id && (byProject || []).find((o) => mine(o) && o.project_id === r.project_id)) ||
      null;
    if (order) out.set(r.id, order);
  }
  return out;
}

/** 받은 팩토리 이름 — 영업 사원 프로젝트 일지에 「다담 공장이」 (2026-12-05 리허설 F33). 못 읽으면 null (일지는 그대로) */
async function factoryNameOf(env, req) {
  const id = req && req.factory_company_id;
  if (!isUuid(id)) return null;
  try {
    const c = await selectOne(env, 'companies', { id: `eq.${id}`, select: 'name' });
    return (c && typeof c.name === 'string' && c.name.trim().slice(0, 60)) || null;
  } catch (e) {
    warn('팩토리 이름 읽기 실패', e);
    return null;
  }
}

/** 의뢰 하나의 영업 사원 수주 | null */
export async function managerOrderOf(env, req) {
  return (await managerOrdersOf(env, [req])).get(req && req.id) || null;
}

/**
 * 영업 사원 수주를 그 단계로 (앞으로만). 던지지 않는다.
 * @returns {Promise<{ synced: boolean, reason: string|null, order_id: string|null, status: string|null }>}
 *   reason: null(옮김) · already(이미 그 상태거나 뒤) · no_order · pending_exists · deposit_required · stale · approval · error ·
 *           balance_due(잔금이 남아 완료 대신 「설치 중」까지 — 남은 돈만큼 잔금 일정을 만든다, 2026-12-07 리허설 D1 · D2 · F29)
 */
export async function syncManagerOrder(env, ctx, { req, stage, user, order: known }) {
  let to = ORDER_OF_STAGE[stage];
  let order = known;
  try {
    if (order === undefined) order = await managerOrderOf(env, req);
  } catch (e) {
    warn('수주 찾기 실패', e);
    return { synced: false, reason: 'error', order_id: null, status: null };
  }
  if (!order || !to) return { synced: false, reason: 'no_order', order_id: null, status: null };
  const here = { order_id: order.id, status: order.status };
  // 잔금이 남았으면 완료로 옮기지 않는다 — 「설치 중」까지만, 남은 돈만큼 잔금 일정 (영업 사원이 잔금 받은 날을 적은 뒤 완료로 바꾼다)
  let held = false;
  if (to === 'completed') {
    try {
      const b = await balanceDueOf(env, order.id);
      if (b.remaining > 0) {
        await ensureBalanceSchedule(env, order.id, b, user);
        held = true;
        to = 'delivered';
      }
    } catch (e) {
      warn('잔금 확인 실패', e);
      return { synced: false, reason: 'error', ...here };
    }
  }
  if (ORDER_RANK.indexOf(order.status) >= ORDER_RANK.indexOf(to))
    return held ? { synced: false, reason: 'balance_due', ...here } : { synced: true, reason: 'already', ...here };
  if (!ORDER_RANK.includes(order.status)) return { synced: false, reason: 'cancelled', ...here };
  try {
    await assertNoPendingEvent(env, order.id);
    await assertDepositFor(env, order, to);
    const plan = await planStatusChange(env, { order, user, to, reason: null });
    if (plan.pending) return { synced: false, reason: 'approval', ...here };
    await applyStatusChange(env, { order, user, plan, patch: statusPatch(order, to) });
    // 프로젝트 일지 — worker.js handleUpdateOrder 의 order_status 와 같은 줄 (팩토리 사람은 영업 사원 업체 구성원이 아니라 system)
    await logAt(
      env,
      ctx,
      { order: order.id },
      {
        actor: { kind: 'system' },
        type: 'order_status',
        subject: { type: 'order', id: order.id },
        from: plan.from,
        to: plan.to,
        payload: { kind: plan.kind, by: 'factory', factory_name: await factoryNameOf(env, req) },
      }
    );
    return held
      ? { synced: false, reason: 'balance_due', order_id: order.id, status: to }
      : { synced: true, reason: null, order_id: order.id, status: to };
  } catch (e) {
    warn('수주 맞추기 실패', e);
    return { synced: false, reason: (e && e.code) || 'error', ...here };
  }
}

// ── 알림 ────────────────────────────────────────────────────

/** 영업 사원 업체 대표 · 실장 + 그 프로젝트 담당자에게 production_stage (던지지 않는다) */
export async function notifyStage(env, { req, stage }) {
  const msg = buildMessage('production_stage', { stage, item: req.item });
  if (!msg) return 0;
  let assignee = null;
  if (isUuid(req.project_id)) {
    try {
      const p = await selectOne(env, 'projects', {
        id: `eq.${req.project_id}`,
        company_id: `eq.${req.company_id}`,
        select: 'id,assignee_id',
      });
      assignee = p && isUuid(p.assignee_id) ? p.assignee_id : null;
    } catch (e) {
      if (!isMissingRelation(e)) warn('담당자 읽기 실패', e);
    }
  }
  try {
    return await notifyRoles(env, {
      companyId: req.company_id,
      roles: [...ACT_ROLES],
      userIds: assignee ? [assignee] : [],
      kind: 'production_stage',
      ...msg,
      refId: req.id,
      dedupeSuffix: stage,
    });
  } catch {
    return 0;
  }
}

/**
 * 영업 사원 설계의 설치 일정이 바뀌었다 — 그 설계의 수주에 받은(accepted) 제작 의뢰가 있으면 받은 팩토리 대표 · 실장에게.
 *   kind production_install { change: set | moved | cancelled } · install_change { factory: true } (고객이 「바꿔 주세요」).
 * 던지지 않는다. 의뢰가 없으면 0.
 */
export async function notifyFactoryOfDesign(env, { designId, kind, params = {}, refId, dedupeSuffix = null }) {
  try {
    if (!isUuid(designId)) return 0;
    const design = await selectOne(env, 'designs', {
      id: `eq.${designId}`,
      select: 'id,company_id,project_id,source,source_ref',
    });
    if (!design || !isUuid(design.company_id)) return 0;
    const reqs =
      (await selectMany(env, 'production_requests', {
        company_id: `eq.${design.company_id}`,
        status: 'eq.accepted',
        select: 'id,company_id,design_id,draft_id,project_id,item,factory_company_id,status_at',
        order: 'status_at.desc',
        limit: '50',
      })) || [];
    const near = reqs.filter(
      (r) =>
        r.design_id === design.id ||
        (design.source === PLANNER_SOURCE && design.source_ref && r.draft_id === design.source_ref) ||
        (design.project_id && r.project_id === design.project_id)
    );
    if (!near.length) return 0;
    // 그 의뢰의 영업 사원 수주가 이 설계의 수주인 것만
    const orders = await managerOrdersOf(env, near);
    const req = near.find((r) => {
      const o = orders.get(r.id);
      return o && o.design_id === design.id && isUuid(r.factory_company_id);
    });
    if (!req) return 0;
    const msg = buildMessage(kind, { ...params, item: req.item });
    if (!msg) return 0;
    return await notifyRoles(env, {
      companyId: req.factory_company_id,
      roles: [...ACT_ROLES],
      kind,
      ...msg,
      refId,
      dedupeSuffix,
    });
  } catch (e) {
    if (!isMissingRelation(e)) warn('팩토리 설치 날 알림 실패', e);
    return 0;
  }
}

// ── 권한 · 읽기 ──────────────────────────────────────────────

/** 우리 팩토리가 받은 의뢰 + 진행 단계 — 남의 의뢰는 404, 받은 의뢰가 아니면 409 not_accepted, 0097 전이면 409 db_pending */
async function ourAccepted(env, companyId, id) {
  const { req, staged } = await loadRequestStaged(env, id);
  if (req.factory_company_id !== companyId) throw new NotFoundError('제작 의뢰를 찾을 수 없습니다');
  if (!staged) throw stagePending();
  if (req.status !== 'accepted')
    throw conflict('제작을 시작한 의뢰만 진행 단계를 적을 수 있습니다', 'not_accepted', { status: req.status });
  return req;
}

/** 완료 보고를 올릴 수 있나 — 받은 팩토리 대표 · 실장, 또는 그 팩토리 프로젝트의 담당자 */
async function assertReporter(env, user, who, req) {
  if (who.canAct) return;
  if (isUuid(req.factory_project_id)) {
    try {
      const p = await selectOne(env, 'projects', {
        id: `eq.${req.factory_project_id}`,
        company_id: `eq.${who.companyId}`,
        select: 'id,assignee_id',
      });
      if (p && p.assignee_id && p.assignee_id === user.id) return;
    } catch (e) {
      if (!isMissingRelation(e)) throw e;
    }
  }
  throw new ForbiddenError('완료 보고는 팩토리 대표 · 실장이나 그 프로젝트 담당자가 올립니다', 'not_reporter');
}

/** 영업 사원 수주 — 없으면 409 no_order */
async function orderOrConflict(env, req) {
  const order = await managerOrderOf(env, req);
  if (!order)
    throw conflict(
      '영업 사원 쪽 계약(수주)을 찾지 못했습니다 — 영업 사원에게 계약을 확인해 달라고 해 주세요',
      'no_order'
    );
  return order;
}

/** 단계 본문 검사 (순수) — 단계 단추로 가는 단계만. 완료 보고(done)는 보고 길로 */
export function parseStage(body) {
  const stage = body && typeof body === 'object' ? body.stage : undefined;
  if (stage === 'done') {
    const err = new ValidationError('완료 보고는 완료 보고 올리기로 합니다', { field: 'stage' });
    err.code = 'report_required';
    throw err;
  }
  if (!STAGE_MOVES.includes(stage))
    throw new ValidationError(`stage 는 ${STAGE_MOVES.join(' · ')} 중 하나입니다`, { field: 'stage' });
  return stage;
}

/** 보고 본문 검사 (순수) → { note, photos } — 사진은 그 영업 사원 수주 경로에 올린 것만 */
export function parseFactoryReport(body, order) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  let note = null;
  if (b.note != null) {
    if (typeof b.note !== 'string') throw new ValidationError('메모는 글이어야 합니다', { field: 'note' });
    note = b.note.trim() || null;
    if (note && note.length > NOTE_MAX) throw new ValidationError(`메모는 ${NOTE_MAX}자까지입니다`, { field: 'note' });
  }
  // photos (사진 올리기가 준 photo_path 들) — order-reports.js 처럼 photo_paths 로 보내도 받는다
  const raw = b.photos != null ? b.photos : b.photo_paths != null ? b.photo_paths : [];
  if (!Array.isArray(raw)) throw new ValidationError('photos 는 배열입니다', { field: 'photos' });
  if (raw.length > PHOTOS_MAX) throw new ValidationError(`사진은 ${PHOTOS_MAX}장까지입니다`, { field: 'photos' });
  const re = photoPathRe(order);
  const photos = [...new Set(raw.map(String))];
  if (photos.some((p) => !re.test(p)))
    throw new ValidationError('이 의뢰의 완료 보고에 올린 사진만 붙일 수 있습니다', { field: 'photos' });
  if (photos.length < INSTALL_PHOTOS_MIN) throw photosMinError('photos');
  return { note, photos };
}

// ── 길 ──────────────────────────────────────────────────────

/** POST /factory/production-requests/:id/stage { stage } */
export async function stageFactoryRequest(env, { user, params, body, ctx }) {
  const { companyId } = await companyOf(env, user, { manage: true });
  const stage = parseStage(body);
  return guard(async () => {
    const req = await ourAccepted(env, companyId, params.id);
    const from = req.work_stage || null;
    if (from === 'done') throw conflict('완료 보고까지 끝난 의뢰입니다', 'stage_done');
    if (stageRank(stage) <= stageRank(from))
      throw conflict('진행 단계는 앞으로만 갑니다', 'not_forward', { work_stage: from });
    // 읽은 단계 그대로일 때만 (그사이 다른 사람이 옮겼으면 0행)
    const locked = await updateBy(
      env,
      'production_requests',
      {
        id: `eq.${req.id}`,
        status: 'eq.accepted',
        factory_company_id: `eq.${companyId}`,
        work_stage: from ? `eq.${from}` : 'is.null',
        select: `${REQUEST_COLUMNS},${STAGE_COLUMNS}`,
      },
      { work_stage: stage }
    );
    if (!locked || !locked.length) throw conflict('그사이 의뢰가 바뀌었습니다. 다시 불러오세요', 'stale');
    const row = locked[0];
    // 영업 사원 수주를 따라 옮긴다 — 실패해도 단계는 그대로
    const sync = await syncManagerOrder(env, ctx, { req: row, stage, user });
    await logProject(env, ctx, {
      companyId,
      projectId: row.factory_project_id,
      actor: { id: user.id },
      type: 'request_stage',
      subject: { type: 'request', id: row.id },
      from,
      to: stage,
    });
    await later(ctx, notifyStage(env, { req: row, stage }));
    return {
      request_id: row.id,
      ...stageView(row),
      next_stages: nextStagesOf(row.work_stage),
      order_synced: sync.synced,
      order_reason: sync.reason,
      order_status: sync.status,
    };
  });
}

/** POST /factory/production-requests/:id/report/photo — 본문 = 사진 */
export async function addFactoryReportPhoto(env, { user, params, request }) {
  const who = await companyOf(env, user);
  const order = await guard(async () => {
    const req = await ourAccepted(env, who.companyId, params.id);
    await assertReporter(env, user, who, req);
    if (req.work_stage === 'done') throw conflict('완료 보고를 이미 올렸습니다', 'stage_done');
    return orderOrConflict(env, req);
  });
  return storeReportPhoto(env, request, order);
}

/** POST /factory/production-requests/:id/report { note?, photos? } */
export async function reportFactoryRequest(env, { user, params, body, ctx }) {
  const who = await companyOf(env, user);
  return guard(async () => {
    const req = await ourAccepted(env, who.companyId, params.id);
    await assertReporter(env, user, who, req);
    const from = req.work_stage || null;
    if (from === 'done') throw conflict('완료 보고를 이미 올렸습니다', 'stage_done');
    const order = await orderOrConflict(env, req);
    const r = parseFactoryReport(body, order);
    // 1) 영업 사원 수주의 완료 보고 줄 — 서버(service_role)가 대신 적는다. 쓴 팩토리 · 의뢰를 표시한다
    let report;
    try {
      report = await insertOne(env, 'order_reports', {
        company_id: order.company_id,
        order_id: order.id,
        kind: 'install_done',
        note: r.note,
        photos: r.photos,
        reported_by: user.id,
        production_request_id: req.id,
        factory_company_id: who.companyId,
      });
    } catch (e) {
      if (isMissingRelation(e)) throw stagePending();
      throw e;
    }
    // 고객 앱 알림 — 설치 완료 보고 (2026-12-07 D5, 던지지 않는다)
    await notifyCustomer(env, { orderId: order.id, change: 'report', refId: report.id });
    // 2) 수주를 완료로 (설치 완료 전이었거나 앞서 맞추기가 빠졌으면) — 실패해도 보고는 그대로
    const sync = await syncManagerOrder(env, ctx, { req, stage: 'done', user, order });
    // 3) 진행 단계 완료 보고 (지킴이가 때를 찍는다)
    let row = req;
    try {
      const done = await updateBy(
        env,
        'production_requests',
        {
          id: `eq.${req.id}`,
          status: 'eq.accepted',
          factory_company_id: `eq.${who.companyId}`,
          work_stage: from ? `eq.${from}` : 'is.null',
          select: `${REQUEST_COLUMNS},${STAGE_COLUMNS}`,
        },
        { work_stage: 'done' }
      );
      if (done && done.length) row = done[0];
    } catch (e) {
      warn('완료 보고 단계 실패', e);
    }
    // 일지 — 영업 사원 프로젝트에는 「완료 보고」(system — 팩토리 사람은 그 업체 구성원이 아니다), 팩토리 프로젝트에는 단계
    await logProject(env, ctx, {
      companyId: order.company_id,
      projectId: order.project_id || req.project_id,
      actor: { kind: 'system' },
      type: 'report_added',
      subject: { type: 'report', id: report.id },
      payload: { kind: 'install_done', by: 'factory', factory_name: await factoryNameOf(env, req) },
    });
    if (row.work_stage === 'done') {
      await logProject(env, ctx, {
        companyId: who.companyId,
        projectId: req.factory_project_id,
        actor: { id: user.id },
        type: 'request_stage',
        subject: { type: 'request', id: req.id },
        from,
        to: 'done',
      });
      await later(ctx, notifyStage(env, { req, stage: 'done' }));
    }
    return {
      id: report.id,
      request_id: req.id,
      kind: 'install_done',
      note: report.note || null,
      photo_count: r.photos.length,
      created_at: report.created_at,
      ...stageView(row),
      order_synced: sync.synced,
      order_reason: sync.reason,
      order_status: sync.status,
    };
  });
}

// ── 팩토리 목록에 더하는 칸 ───────────────────────────────────────

/** 표 읽기 — 실패하면(칸 · 표가 없거나 일시 오류) 빈 목록, 목록을 막지 않는다 */
async function soft(job, what) {
  try {
    return (await job) || [];
  } catch (e) {
    if (!isMissingRelation(e)) warn(what, e);
    return [];
  }
}

/** 설치 일정 — 고객 확인(0079) · 변경 요청(0082) 칸까지, 없으면 그 칸 없이 (projects.js installsOf 와 같다) */
async function installsOfDesigns(env, designIds) {
  if (!designIds.length) return [];
  const read = (cols) =>
    selectMany(env, 'design_schedules', {
      design_id: inList(designIds),
      type: 'eq.installation',
      status: 'neq.cancelled',
      select: cols,
      order: 'scheduled_at.asc',
      limit: ROW_LIMIT,
    });
  const base = 'id,design_id,scheduled_at,status';
  for (const cols of [`${base},customer_confirmed_at,customer_change_requested_at`, `${base},customer_confirmed_at`]) {
    try {
      return (await read(cols)) || [];
    } catch (e) {
      if (!isMissingRelation(e)) throw e;
    }
  }
  return (await read(base)) || [];
}

/**
 * 받은 의뢰(우리 팩토리 · accepted)마다 화면 칸 — Map(의뢰 id → { install, customer, report, can_report }).
 *   install   영업 사원이 정한 설치 일정 (영업 사원 수주 설계의 가장 이른 취소 아닌 설치) | null
 *   customer  { name, phone, address } — 영업 사원 프로젝트의 고객 · 현장 주소(설계 현장 정보). 없는 칸은 null
 *   report    { id, created_at } — 우리가 올린 완료 보고 | null
 *   can_report  대표 · 실장, 또는 우리 프로젝트 담당자
 * 무엇을 못 읽어도 던지지 않는다 (그 칸만 비운다).
 */
export async function factoryExtrasOf(env, { companyId, reqs, canAct, userId }) {
  const out = new Map();
  if (!reqs.length) return out;
  const orders = await managerOrdersOf(env, reqs).catch((e) => {
    warn('수주 찾기 실패', e);
    return new Map();
  });
  const designOf = (r) => {
    const o = orders.get(r.id);
    return (o && o.design_id) || r.design_id || null;
  };
  const projectOf = (r) => {
    const o = orders.get(r.id);
    return (isUuid(r.project_id) && r.project_id) || (o && o.project_id) || null;
  };
  const designIds = uniq(reqs.map(designOf).filter(isUuid));
  const projectIds = uniq(reqs.map(projectOf).filter(isUuid));
  const factoryProjects = uniq(reqs.map((r) => r.factory_project_id).filter(isUuid));
  const [installs, projects, sites, reports, mine] = await Promise.all([
    soft(installsOfDesigns(env, designIds), '설치 일정 읽기 실패'),
    soft(
      projectIds.length
        ? selectMany(env, 'projects', { id: inList(projectIds), select: 'id,company_id,customer_id' })
        : [],
      '프로젝트 읽기 실패'
    ),
    soft(
      designIds.length
        ? selectMany(env, 'design_site_info', { design_id: inList(designIds), select: 'design_id,address,address_detail' })
        : [],
      '현장 정보 읽기 실패'
    ),
    soft(
      selectMany(env, 'order_reports', {
        production_request_id: inList(reqs.map((r) => r.id)),
        factory_company_id: `eq.${companyId}`,
        // 설치 완료 보고만 — 팩토리가 끝낸 A/S 보고(as_done)도 같은 의뢰 칸을 쓴다 (as-requests.js)
        kind: 'eq.install_done',
        select: 'id,production_request_id,created_at',
        order: 'created_at.desc',
        limit: ROW_LIMIT,
      }),
      '완료 보고 읽기 실패'
    ),
    canAct || !factoryProjects.length
      ? []
      : soft(
          selectMany(env, 'projects', {
            id: inList(factoryProjects),
            company_id: `eq.${companyId}`,
            select: 'id,assignee_id',
          }),
          '담당자 읽기 실패'
        ),
  ]);
  const customerIds = uniq(projects.map((p) => p.customer_id).filter(isUuid));
  const customers = await soft(
    customerIds.length ? selectMany(env, 'customers', { id: inList(customerIds), select: 'id,company_id,name,phone' }) : [],
    '고객 읽기 실패'
  );
  const installOf = new Map();
  for (const s of installs) if (!installOf.has(s.design_id)) installOf.set(s.design_id, s); // 이른 것이 앞
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const siteOf = new Map(sites.map((s) => [s.design_id, s]));
  const reportOf = new Map();
  for (const r of reports) if (!reportOf.has(r.production_request_id)) reportOf.set(r.production_request_id, r);
  const assigned = new Set(mine.filter((p) => p.assignee_id && p.assignee_id === userId).map((p) => p.id));
  for (const r of reqs) {
    const design = designOf(r);
    const s = design ? installOf.get(design) : null;
    const p = projectById.get(projectOf(r));
    // 영업 사원 업체의 프로젝트 · 고객만 (다른 업체 줄을 잘못 잇지 않게)
    const c = p && p.company_id === r.company_id ? customerById.get(p.customer_id) : null;
    const site = design ? siteOf.get(design) : null;
    const address = site ? [site.address, site.address_detail].filter(Boolean).join(' ') || null : null;
    const rep = reportOf.get(r.id);
    out.set(r.id, {
      install: s
        ? {
            scheduled_at: s.scheduled_at,
            status: s.status || null,
            customer_confirmed_at: s.customer_confirmed_at || null,
            customer_change_requested_at: s.customer_change_requested_at || null,
          }
        : null,
      customer: c || address ? { name: (c && c.name) || null, phone: (c && c.phone) || null, address } : null,
      report: rep ? { id: rep.id, created_at: rep.created_at } : null,
      can_report: Boolean(canAct || (r.factory_project_id && assigned.has(r.factory_project_id))),
    });
  }
  return out;
}

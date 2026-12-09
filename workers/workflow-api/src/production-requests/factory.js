/**
 * 팩토리 쪽 제작 의뢰 — Manager 가 고른 팩토리의 받기 · 못 받음 · 24시간 답 없음 (DB 0050).
 * 상담 배정(distribution/company.js)과 같은 길: 목록은 구성원, 받기 · 못 받음은 대표 · 실장, 24시간 지나면 1분 cron 이 되돌린다.
 *
 *   GET  /factory/production-requests             우리에게 온 의뢰 (고른 줄만 — 추천만 되고 안 골린 것은 보이지 않는다)
 *   POST /factory/production-requests/:id/accept  미리 받기 → { request_id, status: 'held', preview_draft_id } (DB 0088 전에는 받기 → 바로 accepted)
 *     받은 의뢰(제작 시작 뒤, DB 0097)에는 진행 단계 work_stage · stage_at · installed_at · done_at · next_stages · can_stage · can_report,
 *     영업 사원이 정한 설치 날 install, 고객 customer { name, phone, address }, 우리가 올린 완료 보고 report (stage.js factoryExtrasOf)
 *   POST /factory/production-requests/:id/stage · …/report · …/report/photo  진행 단계 · 완료 보고 (stage.js)
 *   POST /factory/production-requests/:id/decline { reason? } 못 받음 (답 기다림 · 제작 대기) → 본사 Slack · Manager 앱 알림, 본사가 다시 추천
 *   runProductionOfferExpiry (1분 cron)           24시간 지난 답 기다림 → 답 없음(expired), 못 받음과 같게 알린다
 *   runProductionOfferReminder (1분 cron)         답 기한이 REMIND_LEFT_HOURS 시간 남은 그 1분 — 팩토리 대표 · 실장에게 앱 알림 한 번 더 ·
 *                                                 본사 Slack 「답 늦음」 (2026-12-03 대표님 답 ② 「본사 대리 안 함 · 대신 답 늦음 알림」)
 *
 * 미리 받기 (2026-12-02 대표님 「제작에서 먼저 받아 볼수 있고 … 영업사원이 제작 시작(계약금 완료) 시동 걸면 제작 의뢰」, DB 0088):
 *   의뢰       chosen → held 「제작 대기」. 추천 줄의 답은 accepted (받겠다)
 *   미리 보기   간편 플래너 설계를 이 팩토리의 플래너 설계로 베낀다 (id = pv-<의뢰 id>, 이름 뒤 「(미리 보기)」, 프로젝트 없이).
 *              팩토리가 계약금 전에 설계를 열어 본다. 정식 사본은 제작 시작 때 그때의 설계로 따로 만든다.
 *   제작 시작   영업 사원(Manager 업체 대표 · 실장)이 계약금 뒤에 누른다 (manager.js startRequest → startHeldRequest) — 아래 「받기」가 그때 돈다.
 *   제작 대기에는 답 기한이 없다. 팩토리는 제작 대기 중에도 못 받음으로 돌려보낼 수 있다 (본사가 다시 추천).
 *
 * 받기 (제작 시작 · DB 0088 전의 받기) — 상담 배정 받기(acceptCompanyConsult)와 같은 차례로, 이 팩토리 company 에:
 *   고객       의뢰한 Manager 업체 (이름 = 업체 이름, 연락처 없음). 같은 Manager 의 앞선 받은 의뢰가 있으면 그 고객 줄을 다시 쓴다
 *   프로젝트    그 고객으로 새로 (제목 「Manager 업체 이름 제작 의뢰 · 품목」)
 *   의뢰       chosen → accepted + 팩토리 프로젝트 (읽은 차례 그대로일 때만 — 그사이 거둠 · 답 없음이면 만든 줄을 지우고 409)
 *   설계 사본   간편 플래너 설계면 이 팩토리의 플래너 설계로 베낀다 (id = pr-<의뢰 id>, 고친 차례 1, 사진 · 앱 보낸 기록은 베끼지 않는다).
 *              실패해도 받기는 그대로 — 다시 받기를 누르면 사본만 다시 만든다.
 * Manager 의 고객 프로젝트는 그대로 둔다 (넘기기 handed_over · origin_project_id 를 쓰지 않는다 — 0050 머리말).
 * 받은 뒤 설계 · BOM · 작업지시서 · 문서는 팩토리 것 (팩토리 등급 규칙 그대로).
 */

import {
  ConflictError,
  DbError,
  NotFoundError,
  ValidationError,
  insertOne,
  restDelete,
  selectMany,
  selectOne,
  updateBy,
} from '../supabase.js';
import { companyOf } from '../distribution/company.js';
import { logProject } from '../project-log.js';
import { withColor } from '../project-color.js';
import {
  LIST_LIMIT,
  REASON_MAX,
  REC_COLUMNS,
  REQUEST_COLUMNS,
  charLen,
  closeStale,
  companiesById,
  conflict,
  draftsOf,
  expiresAtOf,
  guard,
  guardRead,
  holdReady,
  isUuid,
  itemLabel,
  later,
  loadRequest,
  notifyActors,
  notifyHq,
  offerState,
  previewDraftIdOf,
  regionOf,
  nextStagesOf,
  selectRequestsStaged,
  stageView,
} from './common.js';
import { factoryExtrasOf } from './stage.js';

/** cron 한 번에 되돌리는 의뢰 수 — 남으면 다음 1분 */
export const EXPIRE_BATCH = 50;
/** 프로젝트 이름 글자 수 (company-projects.js PROJECT_TITLE_MAX 와 같다) */
const PROJECT_TITLE_MAX = 100;
/** 설계 이름 글자 수 (DB planner_drafts_name_check) */
const DRAFT_NAME_MAX = 200;
/** 미리 보기 사본의 이름 꼬리 */
export const PREVIEW_SUFFIX = ' (미리 보기)';

/** 받은 팩토리의 설계 사본 id — 의뢰마다 하나 (DB planner_drafts_id_check 모양) */
export const factoryDraftIdOf = (requestId) => `pr-${String(requestId).toLowerCase()}`;

/** 팩토리 프로젝트 제목 (순수) */
export function factoryProjectTitle(managerName, item) {
  const label = itemLabel(item);
  const head = [...String(managerName || 'Manager 업체').trim()].slice(0, 60).join('');
  return [...`${head} 제작 의뢰${label ? ` · ${label}` : ''}`].slice(0, PROJECT_TITLE_MAX).join('');
}

/** 우리 팩토리에 온 의뢰 하나 — 고른 줄 중 가장 뒤 차례. 없으면 404 (남의 의뢰는 있는지도 모르게) */
async function loadOffer(env, companyId, requestId) {
  if (!isUuid(requestId)) throw new NotFoundError('제작 의뢰를 찾을 수 없습니다');
  const rec = await selectOne(env, 'production_recommendations', {
    request_id: `eq.${requestId}`,
    company_id: `eq.${companyId}`,
    chosen: 'eq.true',
    select: REC_COLUMNS,
    order: 'round.desc',
  });
  if (!rec) throw new NotFoundError('제작 의뢰를 찾을 수 없습니다');
  const req = await loadRequest(env, requestId);
  return { rec, req };
}

/** 답할 수 있나 — 아니면 409 not_open · expired */
function assertOpen(rec, req, nowMs) {
  const state = offerState(rec, req);
  if (state !== 'open') throw conflict('이미 답했거나 거둬진 의뢰입니다', 'not_open', { state });
  const exp = Date.parse(expiresAtOf(rec) || '');
  if (Number.isFinite(exp) && exp <= nowMs)
    throw conflict('답할 시간(24시간)이 지났습니다', 'expired');
}

/** GET /factory/production-requests — can_act: 받기 · 못 받음을 할 수 있나 (대표 · 실장) */
export async function listFactoryRequests(env, { user, nowMs = Date.now() }) {
  const { companyId, canAct } = await companyOf(env, user);
  return guardRead(
    async () => {
      const recs =
        (await selectMany(env, 'production_recommendations', {
          company_id: `eq.${companyId}`,
          chosen: 'eq.true',
          select: REC_COLUMNS,
          order: 'chosen_at.desc',
          limit: String(LIST_LIMIT),
        })) || [];
      if (!recs.length) return { can_act: canAct, items: [] };
      // 진행 단계 칸(DB 0097)까지 — 칸이 없으면 예전 칸만 (staged false: 단계 · 고객 · 설치 날 칸은 비운다)
      const { rows: reqs, staged } = await selectRequestsStaged(env, {
        id: `in.(${[...new Set(recs.map((r) => r.request_id))].join(',')})`,
        select: REQUEST_COLUMNS,
      });
      const reqOf = new Map(reqs.map((r) => [r.id, r]));
      // 받은 의뢰(우리 팩토리 · 제작 시작 뒤) — 영업 사원 설치 날 · 고객 · 완료 보고 (0097 뒤에만)
      const acceptedMine = staged
        ? reqs.filter((r) => r.status === 'accepted' && r.factory_company_id === companyId)
        : [];
      const extras = await factoryExtrasOf(env, { companyId, reqs: acceptedMine, canAct, userId: user.id });
      // 제작 대기 — 미리 보기 사본이 실제로 있는 것만 열게 한다 (사본이 빠졌으면 다시 「미리 받기」를 누르면 만든다)
      const heldIds = recs
        .filter(
          (rec) => reqOf.has(rec.request_id) && offerState(rec, reqOf.get(rec.request_id)) === 'held'
        )
        .map((rec) => previewDraftIdOf(rec.request_id));
      const [drafts, managers, previews] = await Promise.all([
        draftsOf(env, reqs),
        companiesById(
          env,
          reqs.map((r) => r.company_id)
        ),
        heldIds.length
          ? selectMany(env, 'planner_drafts', {
              company_id: `eq.${companyId}`,
              id: `in.(${heldIds.join(',')})`,
              discarded_at: 'is.null',
              select: 'id',
              limit: String(LIST_LIMIT),
            }).catch(() => [])
          : [],
      ]);
      const previewSet = new Set((previews || []).map((d) => d.id));
      return {
        can_act: canAct,
        items: recs
          .filter((rec) => reqOf.has(rec.request_id))
          .map((rec) => {
            const req = reqOf.get(rec.request_id);
            const state = offerState(rec, req);
            const exp = expiresAtOf(rec);
            const open = state === 'open' && !(Date.parse(exp || '') <= nowMs);
            const held = state === 'held';
            // 의뢰 내용(메모 · 설계 이름)은 답 기다림 · 제작 대기 · 받은 의뢰만 — 못 받음 · 답 없음 · 거둠은 품목 · 지역만
            const live = state === 'open' || held || state === 'accepted';
            const m = managers.get(req.company_id) || null;
            const d = req.draft_id ? drafts.get(`${req.company_id}:${req.draft_id}`) || null : null;
            const mine = state === 'accepted' && req.factory_company_id === companyId;
            const extra = mine ? extras.get(req.id) || null : null;
            const stage = mine && staged ? stageView(req) : stageView(null);
            return {
              id: req.id,
              state,
              manager: { name: m ? m.name : null, region: m ? regionOf(m) : '' },
              item: req.item || null,
              item_label: itemLabel(req.item),
              region: regionOf(req),
              wanted_done_date: req.wanted_done_date || null,
              note: live ? req.note || null : null,
              design:
                live && req.draft_id
                  ? {
                      name: d ? d.name : null,
                      walls: d ? d.walls : null,
                      modules: d ? d.modules : null,
                    }
                  : null,
              chosen_at: rec.chosen_at,
              expires_at: held ? null : exp, // 제작 대기에는 답 기한이 없다
              responded_at: rec.responded_at || null,
              project_id: mine ? req.factory_project_id || null : null,
              draft_id: mine ? req.factory_draft_id || null : null,
              // 미리 보기 설계 (제작 대기 — 계약금 전). 정식 사본 draft_id 는 제작 시작 뒤
              preview_draft_id:
                held && previewSet.has(previewDraftIdOf(req.id)) ? previewDraftIdOf(req.id) : null,
              can_act: canAct && open,
              can_decline: canAct && (open || held),
              // 진행 단계 (DB 0097 — 받은 의뢰만). 완료 보고(done)는 보고 길로만 — next_stages 에 없다
              ...stage,
              next_stages: extra ? nextStagesOf(stage.work_stage) : [],
              can_stage: Boolean(extra) && canAct && nextStagesOf(stage.work_stage).length > 0,
              can_report: Boolean(extra) && extra.can_report && stage.work_stage !== 'done',
              // 영업 사원이 정한 설치 날 · 고객(제작 시작 뒤에만) · 우리가 올린 완료 보고
              install: extra ? extra.install : null,
              customer: extra ? extra.customer : null,
              report: extra ? extra.report : null,
            };
          }),
      };
    },
    { can_act: canAct, items: [] }
  );
}

/** 받기 — 고객 줄 (Manager 업체). 같은 Manager 의 앞선 받은 의뢰 고객을 다시 쓴다 → { id, owned } */
async function factoryCustomerOf(env, factoryId, req, manager) {
  const prev =
    (await selectMany(env, 'production_requests', {
      company_id: `eq.${req.company_id}`,
      factory_company_id: `eq.${factoryId}`,
      status: 'eq.accepted',
      select: 'id,factory_project_id',
      order: 'status_at.desc',
      limit: '5',
    })) || [];
  const pid = prev.map((p) => p.factory_project_id).find(isUuid);
  if (pid) {
    const p = await selectOne(env, 'projects', {
      id: `eq.${pid}`,
      company_id: `eq.${factoryId}`,
      select: 'id,customer_id',
    });
    if (p && p.customer_id) return { id: p.customer_id, owned: false };
  }
  const row = await insertOne(env, 'customers', {
    company_id: factoryId,
    name: manager ? manager.name : null,
    phone: null,
  });
  if (!row || !row.id) throw new DbError('팩토리 고객 줄을 만들지 못했습니다');
  return { id: row.id, owned: true };
}

/**
 * 설계 한 벌을 팩토리의 플래너 설계로 베낀다 → 넣었으면(이미 있었어도) true, 원본이 없으면 false. DB 오류는 던진다.
 * 사진(planner_draft_photos)과 앱 보낸 기록(app_state)은 베끼지 않는다.
 * 이어진 프로젝트(projectId)는 영업 사원 업체의 것이다 — 받은 팩토리의 프로젝트로 바꿔 싣는다 (없으면 뺀다).
 *   팩토리의 프로젝트 목록이 이 사본을 그 프로젝트의 설계로 안다 (company-pipeline.js — 2026-11-21 「프로젝트 한 길」)
 */
async function copyDraft(env, req, factoryId, authorId, { id, projectId = null, nameSuffix = '' }) {
  const src = await selectOne(env, 'planner_drafts', {
    company_id: `eq.${req.company_id}`,
    id: `eq.${req.draft_id}`,
    select: 'id,name,item,model,summary',
  });
  if (!src || !src.model || typeof src.model !== 'object') return false;
  const withProject = (o) => {
    const { projectId: _theirs, ...rest } = o;
    return projectId ? { ...rest, projectId } : rest;
  };
  const name = [...`${src.name || ''}${nameSuffix}`].slice(0, DRAFT_NAME_MAX).join('');
  try {
    await insertOne(env, 'planner_drafts', {
      company_id: factoryId,
      id,
      name,
      item: src.item || 'sink',
      model: withProject({ ...src.model, id, ...(nameSuffix ? { name } : {}) }),
      rev: 1,
      summary: withProject(src.summary && typeof src.summary === 'object' ? src.summary : {}),
      created_by: authorId,
      updated_by: authorId,
    });
  } catch (e) {
    // 앞선 시도가 사본을 이미 넣었으면 그대로 쓴다
    if (!(e instanceof ConflictError)) throw e;
  }
  return true;
}

/**
 * 간편 플래너 설계 사본 — 받은 팩토리의 플래너 설계로. 던지지 않는다 (실패하면 null — 다시 받기를 누르면 또 해 본다).
 * user 는 사본의 만든 사람 (받은 팩토리 사람 — 제작 시작이면 미리 받은 사람).
 */
export async function copyDraftToFactory(env, req, factoryId, user) {
  if (!req.draft_id) return null;
  if (req.factory_draft_id) return req.factory_draft_id;
  const id = factoryDraftIdOf(req.id);
  try {
    const projectId = isUuid(req.factory_project_id) ? req.factory_project_id : null;
    if (!(await copyDraft(env, req, factoryId, user.id, { id, projectId }))) return null;
    await updateBy(
      env,
      'production_requests',
      { id: `eq.${req.id}`, status: 'eq.accepted', factory_draft_id: 'is.null', select: 'id' },
      { factory_draft_id: id }
    );
    return id;
  } catch (e) {
    console.warn('[production] 설계 사본 실패:', e && e.statusCode ? e.statusCode : 'error');
    return null;
  }
}

/**
 * 미리 보기 사본 — 제작 대기(held)인 의뢰의 설계를 팩토리가 먼저 열어 보게 (프로젝트 없이, 이름 뒤 「(미리 보기)」).
 * 던지지 않는다 (실패하면 null — 다시 「미리 받기」를 누르면 또 해 본다).
 */
export async function copyPreviewToFactory(env, req, factoryId, user) {
  if (!req.draft_id) return null;
  const id = previewDraftIdOf(req.id);
  try {
    if (!(await copyDraft(env, req, factoryId, user.id, { id, nameSuffix: PREVIEW_SUFFIX })))
      return null;
    await updateBy(
      env,
      'production_requests',
      { id: `eq.${req.id}`, status: 'eq.held', preview_draft_id: 'is.null', select: 'id' },
      { preview_draft_id: id }
    );
    return id;
  } catch (e) {
    console.warn('[production] 미리 보기 사본 실패:', e && e.statusCode ? e.statusCode : 'error');
    return null;
  }
}

/**
 * 미리 보기 사본 치우기 — 제작 시작(정식 사본이 생긴다) · 거둠 · 못 받음 뒤. 버린 설계로 돌린다 (지우지 않는다 — planner-drafts.js 의 버리기와 같다).
 * 던지지 않는다.
 */
export async function discardPreview(env, factoryId, requestId) {
  if (!isUuid(factoryId)) return false;
  try {
    const rows = await updateBy(
      env,
      'planner_drafts',
      {
        company_id: `eq.${factoryId}`,
        id: `eq.${previewDraftIdOf(requestId)}`,
        discarded_at: 'is.null',
        select: 'id',
      },
      { discarded_at: new Date().toISOString() }
    );
    return Boolean(rows && rows.length);
  } catch (e) {
    console.warn('[production] 미리 보기 치우기 실패:', e && e.statusCode ? e.statusCode : 'error');
    return false;
  }
}

/**
 * 받기의 몸통 — 이 팩토리 company 에 고객 · 프로젝트를 만들고 의뢰를 from(chosen | held) → accepted 로 잠근 뒤 정식 설계 사본.
 * 잠금에 지면(그사이 거둠 · 답 없음) 만든 줄을 지우고 409 not_open.
 * @returns {Promise<{ accepted: object, customerId: string, projectId: string, draftId: string|null }>}
 */
async function acceptInto(env, { req, factoryId, from, author }) {
  const manager = (await companiesById(env, [req.company_id])).get(req.company_id) || null;
  const customer = await factoryCustomerOf(env, factoryId, req, manager);
  let projectId = null;
  const undo = async () => {
    if (projectId) await restDelete(env, 'projects', { id: `eq.${projectId}` }).catch(() => null);
    if (customer.owned)
      await restDelete(env, 'customers', { id: `eq.${customer.id}` }).catch(() => null);
  };
  try {
    const p = await insertOne(
      env,
      'projects',
      await withColor(env, factoryId, {
        company_id: factoryId,
        customer_id: customer.id,
        title: factoryProjectTitle(manager ? manager.name : '', req.item),
        status: 'active',
      })
    );
    if (!p || !p.id) throw new DbError('프로젝트를 만들지 못했습니다');
    projectId = p.id;
  } catch (e) {
    await undo();
    throw e;
  }
  // 의뢰 잠금 — 읽은 차례 그대로 이 팩토리의 답 기다림(제작 대기)일 때만 (그사이 거둠 · 답 없음이면 0행)
  const locked = await updateBy(
    env,
    'production_requests',
    {
      id: `eq.${req.id}`,
      status: `eq.${from}`,
      round: `eq.${req.round}`,
      factory_company_id: `eq.${factoryId}`,
      select: REQUEST_COLUMNS,
    },
    { status: 'accepted', factory_project_id: projectId }
  ).catch(async (e) => {
    await undo();
    throw e;
  });
  if (!locked || !locked.length) {
    await undo();
    throw conflict('그사이 의뢰가 바뀌었습니다. 다시 불러오세요', 'not_open');
  }
  const accepted = locked[0];
  const draftId = await copyDraftToFactory(env, accepted, factoryId, author);
  return { accepted, customerId: customer.id, projectId, draftId };
}

/**
 * 제작 시작 — 영업 사원이 계약금 뒤에 누른다 (manager.js startRequest 가 계약금 · 권한을 본 뒤 부른다).
 * 제작 대기(held)인 의뢰를 받음(accepted)으로: 고른 팩토리에 고객 · 프로젝트 · 그때의 설계로 정식 사본.
 * 팩토리 대표 · 실장에게 앱 알림 (production_offered 의 시작 글 — 0088 은 알림 종류를 더하지 않는다).
 * @returns {Promise<{ project_id: string, draft_id: string|null }>}
 */
export async function startHeldRequest(env, { req, user, ctx }) {
  const factoryId = req.factory_company_id;
  const rec = await selectOne(env, 'production_recommendations', {
    request_id: `eq.${req.id}`,
    company_id: `eq.${factoryId}`,
    round: `eq.${req.round}`,
    chosen: 'eq.true',
    select: `${REC_COLUMNS},responded_by`,
  });
  // 정식 사본의 만든 사람 = 미리 받은 팩토리 사람 (없으면 시작을 누른 사람)
  const author = { id: rec && isUuid(rec.responded_by) ? rec.responded_by : user.id };
  const { projectId, draftId } = await acceptInto(env, { req, factoryId, from: 'held', author });
  if (rec && !rec.response) await closeStale(env, rec, { ...req, status: 'accepted' });
  // 정식 사본이 생겼으면 미리 보기는 치운다 (같은 설계가 둘로 보이지 않게). 정식 사본이 안 됐으면 미리 보기를 남긴다
  if (draftId) await discardPreview(env, factoryId, req.id);
  await later(
    ctx,
    notifyActors(env, {
      companyId: factoryId,
      kind: 'production_offered',
      params: { item: req.item, started: true },
      refId: rec ? rec.id : req.id,
      dedupeSuffix: 'started',
    })
  );
  // 프로젝트 일지 — 영업 사원 업체 쪽에는 누가 제작을 시작했는지, 받은 팩토리 쪽에는 새 프로젝트
  //   (영업 사원은 그 팩토리 구성원이 아니라 이름을 싣지 않는다)
  await logProject(env, ctx, {
    companyId: req.company_id,
    projectId: req.project_id,
    actor: { id: user.id },
    type: 'request_started',
    subject: { type: 'request', id: req.id },
  });
  await logProject(env, ctx, {
    companyId: factoryId,
    projectId,
    actor: { kind: 'system' },
    type: 'project_created',
    subject: { type: 'project', id: projectId },
  });
  await logProject(env, ctx, {
    companyId: factoryId,
    projectId,
    actor: { kind: 'system' },
    type: 'request_received',
    subject: { type: 'request', id: req.id },
  });
  return { project_id: projectId, draft_id: draftId };
}

/** 미리 받기 — chosen → held 「제작 대기」 + 미리 보기 사본. Manager 대표 · 실장에게 앱 알림 (production_answered 의 held 글) */
async function holdOffer(env, { rec, req, companyId, user, ctx }) {
  const locked = await updateBy(
    env,
    'production_requests',
    {
      id: `eq.${req.id}`,
      status: 'eq.chosen',
      round: `eq.${req.round}`,
      factory_company_id: `eq.${companyId}`,
      select: REQUEST_COLUMNS,
    },
    { status: 'held' }
  );
  if (!locked || !locked.length)
    throw conflict('그사이 의뢰가 바뀌었습니다. 다시 불러오세요', 'not_open');
  await updateBy(
    env,
    'production_recommendations',
    { id: `eq.${rec.id}`, response: 'is.null', select: 'id' },
    { response: 'accepted', responded_by: user.id }
  ).catch((e) =>
    console.warn('[production] 미리 받기 기록 실패:', e && e.statusCode ? e.statusCode : 'error')
  );
  const previewId = await copyPreviewToFactory(env, locked[0], companyId, user);
  await later(
    ctx,
    notifyActors(env, {
      companyId: req.company_id,
      kind: 'production_answered',
      params: { answer: 'held' },
      refId: rec.id,
      // 설치일이 바뀌어 다시 물은 뒤 또 미리 받으면 또 알린다 (고른 때가 새로 찍힌다 — DB 0104)
      dedupeSuffix: `held:${rec.chosen_at || ''}`,
    })
  );
  await logProject(env, ctx, {
    companyId: req.company_id,
    projectId: req.project_id,
    actor: { kind: 'system' },
    type: 'request_held',
    subject: { type: 'request', id: req.id },
  });
  return {
    request_id: req.id,
    status: 'held',
    customer_id: null,
    project_id: null,
    draft_id: null,
    preview_draft_id: previewId,
  };
}

/** POST /factory/production-requests/:id/accept */
export async function acceptFactoryRequest(env, { user, params, ctx, nowMs = Date.now() }) {
  const { companyId } = await companyOf(env, user, { manage: true });
  return guard(async () => {
    const { rec, req } = await loadOffer(env, companyId, params.id);
    // 두 번 눌러도 같은 답 — 이미 받은 의뢰는 이어진 프로젝트 그대로 (설계 사본이 빠졌으면 다시 만든다)
    if (
      req.status === 'accepted' &&
      req.factory_company_id === companyId &&
      req.round === rec.round &&
      req.factory_project_id
    ) {
      const p = await selectOne(env, 'projects', {
        id: `eq.${req.factory_project_id}`,
        select: 'id,customer_id',
      });
      const draftId = await copyDraftToFactory(env, req, companyId, user);
      if (!rec.response) await closeStale(env, rec, req);
      return {
        request_id: req.id,
        status: 'accepted',
        customer_id: p ? p.customer_id : null,
        project_id: req.factory_project_id,
        draft_id: draftId,
      };
    }
    // 제작 대기인 의뢰를 다시 누르면 — 미리 보기 사본이 빠졌으면 다시 만든다
    if (req.status === 'held' && req.factory_company_id === companyId && req.round === rec.round) {
      const previewId = await copyPreviewToFactory(env, req, companyId, user);
      if (!rec.response) await closeStale(env, rec, req);
      return {
        request_id: req.id,
        status: 'held',
        customer_id: null,
        project_id: null,
        draft_id: null,
        preview_draft_id: previewId,
      };
    }
    assertOpen(rec, req, nowMs);
    // 미리 받기 (DB 0088) — 팩토리 프로젝트 · 정식 사본은 영업 사원이 제작을 시작할 때
    if (await holdReady(env)) return holdOffer(env, { rec, req, companyId, user, ctx });
    // DB 0088 전 — 예전 그대로 받으면 바로 accepted (계약금은 의뢰를 낼 때 봤다)
    const { customerId, projectId, draftId } = await acceptInto(env, {
      req,
      factoryId: companyId,
      from: 'chosen',
      author: user,
    });
    await updateBy(
      env,
      'production_recommendations',
      { id: `eq.${rec.id}`, response: 'is.null', select: 'id' },
      { response: 'accepted', responded_by: user.id }
    ).catch((e) =>
      console.warn('[production] 받기 기록 실패:', e && e.statusCode ? e.statusCode : 'error')
    );
    await later(
      ctx,
      notifyActors(env, {
        companyId: req.company_id,
        kind: 'production_answered',
        params: { answer: 'accepted' },
        refId: rec.id,
        dedupeSuffix: 'accepted',
      })
    );
    // 프로젝트 일지 — 영업 사원 업체 쪽에는 「팩토리가 받았다」(팩토리 사람은 그 업체 구성원이 아니라 이름을 싣지 않는다),
    //   받은 팩토리 쪽에는 새 프로젝트와 누가 받았는지
    await logProject(env, ctx, {
      companyId: req.company_id,
      projectId: req.project_id,
      actor: { kind: 'system' },
      type: 'request_accepted',
      subject: { type: 'request', id: req.id },
    });
    await logProject(env, ctx, {
      companyId,
      projectId,
      actor: { id: user.id },
      type: 'project_created',
      subject: { type: 'project', id: projectId },
    });
    await logProject(env, ctx, {
      companyId,
      projectId,
      actor: { id: user.id },
      type: 'request_received',
      subject: { type: 'request', id: req.id },
    });
    return {
      request_id: req.id,
      status: 'accepted',
      customer_id: customerId,
      project_id: projectId,
      draft_id: draftId,
    };
  });
}

function parseReason(body) {
  const raw = body && body.reason;
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string')
    throw new ValidationError('reason 은 글이어야 합니다', { field: 'reason' });
  const reason = raw.trim();
  if (charLen(reason) > REASON_MAX)
    throw new ValidationError(`reason 은 ${REASON_MAX}자까지입니다`, { field: 'reason' });
  return reason || null;
}

/** 못 받음 · 답 없음 뒤 — Manager 대표 · 실장 앱 알림 + 본사 Slack (던지지 않는다) */
async function noticeReturned(env, req, rec, answer) {
  const manager =
    (await companiesById(env, [req.company_id]).catch(() => new Map())).get(req.company_id) || null;
  await Promise.all([
    notifyActors(env, {
      companyId: req.company_id,
      kind: 'production_answered',
      params: { answer },
      refId: rec.id,
      dedupeSuffix: answer,
    }),
    notifyHq(env, answer, req, manager),
  ]);
}

/** POST /factory/production-requests/:id/decline { reason? } */
export async function declineFactoryRequest(env, { user, params, body, ctx, nowMs = Date.now() }) {
  const { companyId } = await companyOf(env, user, { manage: true });
  const reason = parseReason(body);
  return guard(async () => {
    const { rec, req } = await loadOffer(env, companyId, params.id);
    // 제작 대기(미리 받은 뒤)에도 못 받음으로 돌려보낼 수 있다 — 기한이 없다 (DB 0088)
    const held = offerState(rec, req) === 'held';
    if (!held) assertOpen(rec, req, nowMs);
    const locked = await updateBy(
      env,
      'production_requests',
      {
        id: `eq.${req.id}`,
        status: held ? 'eq.held' : 'eq.chosen',
        round: `eq.${req.round}`,
        factory_company_id: `eq.${companyId}`,
        select: 'id,status',
      },
      { status: 'declined' }
    );
    if (!locked || !locked.length)
      throw conflict('그사이 의뢰가 바뀌었습니다. 다시 불러오세요', 'not_open');
    await updateBy(
      env,
      'production_recommendations',
      // 미리 받은 줄은 답이 accepted 로 적혀 있다 — 의뢰가 declined 가 된 뒤 한 번 고친다 (DB 지킴이)
      {
        id: `eq.${rec.id}`,
        response: rec.response === 'accepted' ? 'eq.accepted' : 'is.null',
        select: 'id',
      },
      { response: 'declined', reason, responded_by: user.id }
    ).catch((e) =>
      console.warn('[production] 못 받음 기록 실패:', e && e.statusCode ? e.statusCode : 'error')
    );
    // 미리 보기 사본 — 제작 대기에서, 또는 설치일이 바뀌어 다시 물은 뒤(사본이 남아 있다 — DB 0104) 못 받으면 치운다
    await discardPreview(env, companyId, req.id);
    await later(ctx, noticeReturned(env, req, rec, 'declined'));
    await logProject(env, ctx, {
      companyId: req.company_id,
      projectId: req.project_id,
      actor: { kind: 'system' },
      type: 'request_declined',
      subject: { type: 'request', id: req.id },
    });
    return { request_id: req.id, status: 'declined' };
  });
}

/** 답 늦음 알림 — 기한까지 이만큼 남은 때 (고른 뒤 24 - 12 = 12시간째) */
export const REMIND_LEFT_HOURS = 12;
const MINUTE_MS = 60 * 1000;

/**
 * 1분 cron — 기한까지 REMIND_LEFT_HOURS 시간 남은 그 1분(기한 - 12시간이 (지금 - 1분, 지금] 안)에 든 답 기다림마다 한 번:
 *   팩토리 대표 · 실장 앱 알림(production_offered 「제작 의뢰 답 기한」, 같은 의뢰 · 차례에 한 번 — dedupe remind) ·
 *   본사 Slack 「답 늦음」. 기록 칸 없이 1분 칸으로 한 번만 보낸다 (cron 한 번을 건너뛰면 그 의뢰는 다시 알리지 않는다 —
 *   앱 알림함 · 「답할 시간」 표시는 그대로 남는다). 0050 전이면 조용히 건너뛴다. 던지지 않는다.
 */
export async function runProductionOfferReminder(env, { nowMs = Date.now() } = {}) {
  const out = { reminded: 0, failed: 0 };
  const mark = nowMs + REMIND_LEFT_HOURS * 3600 * 1000;
  let recs;
  try {
    recs =
      (await selectMany(env, 'production_recommendations', {
        chosen: 'eq.true',
        response: 'is.null',
        expires_at: `lte.${new Date(mark).toISOString()}`,
        select: REC_COLUMNS,
        order: 'expires_at.desc',
        limit: String(EXPIRE_BATCH),
      })) || [];
  } catch (e) {
    if (e instanceof DbError && /PGRST20[45]|42P01|42703/.test(String(e.message || ''))) return { ...out, skipped: 'db' };
    console.error('[production] 답 늦음 읽기 실패:', e && e.statusCode ? e.statusCode : 'error');
    return { ...out, failed: 1 };
  }
  const due = recs.filter((rec) => {
    const at = Date.parse(expiresAtOf(rec) || '');
    return Number.isFinite(at) && at > mark - MINUTE_MS && at <= mark;
  });
  for (const rec of due) {
    try {
      const req = await loadRequest(env, rec.request_id);
      if (offerState(rec, req) !== 'open') continue;
      const companies = await companiesById(env, [req.company_id, rec.company_id]).catch(() => new Map());
      await Promise.all([
        notifyActors(env, {
          companyId: rec.company_id,
          kind: 'production_offered',
          params: { item: req.item, hoursLeft: REMIND_LEFT_HOURS },
          refId: rec.id,
          dedupeSuffix: `remind:${rec.chosen_at || ''}`,
        }),
        notifyHq(env, 'late', req, companies.get(req.company_id) || null, {
          factoryName: (companies.get(rec.company_id) || {}).name || '',
          hoursLeft: REMIND_LEFT_HOURS,
        }),
      ]);
      out.reminded += 1;
    } catch (e) {
      out.failed += 1;
      console.error('[production] 답 늦음 알림 실패:', e && e.statusCode ? e.statusCode : 'error');
    }
  }
  return out;
}

/**
 * 1분 cron — 24시간 지난 답 기다림을 답 없음(expired)으로. 의뢰 잠금에 지는 줄(그사이 받음 · 거둠)은 의뢰에 맞춰 닫는다.
 * 0050 적용 전이면 조용히 건너뛴다. 던지지 않는다.
 */
export async function runProductionOfferExpiry(
  env,
  { nowMs = Date.now(), limit = EXPIRE_BATCH } = {}
) {
  const out = { expired: 0, closed: 0, failed: 0 };
  let recs;
  try {
    recs =
      (await selectMany(env, 'production_recommendations', {
        chosen: 'eq.true',
        response: 'is.null',
        expires_at: `lte.${new Date(nowMs).toISOString()}`,
        select: REC_COLUMNS,
        order: 'expires_at.asc',
        limit: String(limit),
      })) || [];
  } catch (e) {
    if (e instanceof DbError && /PGRST20[45]|42P01|42703/.test(String(e.message || '')))
      return { ...out, skipped: 'db' };
    console.error('[production] 답 없음 읽기 실패:', e && e.statusCode ? e.statusCode : 'error');
    return { ...out, failed: 1 };
  }
  for (const rec of recs) {
    try {
      const req = await loadRequest(env, rec.request_id);
      if (offerState(rec, req) !== 'open') {
        await closeStale(env, rec, req);
        out.closed += 1;
        continue;
      }
      const locked = await updateBy(
        env,
        'production_requests',
        {
          id: `eq.${req.id}`,
          status: 'eq.chosen',
          round: `eq.${rec.round}`,
          factory_company_id: `eq.${rec.company_id}`,
          select: 'id',
        },
        { status: 'expired' }
      );
      if (!locked || !locked.length) {
        await closeStale(env, rec, await loadRequest(env, rec.request_id));
        out.closed += 1;
        continue;
      }
      await updateBy(
        env,
        'production_recommendations',
        { id: `eq.${rec.id}`, response: 'is.null', select: 'id' },
        { response: 'expired' }
      );
      // 다시 물은 뒤 답이 없으면 남아 있던 미리 보기 사본을 치운다 (DB 0104 — 없으면 그대로 지나간다)
      await discardPreview(env, rec.company_id, req.id);
      await noticeReturned(env, req, rec, 'expired');
      await logProject(env, null, {
        companyId: req.company_id,
        projectId: req.project_id,
        actor: { kind: 'system' },
        type: 'request_expired',
        subject: { type: 'request', id: req.id },
      });
      out.expired += 1;
    } catch (e) {
      out.failed += 1;
      console.error('[production] 답 없음 처리 실패:', e && e.statusCode ? e.statusCode : 'error');
    }
  }
  return out;
}

/**
 * Manager 업체 쪽 제작 의뢰 (DB 0050).
 *
 *   POST /production-requests                 의뢰 내기 (Manager 등급 업체의 대표 · 실장)
 *        { draft_id? | design_id?, project_id?, note?, sido?, gugun?, wanted_done_date, install_time? } → 201 의뢰 한 줄
 *        설치일 먼저 (2026-12-08 대표님 「설치일에 따라 팩토리 상황에 대한 제작의뢰 승인 여부 달라질 수 있으니 제작의뢰 전 설치일 확정」):
 *          wanted_done_date = 설치일(필수, 422 install_date_required) — 팩토리는 이 날을 보고 미리 받기 · 못 받음을 고르고, 본사 추천 점수도 이 날로 센다.
 *          앱 설계가 이어지면 그 설계의 설치 일정과 맞춘다 — 없으면 이 날 + install_time(HH:MM, 그때 필수)으로 설치 일정을 넣고,
 *          있으면 같은 날이어야 한다(409 install_date_mismatch { install_date }).
 *        설계는 간편 플래너 설계(draft_id) · 앱 설계(design_id) 중 하나 이상 — 둘 다 이 업체 것만.
 *        앱 설계가 플래너에서 온 것이면 그 플래너 설계를, 플래너 설계에 앱 설계가 있으면 그 앱 설계 · 프로젝트를 같이 잇는다.
 *        같은 설계로 열린 의뢰(받음 · 거둠 전)는 하나뿐 (409 open_request). 본사에 Slack 알림.
 *        계약금 전에도 낸다 (2026-12-02 대표님 — 계약금은 「제작 시작」 때 본다. DB 0088 전에는 예전대로 계약금 뒤에만).
 *   GET  /production-requests                 내 업체 의뢰 목록 (구성원) → { ready, can_act, can_create, items }
 *                                             items[].expires_at — 팩토리 답 기다림(chosen)이면 답할 기한, 아니면 null
 *     items[] · 하나에 받은 팩토리의 진행 단계 work_stage · stage_at · installed_at · done_at (DB 0097, 전이면 null) · factory { company_id, name }
 *   GET  /production-requests/:id             의뢰 하나 + 지금 차례 추천 팩토리(이름 · 지역 · 하는 품목 · 본사 소개 — 점수 없음) + 고른 기록
 *   POST /production-requests/:id/choose      { company_id } 추천 팩토리 하나 고르기 (대표 · 실장) → 그 팩토리 대표 · 실장에게 앱 알림
 *   POST /production-requests/:id/start       제작 시작 (대표 · 실장) — 팩토리가 미리 받은 의뢰(제작 대기 held)를 계약금 뒤에 정식 의뢰로.
 *                                             계약금 받은 날이 적힌 수주가 없으면 409 deposit_required. 팩토리에 프로젝트 · 정식 설계 사본이 생기고
 *                                             그 대표 · 실장에게 앱 알림 → { id, status: 'accepted' }
 *   POST /production-requests/:id/cancel      거두기 (대표 · 실장, 제작 시작 전에는 언제든) → 답 기다리던 · 미리 받은 팩토리가 있으면 그 대표 · 실장에게 앱 알림
 *
 * 의뢰를 내는 것은 plan manager(등급) 업체만 — company_members.role 의 manager 는 직책(실장)이다.
 * 보기 · 고르기 · 거두기는 그 의뢰를 낸 업체의 구성원 (등급이 바뀌어도 낸 의뢰는 그 업체 것).
 */

import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  insertOne,
  selectMany,
  selectOne,
  updateBy,
} from '../supabase.js';
import { SIDO } from '../consult-notify.js';
import { DRAFT_ID_RE } from '../planner-drafts.js';
import { PLANNER_SOURCE } from '../planner-handoff.js';
import { logProject } from '../project-log.js';
import { depositPaidIn, depositRequiredError } from '../order-events.js';
import {
  CANCELLABLE,
  LIST_LIMIT,
  NOTE_MAX,
  REQUEST_COLUMNS,
  canRequest,
  charLen,
  closeStale,
  companiesById,
  conflict,
  currentRecs,
  draftsOf,
  expiresAtOf,
  factoryView,
  guard,
  guardRead,
  holdReady,
  inPool,
  isUuid,
  itemsOfCompanies,
  later,
  loadRequest,
  myCompanyOf,
  notifyActors,
  notifyHq,
  offerHistory,
  projectsById,
  recsOf,
  requestBase,
  loadRequestStaged,
  selectRequestsStaged,
  stageView,
} from './common.js';
import { discardPreview, startHeldRequest } from './factory.js';
import { createSchedules } from '../schedules.js';
import { isMissingRelation } from '../work-order-data.js';
import { notifyCustomer } from '../push/customer-hooks.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const KST_MS = 9 * 3600 * 1000;
/** 일정 시각 → 한국 날짜 'YYYY-MM-DD' */
const kstDayOf = (at) => {
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? new Date(ms + KST_MS).toISOString().slice(0, 10) : null;
};
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function optText(value, max, field, label) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string')
    throw new ValidationError(`${label}은(는) 글이어야 합니다`, { field });
  const s = value.trim();
  if (!s) return null;
  if (charLen(s) > max) throw new ValidationError(`${label}은(는) ${max}자까지입니다`, { field });
  return s;
}

/** 의뢰 본문 검사 (순수) → { draft_id, design_id, project_id, note, sido, gugun, wanted_done_date(설치일), install_time } */
export function parseRequest(body) {
  const b = isPlain(body) ? body : {};
  const draftId =
    b.draft_id === undefined || b.draft_id === null || b.draft_id === '' ? null : b.draft_id;
  if (draftId !== null && !(typeof draftId === 'string' && DRAFT_ID_RE.test(draftId)))
    throw new ValidationError('draft_id 형식이 아닙니다', { field: 'draft_id' });
  const designId =
    b.design_id === undefined || b.design_id === null || b.design_id === '' ? null : b.design_id;
  if (designId !== null && !isUuid(designId))
    throw new ValidationError('design_id 형식이 아닙니다', { field: 'design_id' });
  if (!draftId && !designId) {
    const err = new ValidationError('의뢰할 설계를 골라 주세요 (draft_id 또는 design_id)', {
      field: 'draft_id',
    });
    err.code = 'design_required';
    throw err;
  }
  const projectId =
    b.project_id === undefined || b.project_id === null || b.project_id === ''
      ? null
      : b.project_id;
  if (projectId !== null && !isUuid(projectId))
    throw new ValidationError('project_id 형식이 아닙니다', { field: 'project_id' });
  const note = optText(b.note, NOTE_MAX, 'note', '요청 메모');
  const sido = optText(b.sido, 20, 'sido', '시/도');
  const gugun = optText(b.gugun, 40, 'gugun', '시/군/구');
  if (sido && !SIDO.includes(sido))
    throw new ValidationError('시/도 이름이 목록에 없습니다', { field: 'sido' });
  if (gugun && !sido)
    throw new ValidationError('시/군/구는 시/도와 같이 적어 주세요', { field: 'gugun' });
  // 설치일 — 필수 (2026-12-08). 칸 이름은 예전 그대로 wanted_done_date
  const v = b.wanted_done_date;
  if (v === undefined || v === null || v === '') {
    const err = new ValidationError('설치일을 골라 주세요 — 제작 의뢰 전에 설치일을 정합니다', {
      field: 'wanted_done_date',
    });
    err.code = 'install_date_required';
    throw err;
  }
  if (
    typeof v !== 'string' ||
    !DATE_RE.test(v) ||
    new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v
  )
    throw new ValidationError('wanted_done_date 는 YYYY-MM-DD 날짜입니다', {
      field: 'wanted_done_date',
    });
  const wanted = v;
  let installTime = null;
  if (b.install_time !== undefined && b.install_time !== null && b.install_time !== '') {
    if (typeof b.install_time !== 'string' || !TIME_RE.test(b.install_time))
      throw new ValidationError('install_time 은 HH:MM 시각입니다', { field: 'install_time' });
    installTime = b.install_time;
  }
  return {
    draft_id: draftId,
    design_id: designId,
    project_id: projectId,
    note,
    sido,
    gugun,
    wanted_done_date: wanted,
    install_time: installTime,
  };
}

/**
 * 앱 설계의 설치 일정 — 취소하지 않은 설치 일정 가운데 가장 늦은 것 | null. 일정 표가 없으면(옛 DB) undefined.
 * (orders.js installOfDesign 과 같은 질의)
 */
async function installOf(env, designId) {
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

/** 의뢰를 낼 수 있는 사람 — Manager 등급 업체의 대표 · 실장 */
async function requesterOf(env, user) {
  const me = await myCompanyOf(env, user);
  if (!canRequest(me.company))
    throw new ForbiddenError('제작 의뢰는 Manager 등급 업체만 낼 수 있습니다', 'not_manager_plan');
  if (!me.canAct)
    throw new ForbiddenError('업체 대표 · 실장만 제작 의뢰를 낼 수 있습니다', 'not_manager');
  return me;
}

/** 내 업체의 의뢰 — 남의 의뢰는 있는지도 모르게 404. act 면 대표 · 실장 */
async function myRequestOf(env, user, id, { act = false, stage = false } = {}) {
  const me = await myCompanyOf(env, user);
  if (act && !me.canAct)
    throw new ForbiddenError('업체 대표 · 실장만 할 수 있습니다', 'not_manager');
  // stage — 받은 팩토리의 진행 단계 칸까지 (DB 0097 전이면 예전 칸만)
  const req = stage
    ? (await loadRequestStaged(env, id, { companyId: me.company.id })).req
    : await loadRequest(env, id, { companyId: me.company.id });
  return { ...me, req };
}

/**
 * 이 의뢰의 계약금을 받았나 — 의뢰에 이어진 설계 · 프로젝트, 지금 그 플래너 설계에 이어진 앱 설계 · 프로젝트의
 * 취소 아닌 수주 가운데 계약금 줄에 받은 날이 적힌 것이 있나 (의뢰를 낸 뒤에 앱으로 보내고 계약을 만들어도 찾는다).
 * @returns {Promise<{ paid: boolean, orders: number }>}
 */
export async function requestDeposit(env, req) {
  const companyId = req.company_id;
  const designIds = new Set([req.design_id].filter(isUuid));
  const projectIds = new Set([req.project_id].filter(isUuid));
  if (req.draft_id) {
    const [linked, draft] = await Promise.all([
      selectOne(env, 'designs', {
        company_id: `eq.${companyId}`,
        source: `eq.${PLANNER_SOURCE}`,
        source_ref: `eq.${req.draft_id}`,
        select: 'id,project_id',
      }),
      selectOne(env, 'planner_drafts', {
        company_id: `eq.${companyId}`,
        id: `eq.${req.draft_id}`,
        select: 'id,summary',
      }),
    ]);
    if (linked && isUuid(linked.id)) designIds.add(linked.id);
    if (linked && isUuid(linked.project_id)) projectIds.add(linked.project_id);
    const pid = draft && draft.summary && typeof draft.summary === 'object' ? draft.summary.projectId : null;
    if (isUuid(pid)) projectIds.add(pid);
  }
  const liveOrders = async (key, ids) =>
    ids.size
      ? (await selectMany(env, 'orders', {
          [key]: ids.size === 1 ? `eq.${[...ids][0]}` : `in.(${[...ids].join(',')})`,
          company_id: `eq.${companyId}`,
          status: 'neq.cancelled',
          select: 'id',
          limit: '50',
        })) || []
      : [];
  const orderIds = [
    ...new Set(
      [...(await liveOrders('design_id', designIds)), ...(await liveOrders('project_id', projectIds))].map(
        (o) => o.id
      )
    ),
  ];
  return { paid: await depositPaidIn(env, orderIds), orders: orderIds.length };
}

/** 제작 대기인 의뢰들의 계약금 — id → true | false (읽지 못하면 null: 화면은 단추를 그대로 두고 서버가 다시 본다) */
export async function depositsOf(env, rows) {
  const held = (rows || []).filter((r) => r.status === 'held');
  const out = new Map();
  await Promise.all(
    held.map(async (r) => {
      try {
        out.set(r.id, (await requestDeposit(env, r)).paid);
      } catch {
        out.set(r.id, null);
      }
    })
  );
  return out;
}

/** POST /production-requests */
export async function createRequest(env, { user, body, ctx }) {
  const { company } = await requesterOf(env, user);
  const input = parseRequest(body);
  return guard(async () => {
    let design = null;
    if (input.design_id) {
      design = await selectOne(env, 'designs', {
        id: `eq.${input.design_id}`,
        company_id: `eq.${company.id}`,
        select: 'id,company_id,project_id,source,source_ref',
      });
      if (!design) throw new NotFoundError('설계를 찾을 수 없습니다');
    }
    // 플래너에서 온 앱 설계면 그 플래너 설계를 같이 잇는다
    let draftId = input.draft_id;
    if (
      !draftId &&
      design &&
      design.source === PLANNER_SOURCE &&
      DRAFT_ID_RE.test(String(design.source_ref || ''))
    )
      draftId = design.source_ref;
    let draft = null;
    if (draftId) {
      draft = await selectOne(env, 'planner_drafts', {
        company_id: `eq.${company.id}`,
        id: `eq.${draftId}`,
        select: 'id,name,item,rev,summary,discarded_at',
      });
      if (!draft || draft.discarded_at) {
        if (input.draft_id) throw new NotFoundError('설계를 찾을 수 없습니다');
        draft = null;
      }
    }
    // 플래너 설계를 앱에 보낸 적이 있으면 그 앱 설계도 잇는다 (DB 0035 designs_source_ref_key)
    if (!design && draft) {
      design = await selectOne(env, 'designs', {
        company_id: `eq.${company.id}`,
        source: `eq.${PLANNER_SOURCE}`,
        source_ref: `eq.${draft.id}`,
        select: 'id,company_id,project_id,source,source_ref',
      });
    }
    let project = null;
    const projectId = input.project_id || (design && design.project_id) || null;
    if (projectId) {
      project = await selectOne(env, 'projects', {
        id: `eq.${projectId}`,
        company_id: `eq.${company.id}`,
        select: 'id,company_id,title,status',
      });
      if (input.project_id) {
        if (!project) throw new NotFoundError('프로젝트를 찾을 수 없습니다');
        if (project.status !== 'active')
          throw conflict('진행 중인 프로젝트만 이을 수 있습니다', 'project_closed', {
            status: project.status,
          });
      } else if (!project || project.status !== 'active') project = null;
    }
    // 계약금은 「제작 시작」 때 본다 (대표님 2026-12-02 — 팩토리가 먼저 받아 보고, 계약금 뒤 영업 사원이 시동을 건다. startRequest).
    // DB 0088 전에는 예전대로 — 계약금을 받기 전에는 제작 의뢰를 내지 못한다 (대표님 2026-11-23): 이 설계나 프로젝트의
    // 취소 아닌 수주 가운데 계약금 줄에 받은 날이 적힌 것이 있어야 한다
    const gateAtStart = await holdReady(env);
    const liveOrders = async (key, id) =>
      id
        ? (await selectMany(env, 'orders', {
            [key]: `eq.${id}`,
            company_id: `eq.${company.id}`,
            status: 'neq.cancelled',
            select: 'id',
            limit: '50',
          })) || []
        : [];
    const orderIds = gateAtStart
      ? []
      : [
          ...new Set(
            [
              ...(await liveOrders('design_id', design && design.id)),
              ...(await liveOrders('project_id', project && project.id)),
            ].map((o) => o.id)
          ),
        ];
    if (!gateAtStart && !(await depositPaidIn(env, orderIds)))
      throw depositRequiredError(
        orderIds.length
          ? '계약금 입금을 적어야 제작 의뢰를 낼 수 있습니다 — 수주 창 수금에서 계약금 받은 날을 적어 주세요'
          : '계약금을 받은 수주가 있어야 제작 의뢰를 낼 수 있습니다 — 확인서 승인 뒤 계약을 만들고 계약금 받은 날을 적어 주세요'
      );
    // 설치일 — 앱 설계가 이어지면 그 설계의 설치 일정과 맞춘다 (2026-12-08). 의뢰를 넣기 전에 다 본다
    const install = design ? await installOf(env, design.id) : undefined;
    if (install) {
      const day = kstDayOf(install.scheduled_at);
      if (day && day !== input.wanted_done_date)
        throw conflict(
          `설치일이 앱의 설치 일정(${day})과 다릅니다 — 같은 날을 고르거나 앱 수주 창에서 설치일을 바꿔 주세요`,
          'install_date_mismatch',
          { install_date: day }
        );
    }
    const makeInstall = install === null;
    if (makeInstall && !input.install_time)
      throw new ValidationError('설치 시각을 골라 주세요', { field: 'install_time' });
    // 앱 설계에 설치 일정이 없다 — 의뢰보다 먼저 그 날로 넣는다 (업무 달력 「설치」, 고객 앱 알림).
    //   일정은 영업 사원이 고른 날 그대로라 의뢰가 막혀도(열린 의뢰 409 등) 남겨 둔다 — 다음 의뢰는 그 날과 맞춘다
    if (makeInstall) {
      const made = await createSchedules(env, ctx, {
        designId: design.id,
        user,
        body: {
          items: [
            {
              type: 'installation',
              scheduled_at: `${input.wanted_done_date}T${input.install_time}:00+09:00`,
            },
          ],
        },
      });
      const s = made && made.schedules && made.schedules[0];
      if (s && s.id)
        await later(
          ctx,
          notifyCustomer(env, { designId: design.id, change: 'install', at: s.scheduled_at, refId: s.id, dedupeSuffix: 'set' })
        );
    }
    let row;
    try {
      row = await insertOne(env, 'production_requests', {
        company_id: company.id,
        draft_id: draft ? draft.id : null,
        draft_rev: draft ? draft.rev : null,
        design_id: design ? design.id : null,
        project_id: project ? project.id : null,
        item:
          draft && typeof draft.item === 'string' && /^[a-z_]{1,40}$/.test(draft.item)
            ? draft.item
            : null,
        note: input.note,
        sido: input.sido,
        gugun: input.gugun,
        wanted_done_date: input.wanted_done_date,
        created_by: user.id,
      });
    } catch (e) {
      if (e instanceof ConflictError)
        throw conflict('이 설계로 이미 열린 제작 의뢰가 있습니다', 'open_request');
      throw e;
    }
    if (!row || !row.id) throw conflict('제작 의뢰를 넣지 못했습니다', 'not_saved');
    await later(ctx, notifyHq(env, 'new', row, company));
    // 프로젝트 일지 — 프로젝트에 이어진 의뢰일 때만 적힌다
    await logProject(env, ctx, {
      companyId: company.id,
      projectId: project ? project.id : null,
      actor: { id: user.id },
      type: 'request_created',
      subject: { type: 'request', id: row.id },
    });
    const drafts = await draftsOf(env, [row]);
    const projects = project ? new Map([[project.id, project]]) : new Map();
    return { ...requestBase(row, { drafts, projects }), can_cancel: true, can_choose: false };
  });
}

const canCancel = (req) => CANCELLABLE.includes(req.status);

/** GET /production-requests */
export async function listMyRequests(env, { user }) {
  const { company, canAct } = await myCompanyOf(env, user);
  const head = { can_act: canAct, can_create: canAct && canRequest(company) };
  return guardRead(
    async () => {
      // 받은 팩토리의 진행 단계 칸(DB 0097)까지 — 칸이 없으면 예전 칸만 (단계 칸은 null)
      const { rows } = await selectRequestsStaged(env, {
        company_id: `eq.${company.id}`,
        select: REQUEST_COLUMNS,
        order: 'created_at.desc',
        limit: String(LIST_LIMIT),
      });
      if (!rows.length) return { ...head, items: [] };
      const [drafts, projects, recs] = await Promise.all([
        draftsOf(env, rows),
        projectsById(
          env,
          rows.map((r) => r.project_id)
        ),
        recsOf(
          env,
          rows.map((r) => r.id)
        ),
      ]);
      const [companies, deposits] = await Promise.all([
        companiesById(
          env,
          rows.map((r) => r.factory_company_id)
        ),
        depositsOf(env, rows),
      ]);
      return {
        ...head,
        items: rows.map((r) => {
          const factory = r.factory_company_id ? companies.get(r.factory_company_id) || null : null;
          const now = currentRecs(r, recs);
          // 답 기다림이면 고른 팩토리 줄의 기한 (화면이 의뢰마다 따로 읽지 않게)
          const waiting =
            r.status === 'chosen'
              ? now.find((x) => x.chosen && x.company_id === r.factory_company_id) || null
              : null;
          return {
            ...requestBase(r, { drafts, projects }),
            recommendation_count: now.length,
            factory: factory ? { company_id: factory.id, name: factory.name } : null,
            expires_at: waiting ? expiresAtOf(waiting) : null,
            can_cancel: canAct && canCancel(r),
            can_choose: canAct && r.status === 'recommended',
            // 제작 대기 — 계약금 받은 날이 적혔나 (true 면 「제작 시작」, false 면 계약금 먼저). 제작 대기가 아니면 null
            deposit_paid: r.status === 'held' ? (deposits.has(r.id) ? deposits.get(r.id) : null) : null,
            can_start: canAct && r.status === 'held',
            // 받은 팩토리의 진행 단계 (DB 0097) — 생산 중 · 출고 · 설치 완료 · 완료 보고
            ...stageView(r),
          };
        }),
      };
    },
    { ...head, items: [] }
  );
}

/** GET /production-requests/:id */
export async function getMyRequest(env, { user, params }) {
  return guard(async () => {
    const { canAct, req } = await myRequestOf(env, user, params.id, { stage: true });
    const recs = await recsOf(env, [req.id]);
    const now = currentRecs(req, recs);
    const ids = [
      ...new Set([...recs.map((r) => r.company_id), req.factory_company_id].filter(Boolean)),
    ];
    const [drafts, projects, companies, items, deposits] = await Promise.all([
      draftsOf(env, [req]),
      projectsById(env, [req.project_id]),
      companiesById(env, ids),
      itemsOfCompanies(
        env,
        now.map((r) => r.company_id)
      ),
      depositsOf(env, [req]),
    ]);
    const factory = req.factory_company_id ? companies.get(req.factory_company_id) || null : null;
    return {
      ...requestBase(req, { drafts, projects }),
      hq_note: req.round > 0 ? req.hq_note || null : null,
      factory: factory ? { company_id: factory.id, name: factory.name } : null,
      can_cancel: canAct && canCancel(req),
      can_choose: canAct && req.status === 'recommended',
      deposit_paid: req.status === 'held' ? (deposits.has(req.id) ? deposits.get(req.id) : null) : null,
      can_start: canAct && req.status === 'held',
      ...stageView(req),
      recommendations: now.map((r) => factoryView(r, req, { companies, items })),
      offers: offerHistory(req, recs, companies),
    };
  });
}

/** POST /production-requests/:id/choose { company_id } */
export async function chooseFactory(env, { user, params, body, ctx }) {
  const raw = body && body.company_id;
  if (!isUuid(raw)) throw new ValidationError('company_id 가 필요합니다', { field: 'company_id' });
  const companyId = raw.toLowerCase();
  return guard(async () => {
    const { req, company } = await myRequestOf(env, user, params.id, { act: true });
    if (req.status !== 'recommended')
      throw conflict('추천이 도착한 의뢰만 고를 수 있습니다', 'not_recommended', {
        status: req.status,
      });
    const rec = currentRecs(req, await recsOf(env, [req.id])).find(
      (r) => r.company_id === companyId
    );
    if (!rec) {
      const err = new ValidationError('본사가 이번에 추천한 팩토리가 아닙니다', {
        field: 'company_id',
      });
      err.code = 'not_recommended_company';
      throw err;
    }
    const factory = (await companiesById(env, [companyId])).get(companyId);
    if (!inPool(factory)) {
      const err = new ValidationError(
        '이 팩토리는 지금 의뢰를 받을 수 없습니다 — 본사에 다시 추천을 요청해 주세요',
        { reasons: ['inactive'] }
      );
      err.code = 'not_eligible';
      throw err;
    }
    // 1) 추천 줄 고르기 — 한 의뢰에 답을 기다리는 줄은 하나 (DB 유니크). 고른 때 · 기한은 DB 가 찍는다
    let taken;
    try {
      taken = await updateBy(
        env,
        'production_recommendations',
        {
          id: `eq.${rec.id}`,
          chosen: 'eq.false',
          response: 'is.null',
          select: 'id,request_id,company_id,round,chosen,chosen_at,expires_at,response',
        },
        { chosen: true }
      );
    } catch (e) {
      if (e instanceof ConflictError)
        throw conflict('그사이 의뢰가 바뀌었습니다. 다시 불러오세요', 'stale');
      throw e;
    }
    const picked = Array.isArray(taken) ? taken[0] : null;
    if (!picked) throw conflict('그사이 의뢰가 바뀌었습니다. 다시 불러오세요', 'stale');
    // 2) 의뢰 잠금 — 읽은 차례 그대로 추천 도착일 때만
    const locked = await updateBy(
      env,
      'production_requests',
      {
        id: `eq.${req.id}`,
        status: 'eq.recommended',
        round: `eq.${req.round}`,
        select: 'id,status,round,factory_company_id',
      },
      { status: 'chosen', factory_company_id: companyId }
    );
    if (!locked || !locked.length) {
      const fresh = await loadRequest(env, req.id);
      await closeStale(env, picked, fresh);
      throw conflict('그사이 의뢰가 바뀌었습니다. 다시 불러오세요', 'stale');
    }
    await later(
      ctx,
      notifyActors(env, {
        companyId,
        kind: 'production_offered',
        params: { item: req.item },
        refId: picked.id,
      })
    );
    // 본사 Slack — 영업 사원이 팩토리를 골랐다 (답을 기다리는 동안 본사도 안다, 2026-12-03 2차)
    await later(ctx, notifyHq(env, 'chosen', req, company, { factoryName: factory ? factory.name : '' }));
    await logProject(env, ctx, {
      companyId: req.company_id,
      projectId: req.project_id,
      actor: { id: user.id },
      type: 'request_chosen',
      subject: { type: 'request', id: req.id },
    });
    return {
      id: req.id,
      status: 'chosen',
      offer: {
        company_id: companyId,
        chosen_at: picked.chosen_at || null,
        expires_at: expiresAtOf(picked),
      },
    };
  });
}

/**
 * POST /production-requests/:id/start — 제작 시작 (계약금 완료).
 * 팩토리가 미리 받은 의뢰(held)만. 계약금 받은 날이 적힌 수주가 없으면 409 deposit_required.
 */
export async function startRequest(env, { user, params, ctx }) {
  return guard(async () => {
    const { req } = await myRequestOf(env, user, params.id, { act: true });
    // 두 번 눌러도 같은 답
    if (req.status === 'accepted') return { id: req.id, status: 'accepted' };
    if (req.status !== 'held')
      throw conflict(
        '팩토리가 미리 받은 의뢰(제작 대기)만 제작을 시작할 수 있습니다',
        'not_held',
        { status: req.status }
      );
    const deposit = await requestDeposit(env, req);
    if (!deposit.paid)
      throw depositRequiredError(
        deposit.orders
          ? '계약금 입금을 적어야 제작을 시작할 수 있습니다 — 수주 창 수금에서 계약금 받은 날을 적어 주세요'
          : '계약금을 받은 수주가 있어야 제작을 시작할 수 있습니다 — 확인서 승인 뒤 계약을 만들고 계약금 받은 날을 적어 주세요'
      );
    await startHeldRequest(env, { req, user, ctx });
    return { id: req.id, status: 'accepted' };
  });
}

/** POST /production-requests/:id/cancel */
export async function cancelMyRequest(env, { user, params, ctx }) {
  return guard(async () => {
    const { req } = await myRequestOf(env, user, params.id, { act: true });
    if (req.status === 'cancelled') return { id: req.id, status: 'cancelled' };
    if (!canCancel(req))
      throw conflict(
        '제작을 시작한 의뢰는 거둘 수 없습니다 — 팩토리에 연락해 주세요',
        'not_cancellable',
        { status: req.status }
      );
    const locked = await updateBy(
      env,
      'production_requests',
      {
        id: `eq.${req.id}`,
        status: `eq.${req.status}`,
        round: `eq.${req.round}`,
        select: 'id,status',
      },
      { status: 'cancelled', factory_company_id: null }
    );
    if (!locked || !locked.length)
      throw conflict('그사이 의뢰가 바뀌었습니다. 다시 불러오세요', 'stale');
    // 답을 기다리던 팩토리 줄은 거둠으로 닫고, 그 팩토리 대표 · 실장에게 앱 알림 (DB 0053 production_cancelled).
    // 미리 받은 팩토리(제작 대기)에게도 알리고, 그 미리 보기 설계 사본을 치운다 (미리 받은 줄의 답은 그대로 — 의뢰 줄이 거둠을 안다)
    if (req.status === 'chosen' || req.status === 'held') {
      const held = req.status === 'held';
      const mine = (await recsOf(env, [req.id])).filter(
        (r) => r.chosen && r.round === req.round && (held ? r.response === 'accepted' : !r.response)
      );
      if (!held)
        for (const r of mine)
          await closeStale(env, r, { ...req, status: 'cancelled', factory_company_id: null });
      else await discardPreview(env, req.factory_company_id, req.id);
      const offer = mine.find((r) => r.company_id === req.factory_company_id);
      if (offer)
        await later(
          ctx,
          notifyActors(env, {
            companyId: req.factory_company_id,
            kind: 'production_cancelled',
            params: { item: req.item, held },
            refId: offer.id,
            ...(held ? { dedupeSuffix: 'held' } : {}),
          })
        );
    }
    await logProject(env, ctx, {
      companyId: req.company_id,
      projectId: req.project_id,
      actor: { id: user.id },
      type: 'request_cancelled',
      subject: { type: 'request', id: req.id },
      from: req.status,
      to: 'cancelled',
    });
    return { id: req.id, status: 'cancelled' };
  });
}

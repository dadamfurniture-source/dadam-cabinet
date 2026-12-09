/**
 * 간편 플래너 웹판 저장소 — 설계 초안 · 설계 사진 · 앱 보낸 기록 · 내 모듈 · 추천 (DB 0046)
 *
 * 간편 플래너를 앱 주소(/segan/planner/)에서 돌리면, 플래너 서버(컨테이너)가 PC 폴더 대신 이 길을 부른다.
 * 부르는 사람의 토큰 그대로 — 누가 무엇을 보고 고치는지는 여기서 정한다 (표는 service_role 만).
 *
 *   GET    /planner/access                         플래너를 쓸 수 있나 → { company, role, can_manage }
 *   GET    /planner/drafts                         내 업체 설계 초안 목록 (최근 고친 순 LIST_MAX)
 *   POST   /planner/drafts                         저장 { project, check } → { id, rev, count } (check 면 rev 가 같을 때만, 아니면 409 conflict)
 *   GET    /planner/drafts/:id                     설계 하나 (model + rev). ?ifExists=1 이면 없을 때 project null
 *   POST   /planner/drafts/:id/discard             버리기 (표시만) → { discarded, count }
 *                                                   수주(취소 아님) · 제작 의뢰(거두지 않음)가 걸린 설계는 409 design_in_use (2026-12-09)
 *   GET    /planner/drafts/:id/app-state           마지막으로 앱에 보낸 기록
 *   PUT    /planner/drafts/:id/app-state           { state } 적기
 *   POST   /planner/drafts/:id/photos              사진 한 장 (본문 = JPEG · PNG · WEBP 바이트) → { file, bytes, sha256, w, h }
 *   GET    /planner/drafts/:id/photos/:file        사진 바이트
 *   DELETE /planner/drafts/:id/photos/:file        사진 지우기 (표시만)
 *   GET    /planner/my-modules                     내 모듈 목록 · POST { module } 저장 · DELETE /:id 지우기
 *   GET    /planner/recommend?item=                그 사람이 그 품목으로 저장한 설계에 든 모듈 — 설계 몇 개에 들었나
 *
 * 쓸 수 있는 사람: 다담 공장(hq) 구성원 · active 협력업체(plan expert · agent · manager) 구성원 · 관리자(다담 공장으로 본다).
 * 보기: 그 업체 구성원 누구나 (designs 구성원 읽기 규칙과 같다). 고치기 · 버리기 · 사진: 만든 사람 또는 대표 · 실장 · 관리자.
 * 0046 적용 전이면 409 db_pending (access 는 표를 안 쓴다).
 */

import {
  ConflictError,
  ForbiddenError,
  MONEY_ROLES,
  NotFoundError,
  TooLargeError,
  ValidationError,
  activeMemberships,
  hqCompanyId,
  insertOne,
  restDelete,
  selectMany,
  selectOne,
  updateBy,
} from './supabase.js';
import { isAdmin } from './reports/admin.js';
import { isMissingRelation } from './work-order-data.js';
import { uploadObject } from './storage.js';
import { logProject } from './project-log.js';

/** 플래너를 쓸 수 있는 협력업체 plan */
export const PLANNER_PLANS = Object.freeze(['expert', 'agent', 'manager']);
export const DRAFT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{3,80}$/;
export const MY_MODULE_ID_RE = /^my-[a-z0-9]{6,40}$/;
export const PHOTO_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9-]{3,80}\.(jpg|png|webp)$/;
export const ITEM_RE = /^[a-z_]{1,40}$/;
/** 점검용 시험 설계 id 머리 (본사 점검) — 목록 · 수 · 추천에서 감추고, 밖에서는 이 머리로 저장하지 못한다 (설계는 지우지 못한다 — 0046) */
export const PROBE_ID_PREFIX = 'probe-';
export const isProbeId = (id) => typeof id === 'string' && id.startsWith(PROBE_ID_PREFIX);
export const PHOTOS_BUCKET = 'planner-photos';
/** 설계 한 벌 (DB 0046 model 상한과 같다) · 저장 요청 본문 · 사진 한 장 · 앱 보낸 기록 · 내 모듈 */
export const MODEL_MAX_BYTES = 5 * 1024 * 1024;
export const SAVE_BODY_MAX_BYTES = MODEL_MAX_BYTES + 64 * 1024;
export const PHOTO_MAX_BYTES = 15 * 1024 * 1024;
export const APP_STATE_MAX_BYTES = 64 * 1024;
export const MY_MODULE_MAX_BYTES = 256 * 1024;
export const LIST_MAX = 200;
export const MY_MODULES_MAX = 500;
const NAME_MAX = 200;

const enc = new TextEncoder();
const bytesOf = (v) => enc.encode(JSON.stringify(v)).length;

function dbPending() {
  const err = new ConflictError('DB 0046 적용 전입니다');
  err.code = 'db_pending';
  return err;
}
function conflict(message, code, details = null) {
  const err = new ConflictError(message, details);
  err.code = code;
  return err;
}
async function guard(job) {
  try {
    return await job();
  } catch (e) {
    if (isMissingRelation(e)) throw dbPending();
    throw e;
  }
}

/** 다담 공장 · active 협력업체(Expert · Agent · MANAGER) */
export function canUsePlanner(company) {
  if (!company || company.status !== 'active') return false;
  return company.kind === 'hq' || (company.kind === 'partner' && PLANNER_PLANS.includes(company.plan));
}

/**
 * 플래너 BOM(BOM 창 · 단가)을 쓰는 협력업체 등급 (2026-11-20 사장님 「Manager 는 BOM 기능을 제외한 설계 저장 기능까지」).
 * Manager 는 설계 · 저장(· 제작 의뢰) · 앱으로 보내기(고객 확인서만 — 같은 날 「확인서 열어 두기」)까지 — 구독 비교 Expert 칸 「BOM 산출」.
 */
export const PLANNER_BOM_PLANS = Object.freeze(['expert', 'agent']);

/** 다담 공장 · active Expert · Agent */
export function canUsePlannerBom(company) {
  if (!canUsePlanner(company)) return false;
  return company.kind === 'hq' || PLANNER_BOM_PLANS.includes(company.plan);
}

/** BOM 을 못 쓰는 팩토리면 403 plan_required { min_plan: 'expert' } (documents.js assertCompanyPlan 과 같은 모양) */
export function assertPlannerBom(company) {
  if (canUsePlannerBom(company)) return;
  const err = new ForbiddenError('BOM 은 Expert 등급 팩토리부터 쓸 수 있습니다', 'plan_required');
  err.details = { min_plan: PLANNER_BOM_PLANS[0] };
  throw err;
}

/**
 * 부르는 사람의 플래너 업체 — { company, role, canManage }. 구성원인 업체가 없으면 관리자는 다담 공장.
 * 다담 본사 구성원도 다담 공장 (본사는 플래너 업체가 아니다 — 관리자와 같은 자리, 직책은 그대로.
 * 2026-11-09 대표님 계정을 공장 대표에서 본사 대표로 옮겼다 — 그동안 저장한 설계가 다담 공장 것이다).
 * 쓸 수 없는 업체면 403 not_planner_company, 구성원도 관리자도 아니면 403 not_member.
 */
export async function plannerCompanyOf(env, user) {
  const m = (await activeMemberships(env, user))[0];
  let companyId = m ? m.company_id : null;
  let role = m ? m.role : null;
  const select = 'id,kind,name,plan,status';
  let company = companyId ? await selectOne(env, 'companies', { id: `eq.${companyId}`, select }) : null;
  if (company && company.kind === 'platform') {
    companyId = await hqCompanyId(env);
    company = null;
  }
  if (!companyId) {
    if (!(await isAdmin(env, user))) throw new ForbiddenError('팩토리 구성원만 설계를 씁니다', 'not_member');
    companyId = await hqCompanyId(env);
    role = 'admin';
  }
  if (!company) company = await selectOne(env, 'companies', { id: `eq.${companyId}`, select });
  if (!canUsePlanner(company)) throw new ForbiddenError('설계를 쓸 수 있는 팩토리가 아닙니다', 'not_planner_company');
  return { company, role, canManage: role === 'admin' || MONEY_ROLES.includes(role) };
}

/** GET /planner/access */
export async function plannerAccess(env, { user }) {
  const { company, role, canManage } = await plannerCompanyOf(env, user);
  return {
    company: { id: company.id, name: company.name, kind: company.kind, plan: company.plan || null },
    role,
    can_manage: canManage,
    // BOM 창을 보이나 (Manager 는 없음 — canUsePlannerBom. 앱으로 보내기는 확인서만)
    bom: canUsePlannerBom(company),
  };
}

// ── 설계 요약 (목록 · 추천) ────────────────────────────────

/** 설계에 든 라이브러리 모듈 id — 줄마다 · 키큰장 단 묶음은 단마다, 한 번씩 (플래너 server/recommend.js libIdsOf 와 같다) */
export function libIdsOf(project) {
  const ids = new Set();
  (Array.isArray(project.walls) ? project.walls : []).forEach((w) =>
    Object.values((w && w.lines) || {}).forEach((list) =>
      (Array.isArray(list) ? list : []).forEach((m) => {
        if (m && typeof m.libId === 'string') ids.add(m.libId);
        if (m && Array.isArray(m.tiers)) m.tiers.forEach((t) => typeof t === 'string' && ids.add(t));
      })
    )
  );
  return [...ids].sort();
}

/** 줄 구성에 세는 줄 · 한 줄 모듈 수 · 설계 하나의 줄 수 (자주 쓴 구성 — recommendOf comps) */
const SEQ_KINDS = ['floor', 'upper'];
const SEQ_MAX_IDS = 40;
const SEQ_MAX_LINES = 24;
const LIB_ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{1,60}$/;

/** 줄 요약에 폭을 같이 둘 수 있는 크기 — 넘으면 폭은 빼고 id 만 (summary 는 DB 에서 16KB 까지라, 폭 때문에 저장이 막히면 안 된다) */
const SEQ_WS_MAX_BYTES = 6000;
/** GET /planner/recommend 의 lines — 설계마다 줄 그대로 (원론 카드의 참조 줄), 최근 것부터 이만큼 */
const REC_LINES_MAX = 200;
/** 제작 의뢰로 받은 설계 사본 (production-requests/factory.js factoryDraftIdOf — id = pr-<의뢰 id>). 보낸 업체의 구성이라 받은 사람의 「내 설계」로 세지 않는다 */
export const isRequestCopyId = (id) => typeof id === 'string' && id.startsWith('pr-');

/**
 * 설계의 줄마다 모듈 차례 — 라이브러리 모듈 id 와 놓인 폭 (이름 · 속 없음). 빈 줄은 뺀다.
 *   폭 ws 는 ids 와 같은 차례 (2026-11-17 — 자주 쓴 구성 카드를 원론대로: 칸 폭이 닮은 내 설계를 더 따라 그린다. 내 설계의 폭이라 본인에게만 돌려준다)
 *   「자주 쓴 구성」 카드의 재료 (플래너 server/recommend.js lineSeqsOf 와 같다 — 2026-11-14 사장님 「설계 제안 카드 · 내 설계 먼저」)
 * @returns {{k: string, ids: string[], ws: number[]}[]}
 */
export function lineSeqsOf(project) {
  const out = [];
  (Array.isArray(project.walls) ? project.walls : []).forEach((w) =>
    SEQ_KINDS.forEach((k) => {
      const list = w && w.lines && Array.isArray(w.lines[k]) ? w.lines[k] : [];
      const mods = list.filter((m) => m && typeof m.libId === 'string' && LIB_ID_RE.test(m.libId)).slice(0, SEQ_MAX_IDS);
      if (mods.length && out.length < SEQ_MAX_LINES) {
        out.push({ k, ids: mods.map((m) => m.libId), ws: mods.map((m) => (Number.isFinite(m.W) && m.W > 0 && m.W < 100000 ? Math.round(m.W) : 0)) });
      }
    })
  );
  return out;
}

/** 요약에 둘 줄 — 폭까지 넣으면 너무 커질 때는 id 만 */
function summaryLinesOf(project) {
  const lines = lineSeqsOf(project);
  if (new TextEncoder().encode(JSON.stringify(lines)).length <= SEQ_WS_MAX_BYTES) return lines;
  return lines.map((l) => ({ k: l.k, ids: l.ids }));
}

/** 프로젝트 번호 (projects.id) */
const PROJECT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 설계가 이어진 프로젝트 (model.projectId) — 플래너가 프로젝트에서 열렸을 때 싣는다 (2026-11-21 대표님 「프로젝트 한 길」).
 * 내 업체의 프로젝트가 아니면 조용히 뺀다 — 저장을 막지 않는다 (다른 업체에서 베껴 온 설계 · 지운 프로젝트 · 틀린 값).
 * 확인을 못 했으면(DB 오류) 그대로 둔다 — 남의 번호가 남아도 그 업체의 프로젝트 목록에는 짝이 없다.
 */
async function keepOwnProject(env, companyId, model) {
  if (model.projectId === undefined) return;
  if (typeof model.projectId !== 'string' || !PROJECT_ID_RE.test(model.projectId)) {
    delete model.projectId;
    return;
  }
  try {
    const mine = await selectOne(env, 'projects', {
      id: `eq.${model.projectId}`,
      company_id: `eq.${companyId}`,
      select: 'id',
    });
    if (!mine) delete model.projectId;
  } catch (e) {
    console.warn('[planner] 프로젝트 확인 실패:', e && e.statusCode ? e.statusCode : 'error');
  }
}

/** 목록 칸 — 플래너 design-archive list() 와 같은 셈 (판정 집계는 PC 설계 모음 몫이라 뺀다) */
export function summaryOf(project) {
  const walls = Array.isArray(project.walls) ? project.walls : [];
  const modules = walls.reduce(
    (s, w) => s + ((w && w.lines && Array.isArray(w.lines.floor) ? w.lines.floor : []).length) + ((w && w.lines && Array.isArray(w.lines.upper) ? w.lines.upper : []).length),
    0
  );
  return {
    walls: walls.length,
    modules,
    origin: project.origin && typeof project.origin === 'object' ? project.origin : null,
    orderNo: typeof project.orderNo === 'string' ? project.orderNo.slice(0, 40) : '',
    completed: project.completedConfirmed === true,
    // 이어진 프로젝트 — 업체 프로젝트 목록이 이것으로 「설계」 단계를 안다 (company-pipeline.js). saveDraftIn 이 내 업체 것인지 확인한 값
    projectId: typeof project.projectId === 'string' && PROJECT_ID_RE.test(project.projectId) ? project.projectId : null,
    createdAt: typeof project.createdAt === 'string' ? project.createdAt.slice(0, 40) : null,
    updatedAt: typeof project.updatedAt === 'string' ? project.updatedAt.slice(0, 40) : null,
    libIds: libIdsOf(project).slice(0, 300),
    lines: summaryLinesOf(project),
  };
}

/** 키 차례를 맞춘 JSON — DB(jsonb)가 키 차례를 바꾸므로 「내용이 같나」는 이것으로 견준다 */
export function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`)
      .join(',')}}`;
  return JSON.stringify(v);
}

/** 저장할 설계 — rev · archivedAt 은 표 칸이 맡는다 */
export function modelOf(project) {
  if (!project || typeof project !== 'object' || Array.isArray(project)) throw new ValidationError('project 가 필요합니다');
  if (!DRAFT_ID_RE.test(String(project.id || ''))) throw new ValidationError('설계 id 형식이 아닙니다', { field: 'id' });
  const { rev: _rev, archivedAt: _at, ...model } = project;
  if (bytesOf(model) > MODEL_MAX_BYTES) throw new TooLargeError(`설계가 너무 큽니다 (${MODEL_MAX_BYTES / 1024 / 1024}MB 까지)`);
  return model;
}
const revOf = (p) => (p && Number.isInteger(p.rev) && p.rev > 0 ? p.rev : 0);
const itemOf = (p) => (typeof p.item === 'string' && ITEM_RE.test(p.item) ? p.item : 'sink');
const nameOf = (p) => (typeof p.name === 'string' ? p.name.trim().slice(0, NAME_MAX) : '');

// ── 설계 초안 ──────────────────────────────────────────────

async function draftOf(env, companyId, id) {
  if (!DRAFT_ID_RE.test(String(id || ''))) throw new ValidationError('설계 id 형식이 아닙니다', { field: 'id' });
  return selectOne(env, 'planner_drafts', { company_id: `eq.${companyId}`, id: `eq.${id}`, select: '*' });
}

export function assertEditor(draft, user, canManage) {
  if (canManage || (draft.created_by && draft.created_by === user.id)) return;
  throw new ForbiddenError('설계를 만든 사람이나 대표 · 실장만 고칩니다', 'not_draft_editor');
}

async function liveCount(env, companyId) {
  const rows = await selectMany(env, 'planner_drafts', {
    company_id: `eq.${companyId}`,
    discarded_at: 'is.null',
    select: 'id',
    limit: '1000',
  });
  return (rows || []).filter((r) => !isProbeId(r.id)).length;
}

/** GET /planner/drafts */
export async function listDrafts(env, { user }) {
  const { company } = await plannerCompanyOf(env, user);
  return guard(async () => {
    const rows =
      (await selectMany(env, 'planner_drafts', {
        company_id: `eq.${company.id}`,
        discarded_at: 'is.null',
        select: 'id,name,item,rev,summary,created_by,created_at,updated_at',
        order: 'updated_at.desc',
        limit: String(LIST_MAX),
      })) || [];
    const items = rows
      .filter((r) => !isProbeId(r.id))
      .map((r) => {
      const s = r.summary || {};
      return {
        id: r.id,
        name: r.name || '',
        origin: s.origin || null,
        item: r.item,
        createdAt: s.createdAt || r.created_at,
        updatedAt: s.updatedAt || r.updated_at,
        walls: Number(s.walls) || 0,
        modules: Number(s.modules) || 0,
        orderNo: s.orderNo || '',
        completed: s.completed === true,
        projectId: typeof s.projectId === 'string' ? s.projectId : null,
        rev: r.rev,
        mine: r.created_by === user.id,
      };
    });
    return { items, count: items.length };
  });
}

/** GET /planner/drafts/:id */
export async function getDraft(env, { user, params, query }) {
  const { company } = await plannerCompanyOf(env, user);
  return guard(async () => {
    const d = await draftOf(env, company.id, params.id);
    if (!d || d.discarded_at) {
      if (query && query.ifExists === '1') return { project: null };
      throw new NotFoundError('그 설계가 없습니다');
    }
    return { project: { ...d.model, rev: d.rev } };
  });
}

/**
 * POST /planner/drafts { project, check }
 * @param {{internal?: boolean}} [opts] internal — 본사 점검이 쓰는 시험 설계(probe-)도 받는다
 */
export async function saveDraft(env, { user, body }, opts = {}) {
  const { company, canManage } = await plannerCompanyOf(env, user);
  return saveDraftIn(env, { company, canManage, userId: user.id, body }, opts);
}

/**
 * 저장의 속 — 업체를 직접 받는다 (본사 점검은 사람 없이 다담 공장에 쓴다 — userId null).
 * @param {{company: {id: string}, canManage: boolean, userId: string|null, body: object}} o
 */
export async function saveDraftIn(env, { company, canManage, userId, body }, opts = {}) {
  const user = { id: userId || null };
  const project = body && body.project;
  const model = modelOf(project);
  if (isProbeId(model.id) && opts.internal !== true) throw new ValidationError('쓸 수 없는 설계 id 입니다', { field: 'id' });
  const check = body && body.check === true;
  return guard(async () => {
    await keepOwnProject(env, company.id, model);
    const stored = await draftOf(env, company.id, model.id);
    const fields = { name: nameOf(model), item: itemOf(model), summary: summaryOf(model) };
    if (!stored) {
      const rev = revOf(project) + 1;
      try {
        await insertOne(env, 'planner_drafts', {
          company_id: company.id,
          id: model.id,
          model,
          rev,
          ...fields,
          created_by: user.id,
          updated_by: user.id,
        });
      } catch (e) {
        if (e instanceof ConflictError) throw conflict('다른 곳에서 막 저장된 설계입니다 — 다시 열어 주세요', 'conflict', { rev: null });
        throw e;
      }
      // 프로젝트 일지 — 프로젝트에서 시작한 설계의 첫 저장 (사람이 한 저장만. 본사 점검의 저장은 적지 않는다)
      if (userId && opts.internal !== true && fields.summary.projectId) {
        await logProject(env, opts.ctx, {
          companyId: company.id,
          projectId: fields.summary.projectId,
          actor: { id: userId },
          type: 'design_started',
          subject: { type: 'draft', id: model.id },
        });
      }
      return { id: model.id, rev, count: await liveCount(env, company.id) };
    }
    if (stored.discarded_at) throw conflict('버린 설계입니다 — 새 설계로 저장해 주세요', 'discarded');
    assertEditor(stored, user, canManage);
    if (check && revOf(project) !== stored.rev) {
      throw conflict(
        '다른 곳에서 바뀐 설계입니다 — 설계 모음에서 다시 열어 주세요 (이 창에서 바꾼 것은 이 브라우저에만 있습니다)',
        'conflict',
        { rev: stored.rev }
      );
    }
    if (stableJson(stored.model) === stableJson(model)) return { id: model.id, rev: stored.rev, count: await liveCount(env, company.id) };
    const rev = stored.rev + 1;
    const rows = await updateBy(
      env,
      'planner_drafts',
      { company_id: `eq.${company.id}`, id: `eq.${model.id}`, rev: `eq.${stored.rev}`, discarded_at: 'is.null' },
      { model, rev, ...fields, updated_by: user.id }
    );
    if (!rows || !rows.length) throw conflict('다른 곳에서 바뀐 설계입니다 — 다시 열어 주세요', 'conflict', { rev: null });
    return { id: model.id, rev, count: await liveCount(env, company.id) };
  });
}

/**
 * 수주 · 제작 의뢰가 걸린 설계는 지우지 않는다 (2026-12-09 대표님 — 플래너 품목 단추 × 「휴지통으로」,
 * 질문 창 답 「수주가 있는 설계는 지우지 않고 막습니다」). 이 설계를 앱으로 보낸 앱 설계(designs — source_ref)에
 * 취소 아닌 수주가 있거나, 이 설계로 낸 제작 의뢰가 거두지 않은 채 있으면 409 design_in_use.
 * 프로젝트째 지우기(사유서 — company-trash.js)는 그대로다. 표가 없는 옛 DB 면 묻지 않는다.
 */
async function assertNotInUse(env, companyId, draftId) {
  const soft = async (job) => {
    try {
      return (await job()) || [];
    } catch (e) {
      if (isMissingRelation(e)) return [];
      throw e;
    }
  };
  const [designs, requests] = await Promise.all([
    soft(() => selectMany(env, 'designs', { company_id: `eq.${companyId}`, source: 'eq.planner-lite', source_ref: `eq.${draftId}`, select: 'id', limit: '20' })),
    soft(() => selectMany(env, 'production_requests', { company_id: `eq.${companyId}`, draft_id: `eq.${draftId}`, status: 'neq.cancelled', select: 'id', limit: '1' })),
  ]);
  if (requests.length) throw conflict('제작 의뢰가 걸린 설계는 지울 수 없습니다 — 앱 「제작 의뢰」에서 먼저 거두어 주세요', 'design_in_use', { why: 'request' });
  const ids = designs.map((x) => x.id).filter(Boolean);
  if (!ids.length) return;
  const orders = await soft(() => selectMany(env, 'orders', { design_id: `in.(${ids.join(',')})`, status: 'neq.cancelled', select: 'id', limit: '1' }));
  if (orders.length) throw conflict('수주가 있는 설계는 지울 수 없습니다 — 계약을 먼저 취소하거나 프로젝트째 휴지통으로 옮겨 주세요', 'design_in_use', { why: 'order' });
}

/** POST /planner/drafts/:id/discard */
export async function discardDraft(env, { user, params }) {
  const { company, canManage } = await plannerCompanyOf(env, user);
  return guard(async () => {
    const d = await draftOf(env, company.id, params.id);
    if (!d || d.discarded_at) return { discarded: false, count: await liveCount(env, company.id) };
    assertEditor(d, user, canManage);
    await assertNotInUse(env, company.id, d.id);
    // 버리기 = 휴지통 (DB 0096): 30일 동안 앱 「휴지통」에서 되살릴 수 있고, 그 뒤 지운다 (src/company-trash.js).
    // 넣은 사람 칸(trashed_by)은 0096 뒤에만 — 전이면 예전처럼 버린 표시만
    const where = { company_id: `eq.${company.id}`, id: `eq.${d.id}`, discarded_at: 'is.null' };
    const at = new Date().toISOString();
    try {
      await updateBy(env, 'planner_drafts', where, { discarded_at: at, updated_by: user.id, trashed_by: user.id });
    } catch (e) {
      if (!isMissingRelation(e)) throw e;
      await updateBy(env, 'planner_drafts', where, { discarded_at: at, updated_by: user.id });
    }
    return { discarded: true, count: await liveCount(env, company.id) };
  });
}

/** 살아 있는 설계 — 없거나 버렸으면 404 */
export async function liveDraftOf(env, companyId, id) {
  const d = await draftOf(env, companyId, id);
  if (!d || d.discarded_at) throw new NotFoundError('그 설계가 없습니다');
  return d;
}

/** GET /planner/drafts/:id/app-state */
export async function getAppState(env, { user, params }) {
  const { company } = await plannerCompanyOf(env, user);
  return guard(async () => ({ state: (await liveDraftOf(env, company.id, params.id)).app_state || null }));
}

/** PUT /planner/drafts/:id/app-state { state } */
export async function putAppState(env, { user, params, body }) {
  const { company, canManage } = await plannerCompanyOf(env, user);
  const state = body && body.state;
  if (state !== null && (!state || typeof state !== 'object' || Array.isArray(state))) throw new ValidationError('state 는 객체여야 합니다');
  if (state && bytesOf(state) > APP_STATE_MAX_BYTES) throw new TooLargeError('앱 보낸 기록이 너무 큽니다');
  return guard(async () => {
    const d = await liveDraftOf(env, company.id, params.id);
    assertEditor(d, user, canManage);
    await updateBy(env, 'planner_drafts', { company_id: `eq.${company.id}`, id: `eq.${d.id}`, discarded_at: 'is.null' }, { app_state: state, updated_by: user.id });
    return { state };
  });
}

// ── 설계 사진 ──────────────────────────────────────────────

/** 바이트로 형식 · 크기 — JPEG SOF · PNG IHDR · WEBP VP8 / VP8L / VP8X (플래너 design-archive sniff · imageSize 와 같다) */
export function sniffPhoto(u8) {
  if (!(u8 instanceof Uint8Array) || u8.length < 12) return null;
  const ascii = (a, b) => String.fromCharCode(...u8.slice(a, b));
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  try {
    if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) {
      let i = 2;
      while (i + 9 < u8.length) {
        if (u8[i] !== 0xff) {
          i += 1;
          continue;
        }
        const m = u8[i + 1];
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { ext: 'jpg', mime: 'image/jpeg', w: dv.getUint16(i + 7), h: dv.getUint16(i + 5) };
        i += 2 + dv.getUint16(i + 2);
      }
      return { ext: 'jpg', mime: 'image/jpeg', w: null, h: null };
    }
    if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, k) => u8[k] === b)) {
      return { ext: 'png', mime: 'image/png', w: u8.length >= 24 ? dv.getUint32(16) : null, h: u8.length >= 24 ? dv.getUint32(20) : null };
    }
    if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
      const chunk = ascii(12, 16);
      let w = null;
      let h = null;
      if (chunk === 'VP8 ' && u8.length >= 30) {
        w = dv.getUint16(26, true) & 0x3fff;
        h = dv.getUint16(28, true) & 0x3fff;
      } else if (chunk === 'VP8L' && u8.length >= 25) {
        const b = dv.getUint32(21, true);
        w = (b & 0x3fff) + 1;
        h = ((b >> 14) & 0x3fff) + 1;
      } else if (chunk === 'VP8X' && u8.length >= 30) {
        w = 1 + (u8[24] | (u8[25] << 8) | (u8[26] << 16));
        h = 1 + (u8[27] | (u8[28] << 8) | (u8[29] << 16));
      }
      return { ext: 'webp', mime: 'image/webp', w, h };
    }
  } catch {
    /* 읽지 못하면 형식만 */
  }
  return null;
}

async function readCapped(request, max) {
  const declared = Number(request.headers.get('Content-Length'));
  const tooBig = () => new TooLargeError(`사진은 ${Math.round(max / 1024 / 1024)}MB 까지 올립니다`);
  if (Number.isFinite(declared) && declared > max) throw tooBig();
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      try {
        await reader.cancel();
      } catch {
        /* 이미 닫혔다 */
      }
      throw tooBig();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const photoPathOf = (companyId, draftId, file) => `${companyId}/${draftId}/${file}`;

/** POST /planner/drafts/:id/photos (본문 = 이미지 바이트) */
export async function addPhoto(env, { user, params, request }) {
  const { company, canManage } = await plannerCompanyOf(env, user);
  return guard(async () => {
    const d = await liveDraftOf(env, company.id, params.id);
    assertEditor(d, user, canManage);
    const bytes = await readCapped(request, PHOTO_MAX_BYTES);
    if (!bytes.byteLength) throw new ValidationError('사진이 비어 있습니다', { code: 'empty' });
    const img = sniffPhoto(bytes);
    if (!img) throw new ValidationError('JPEG · PNG · WEBP 사진만 받습니다', { code: 'bad_type' });
    const rand = hex(crypto.getRandomValues(new Uint8Array(4)));
    const file = `photo-${Date.now().toString(36)}-${rand}.${img.ext}`;
    const sha256 = hex(await crypto.subtle.digest('SHA-256', bytes));
    try {
      await uploadObject(env, PHOTOS_BUCKET, photoPathOf(company.id, d.id, file), bytes, img.mime);
    } catch (e) {
      if (/bucket|not found|404/i.test(String((e && e.message) || ''))) throw dbPending();
      throw e;
    }
    await insertOne(env, 'planner_draft_photos', {
      company_id: company.id,
      draft_id: d.id,
      file,
      mime: img.mime,
      bytes: bytes.byteLength,
      width: img.w || null,
      height: img.h || null,
      sha256,
      created_by: user.id,
    });
    return { file, bytes: bytes.byteLength, sha256, w: img.w || null, h: img.h || null };
  });
}

async function photoRowOf(env, companyId, draftId, file) {
  if (!PHOTO_FILE_RE.test(String(file || ''))) throw new ValidationError('사진 이름 형식이 아닙니다');
  const row = await selectOne(env, 'planner_draft_photos', {
    company_id: `eq.${companyId}`,
    draft_id: `eq.${draftId}`,
    file: `eq.${file}`,
    deleted_at: 'is.null',
    select: 'file,mime',
  });
  if (!row) throw new NotFoundError('그 사진이 없습니다');
  return row;
}

/** GET /planner/drafts/:id/photos/:file → { bytes, mime } (라우트가 이미지로 돌려준다) */
export async function readPhoto(env, { user, params }) {
  const { company } = await plannerCompanyOf(env, user);
  return guard(async () => {
    const d = await liveDraftOf(env, company.id, params.id);
    const row = await photoRowOf(env, company.id, d.id, params.file);
    const res = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${PHOTOS_BUCKET}/${photoPathOf(company.id, d.id, row.file)}`, {
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
    });
    if (!res.ok) throw new NotFoundError('그 사진이 없습니다');
    return { bytes: new Uint8Array(await res.arrayBuffer()), mime: row.mime };
  });
}

/** DELETE /planner/drafts/:id/photos/:file — 표시만 (버킷 파일은 남는다) */
export async function deletePhoto(env, { user, params }) {
  const { company, canManage } = await plannerCompanyOf(env, user);
  return guard(async () => {
    const d = await liveDraftOf(env, company.id, params.id);
    assertEditor(d, user, canManage);
    const row = await photoRowOf(env, company.id, d.id, params.file);
    await updateBy(
      env,
      'planner_draft_photos',
      { company_id: `eq.${company.id}`, draft_id: `eq.${d.id}`, file: `eq.${row.file}`, deleted_at: 'is.null' },
      { deleted_at: new Date().toISOString() }
    );
    return { file: row.file };
  });
}

// ── 내 모듈 ────────────────────────────────────────────────

async function myModules(env, user) {
  return (
    (await selectMany(env, 'planner_my_modules', {
      user_id: `eq.${user.id}`,
      select: 'id,payload,created_at',
      order: 'created_at.desc',
      limit: String(MY_MODULES_MAX),
    })) || []
  ).map((r) => ({ ...r.payload, id: r.id, createdAt: r.payload && r.payload.createdAt ? r.payload.createdAt : r.created_at }));
}

/** GET /planner/my-modules */
export async function listMyModules(env, { user }) {
  await plannerCompanyOf(env, user);
  return guard(async () => {
    const modules = await myModules(env, user);
    return { modules, count: modules.length };
  });
}

/** POST /planner/my-modules { module } — id 는 플래너 서버가 단다 (정리 · 라이브러리 확인도 그쪽) */
export async function saveMyModule(env, { user, body }) {
  const { company } = await plannerCompanyOf(env, user);
  const mod = body && body.module;
  if (!mod || typeof mod !== 'object' || Array.isArray(mod)) throw new ValidationError('module 이 필요합니다');
  if (!MY_MODULE_ID_RE.test(String(mod.id || ''))) throw new ValidationError('내 모듈 id 형식이 아닙니다', { field: 'id' });
  if (bytesOf(mod) > MY_MODULE_MAX_BYTES) throw new TooLargeError('내 모듈이 너무 큽니다');
  return guard(async () => {
    await insertOne(env, 'planner_my_modules', { user_id: user.id, id: mod.id, company_id: company.id, payload: mod });
    return { module: mod, count: (await myModules(env, user)).length };
  });
}

/** DELETE /planner/my-modules/:id */
export async function deleteMyModule(env, { user, params }) {
  await plannerCompanyOf(env, user);
  if (!MY_MODULE_ID_RE.test(String(params.id || ''))) throw new ValidationError('내 모듈 id 형식이 아닙니다', { field: 'id' });
  return guard(async () => {
    await restDelete(env, 'planner_my_modules', { user_id: `eq.${user.id}`, id: `eq.${params.id}` });
    return { id: params.id, count: (await myModules(env, user)).length };
  });
}

// ── 추천 ───────────────────────────────────────────────────

/** GET /planner/recommend?item= — 그 사람이 마지막으로 저장한 그 품목 설계들에 든 모듈 (플래너 recommend.js usageOf 와 같은 셈) */
export async function recommendOf(env, { user, query }) {
  const { company } = await plannerCompanyOf(env, user);
  const item = query && typeof query.item === 'string' && ITEM_RE.test(query.item) ? query.item : null;
  if (!item) throw new ValidationError('item 이 필요합니다', { field: 'item' });
  return guard(async () => {
    const rows = (
      (await selectMany(env, 'planner_drafts', {
        company_id: `eq.${company.id}`,
        updated_by: `eq.${user.id}`,
        item: `eq.${item}`,
        discarded_at: 'is.null',
        select: 'id,summary',
        order: 'updated_at.desc',
        limit: '1000',
      })) || []
    ).filter((r) => !isProbeId(r.id) && !isRequestCopyId(r.id));
    const count = new Map();
    for (const r of rows) for (const id of (r.summary && Array.isArray(r.summary.libIds) ? r.summary.libIds : [])) count.set(id, (count.get(id) || 0) + 1);
    const used = [...count.entries()].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : 1));
    // 자주 쓴 구성 — 줄(바닥 · 상부)마다 모듈 차례가 같은 설계 수. 한 설계에 같은 차례가 여러 벽에 있어도 한 번 (예전에 저장한 설계에는 lines 가 없다 — 다시 저장하면 생긴다)
    const seqs = new Map();
    // 설계마다 줄 그대로 — 원론 카드의 참조 줄 (모듈 id · 놓인 폭). 최근 설계부터 REC_LINES_MAX 줄
    const lines = [];
    for (const r of rows) {
      const seen = new Set();
      for (const ln of r.summary && Array.isArray(r.summary.lines) ? r.summary.lines : []) {
        if (!ln || !SEQ_KINDS.includes(ln.k) || !Array.isArray(ln.ids) || !ln.ids.length) continue;
        const ids = ln.ids.filter((x) => typeof x === 'string' && LIB_ID_RE.test(x)).slice(0, SEQ_MAX_IDS);
        const key = `${ln.k}|${ids.join('|')}`;
        if (ids.length && ids.length === ln.ids.length && lines.length < REC_LINES_MAX) {
          const ws = Array.isArray(ln.ws) && ln.ws.length === ids.length && ln.ws.every((w) => Number.isFinite(w) && w >= 0) ? ln.ws.map((w) => Math.round(w)) : null;
          lines.push(ws ? { k: ln.k, ids, ws } : { k: ln.k, ids });
        }
        if (!ids.length || seen.has(key)) continue;
        seen.add(key);
        const cur = seqs.get(key) || { k: ln.k, ids, n: 0 };
        cur.n += 1;
        seqs.set(key, cur);
      }
    }
    const comps = [...seqs.values()].sort((a, b) => b.n - a.n || b.ids.length - a.ids.length || (a.ids.join('|') < b.ids.join('|') ? -1 : 1)).slice(0, 80);
    return { account: true, designs: rows.length, used, comps, lines };
  });
}

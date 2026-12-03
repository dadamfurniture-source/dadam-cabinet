/**
 * 휴지통 — 프로젝트 · 설계 지우기 → 30일 보관 → 지움 (2026-12-03 대표님, DB 0096).
 *
 *   GET  /company/trash                         내 업체 휴지통 (active 구성원) — 지운 프로젝트 · 설계, 지울 날 · 남은 날
 *        → { ready, role, items [{ kind: 'project' | 'design', id, title, item?, trashed_at, purge_after, days_left,
 *                                  by { name } | null, reason, with_project?, designs?, keeps_records, can_restore }] }
 *   POST /company/projects/:id/trash { reason? }  프로젝트를 휴지통에 (대표 · 실장, 그리고 그 프로젝트의 담당자)
 *        → { project_id, trashed_at, purge_after, designs }
 *        수주 · 제작 의뢰 · A/S 처리가 한 번이라도 생긴 프로젝트는 사유서(reason, 500자까지)가 있어야 한다 — 422 reason_required.
 *        그 안의 설계(이 프로젝트에 이은 간편 플래너 설계)도 같이 휴지통에 간다 (planner_drafts.trashed_project_id).
 *   POST /company/trash/projects/:id/restore     되살리기 (대표 · 실장) — 같이 간 설계도 같이 돌아온다
 *   POST /company/trash/designs/:id/restore      설계 되살리기 (만든 사람 · 대표 · 실장) — 프로젝트와 같이 간 설계는
 *                                                프로젝트를 되살린다 (409 with_project)
 *   설계를 지우는 길은 플래너 「버리기」(POST /planner/drafts/:id/discard) 그대로 — 버리기가 곧 휴지통이다.
 *
 *   runTrashPurge (하루 한 번 cron)  지울 날이 지난 것:
 *     프로젝트 — 수주 · 제작 의뢰 · A/S 처리가 없으면 사진 파일까지 줄째 지운다. 있으면 숨긴 채 purged_at 만 찍는다
 *                (수주 · 수금 기록은 남는다 — 대표님 「사유서 작성하고 30일 뒤에는 프로젝트를 숨긴 채 수주 · 수금 기록은 남김」).
 *     설계     — 이름 · 설계 · 요약 · 앱 상태를 비우고 사진 파일을 지운다. 줄은 학습 자료가 잡고 있어 남는다
 *                (대표님 「학습 자료는 남김」). 앱으로 보낸 설계(designs)는 수주 · 제작 의뢰가 없으면 그림 파일까지 지운다.
 *                수주 · 제작 의뢰가 걸린 설계는 내용도 그대로 두고 purged_at 만 (기록이 가리키는 설계).
 *
 * 휴지통에 있는 프로젝트는 프로젝트 목록 · 할 일 · 달력 · 고객 화면에서 빠진다 (각 목록이 trashed_at=is.null 로 거른다).
 * DB 0096 전이면 GET 은 ready false · 빈 목록, 쓰기는 409 db_pending.
 */

import {
  ConflictError,
  ForbiddenError,
  MONEY_ROLES,
  NotFoundError,
  ValidationError,
  restDelete,
  selectMany,
  selectOne,
  updateBy,
} from './supabase.js';
import { projectCompanyOf } from './company-projects.js';
import { plannerCompanyOf, PHOTOS_BUCKET } from './planner-drafts.js';
import { isMissingRelation } from './work-order-data.js';
import { removeObjects, RENDERS_BUCKET } from './storage.js';

/** 보관 날수 — DB 0096 지킴이가 정하는 값과 같다 (지울 날 = 넣은 때 + 30일) */
export const TRASH_DAYS = 30;
/** 사유서 글자 수 (DB 0096 projects_trash_check) */
export const TRASH_REASON_MAX = 500;
/** 한 번에 읽는 휴지통 줄 · cron 한 번에 지우는 줄 */
const LIST_LIMIT = '200';
export const PURGE_BATCH = 20;
/** 프로젝트 사진 버킷 (company-project-files.js FILES_BUCKET 과 같다) */
const FILES_BUCKET = 'project-files';
/** 간편 플래너가 보낸 앱 설계 (planner-handoff.js PLANNER_SOURCE) */
const PLANNER_SOURCE = 'planner-lite';
const DAY_MS = 24 * 3600 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRAFT_RE = /^[A-Za-z0-9][A-Za-z0-9-]{3,80}$/;

function conflict(message, code, extra) {
  const err = new ConflictError(message);
  err.code = code;
  if (extra) err.details = extra;
  return err;
}
const dbPending = () =>
  conflict('DB 0096 적용 전입니다 — 휴지통은 적용 뒤에 쓸 수 있습니다', 'db_pending');

/** 지울 날까지 남은 날 (올림, 0 아래로 가지 않는다) */
export function daysLeft(purgeAfter, nowMs = Date.now()) {
  const at = Date.parse(purgeAfter || '');
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.ceil((at - nowMs) / DAY_MS));
}

/** 사유서 — 앞뒤 빈칸을 뺀 글 | null. 너무 길면 400 */
export function parseReason(body) {
  const raw = body && typeof body === 'object' ? body.reason : undefined;
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string')
    throw new ValidationError('사유가 올바르지 않습니다', { field: 'reason' });
  const text = raw.trim();
  if ([...text].length > TRASH_REASON_MAX)
    throw new ValidationError(`사유는 ${TRASH_REASON_MAX}자까지입니다`, { field: 'reason' });
  return text || null;
}

/**
 * 이 프로젝트에 지워지지 않는 기록이 있나 — 수주(취소 포함) · 제작 의뢰(낸 쪽 · 받은 쪽) · A/S 처리.
 * 있으면 사유서가 있어야 휴지통에 넣고, 30일 뒤에도 줄째 지우지 않는다 (표들이 RESTRICT 로 잡는다).
 */
export async function recordsOf(env, companyId, projectId) {
  const one = { select: 'id', limit: '1' };
  const [orders, requests, received, handled] = await Promise.all([
    selectMany(env, 'orders', {
      project_id: `eq.${projectId}`,
      company_id: `eq.${companyId}`,
      ...one,
    }),
    selectMany(env, 'production_requests', { project_id: `eq.${projectId}`, ...one }).catch(
      () => []
    ),
    selectMany(env, 'production_requests', { factory_project_id: `eq.${projectId}`, ...one }).catch(
      () => []
    ),
    selectMany(env, 'as_requests', { handler_project_id: `eq.${projectId}`, ...one }).catch(
      () => []
    ),
  ]);
  return {
    orders: (orders || []).length > 0,
    requests: (requests || []).length + (received || []).length > 0,
    as: (handled || []).length > 0,
  };
}
const hasRecords = (r) => r.orders || r.requests || r.as;

/** 이 프로젝트에 이은 간편 플래너 설계 id — 앱 설계(designs.source_ref) 쪽에서 찾는다 */
async function draftIdsOfProject(env, companyId, projectId) {
  const designs =
    (await selectMany(env, 'designs', {
      company_id: `eq.${companyId}`,
      project_id: `eq.${projectId}`,
      source: `eq.${PLANNER_SOURCE}`,
      select: 'source_ref',
      limit: LIST_LIMIT,
    })) || [];
  return [
    ...new Set(
      designs.map((d) => d.source_ref).filter((id) => typeof id === 'string' && DRAFT_RE.test(id))
    ),
  ];
}

async function loadProject(env, companyId, id) {
  if (typeof id !== 'string' || !UUID_RE.test(id))
    throw new NotFoundError('프로젝트를 찾을 수 없습니다');
  let p;
  try {
    p = await selectOne(env, 'projects', {
      id: `eq.${id}`,
      company_id: `eq.${companyId}`,
      select: 'id,title,status,assignee_id,trashed_at,purge_after,purged_at',
    });
  } catch (e) {
    if (isMissingRelation(e)) throw dbPending();
    throw e;
  }
  if (!p || p.purged_at) throw new NotFoundError('이 팩토리의 프로젝트를 찾을 수 없습니다');
  return p;
}

/** POST /company/projects/:id/trash { reason? } */
export async function trashProject(env, { user, params, body, nowMs = Date.now() }) {
  const reason = parseReason(body);
  const { company, role } = await projectCompanyOf(env, user);
  const p = await loadProject(env, company.id, params && params.id);
  const manage = MONEY_ROLES.includes(role);
  if (!manage && !(p.assignee_id && p.assignee_id === user.id))
    throw new ForbiddenError(
      '대표 · 실장이나 이 프로젝트의 담당자만 지울 수 있습니다',
      'not_allowed'
    );
  if (p.trashed_at)
    return { project_id: p.id, trashed_at: p.trashed_at, purge_after: p.purge_after, designs: 0 };
  const records = await recordsOf(env, company.id, p.id);
  if (hasRecords(records) && !reason) {
    const err = new ValidationError(
      '수주 · 제작 의뢰가 있는 프로젝트입니다 — 지우는 까닭(사유)을 적어 주세요. 30일 뒤에도 수주 · 수금 기록은 남습니다',
      { field: 'reason' }
    );
    err.code = 'reason_required';
    throw err;
  }
  const at = new Date(nowMs).toISOString();
  const rows = await updateBy(
    env,
    'projects',
    {
      id: `eq.${p.id}`,
      company_id: `eq.${company.id}`,
      trashed_at: 'is.null',
      select: 'id,trashed_at,purge_after',
    },
    { trashed_at: at, trashed_by: user.id, trash_reason: reason }
  );
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row)
    throw conflict('그 사이 프로젝트가 바뀌었습니다 — 새로 불러온 뒤 다시 해 주세요', 'stale');
  // 그 안의 설계도 같이 — 이미 버린 설계는 그대로 (따로 버린 것)
  const ids = await draftIdsOfProject(env, company.id, p.id);
  let moved = 0;
  if (ids.length) {
    const drafts =
      (await updateBy(
        env,
        'planner_drafts',
        {
          company_id: `eq.${company.id}`,
          id: `in.(${ids.join(',')})`,
          discarded_at: 'is.null',
          select: 'id',
        },
        { discarded_at: at, trashed_by: user.id, trashed_project_id: p.id, updated_by: user.id }
      )) || [];
    moved = drafts.length;
  }
  return {
    project_id: row.id,
    trashed_at: row.trashed_at,
    purge_after: row.purge_after || new Date(nowMs + TRASH_DAYS * DAY_MS).toISOString(),
    designs: moved,
  };
}

/** POST /company/trash/projects/:id/restore */
export async function restoreProject(env, { user, params, nowMs = Date.now() }) {
  const { company, role } = await projectCompanyOf(env, user);
  if (!MONEY_ROLES.includes(role))
    throw new ForbiddenError('휴지통의 프로젝트는 대표 · 실장이 되살립니다', 'not_allowed');
  const p = await loadProject(env, company.id, params && params.id);
  if (!p.trashed_at) return { project_id: p.id, restored: false, designs: 0 };
  if (Date.parse(p.purge_after) <= nowMs)
    throw conflict('보관 30일이 지나 되살릴 수 없습니다', 'expired');
  const rows = await updateBy(
    env,
    'projects',
    {
      id: `eq.${p.id}`,
      company_id: `eq.${company.id}`,
      trashed_at: 'not.is.null',
      purged_at: 'is.null',
      select: 'id',
    },
    { trashed_at: null }
  );
  if (!rows || !rows.length)
    throw conflict('그 사이 프로젝트가 바뀌었습니다 — 새로 불러온 뒤 다시 해 주세요', 'stale');
  const drafts =
    (await updateBy(
      env,
      'planner_drafts',
      {
        company_id: `eq.${company.id}`,
        trashed_project_id: `eq.${p.id}`,
        purged_at: 'is.null',
        select: 'id',
      },
      { discarded_at: null, updated_by: user.id }
    ).catch(() => [])) || [];
  return { project_id: p.id, restored: true, designs: drafts.length };
}

/** POST /company/trash/designs/:id/restore */
export async function restoreDesign(env, { user, params, nowMs = Date.now() }) {
  const id = params && params.id;
  if (typeof id !== 'string' || !DRAFT_RE.test(id)) throw new NotFoundError('그 설계가 없습니다');
  const { company, canManage } = await plannerCompanyOf(env, user);
  let d;
  try {
    d = await selectOne(env, 'planner_drafts', {
      company_id: `eq.${company.id}`,
      id: `eq.${id}`,
      select: 'id,created_by,discarded_at,purge_after,purged_at,trashed_project_id',
    });
  } catch (e) {
    if (isMissingRelation(e)) throw dbPending();
    throw e;
  }
  if (!d || d.purged_at) throw new NotFoundError('그 설계가 없습니다');
  if (!d.discarded_at) return { id: d.id, restored: false };
  if (!canManage && !(d.created_by && d.created_by === user.id))
    throw new ForbiddenError('설계를 만든 사람이나 대표 · 실장이 되살립니다', 'not_draft_editor');
  if (d.trashed_project_id)
    throw conflict(
      '프로젝트와 같이 지운 설계입니다 — 프로젝트를 되살리면 같이 돌아옵니다',
      'with_project',
      {
        project_id: d.trashed_project_id,
      }
    );
  if (Date.parse(d.purge_after) <= nowMs)
    throw conflict('보관 30일이 지나 되살릴 수 없습니다', 'expired');
  const rows = await updateBy(
    env,
    'planner_drafts',
    {
      company_id: `eq.${company.id}`,
      id: `eq.${d.id}`,
      discarded_at: 'not.is.null',
      purged_at: 'is.null',
      select: 'id',
    },
    { discarded_at: null, updated_by: user.id }
  );
  if (!rows || !rows.length)
    throw conflict('그 사이 설계가 바뀌었습니다 — 새로 불러온 뒤 다시 해 주세요', 'stale');
  return { id: d.id, restored: true };
}

/** GET /company/trash */
export async function listTrash(env, { user, nowMs = Date.now() }) {
  const { company, role } = await projectCompanyOf(env, user);
  const manage = MONEY_ROLES.includes(role);
  let projects;
  let drafts;
  try {
    [projects, drafts] = await Promise.all([
      selectMany(env, 'projects', {
        company_id: `eq.${company.id}`,
        trashed_at: 'not.is.null',
        purged_at: 'is.null',
        select: 'id,title,trashed_at,trashed_by,trash_reason,purge_after',
        order: 'trashed_at.desc',
        limit: LIST_LIMIT,
      }),
      selectMany(env, 'planner_drafts', {
        company_id: `eq.${company.id}`,
        discarded_at: 'not.is.null',
        purged_at: 'is.null',
        select:
          'id,name,item,created_by,discarded_at,trashed_by,updated_by,purge_after,trashed_project_id',
        order: 'discarded_at.desc',
        limit: LIST_LIMIT,
      }),
    ]);
  } catch (e) {
    if (isMissingRelation(e)) return { ready: false, role: role || null, items: [] };
    throw e;
  }
  projects = projects || [];
  drafts = drafts || [];
  const people = [
    ...new Set(
      [
        ...projects.map((p) => p.trashed_by),
        ...drafts.map((d) => d.trashed_by || d.updated_by),
      ].filter(Boolean)
    ),
  ];
  const names = new Map();
  if (people.length) {
    const rows =
      (await selectMany(env, 'profiles', {
        id: `in.(${people.join(',')})`,
        select: 'id,name',
      }).catch(() => [])) || [];
    for (const r of rows) names.set(r.id, r.name || null);
  }
  const by = (id) => (id ? { name: names.get(id) || null } : null);
  const records = new Map(
    await Promise.all(
      projects.map(async (p) => [p.id, hasRecords(await recordsOf(env, company.id, p.id))])
    )
  );
  const withProject = new Map();
  for (const d of drafts)
    if (d.trashed_project_id)
      withProject.set(d.trashed_project_id, (withProject.get(d.trashed_project_id) || 0) + 1);
  const titles = new Map(projects.map((p) => [p.id, p.title || null]));
  const items = [
    ...projects.map((p) => ({
      kind: 'project',
      id: p.id,
      title: p.title || null,
      trashed_at: p.trashed_at,
      purge_after: p.purge_after,
      days_left: daysLeft(p.purge_after, nowMs),
      by: by(p.trashed_by),
      reason: p.trash_reason || null,
      designs: withProject.get(p.id) || 0,
      keeps_records: records.get(p.id) === true,
      can_restore: manage && Date.parse(p.purge_after) > nowMs,
    })),
    ...drafts.map((d) => ({
      kind: 'design',
      id: d.id,
      title: d.name || null,
      item: d.item || null,
      trashed_at: d.discarded_at,
      purge_after: d.purge_after,
      days_left: daysLeft(d.purge_after, nowMs),
      by: by(d.trashed_by || d.updated_by),
      reason: null,
      with_project: d.trashed_project_id
        ? { id: d.trashed_project_id, title: titles.get(d.trashed_project_id) || null }
        : null,
      keeps_records: false,
      can_restore:
        !d.trashed_project_id &&
        (manage || (!!d.created_by && d.created_by === user.id)) &&
        Date.parse(d.purge_after) > nowMs,
    })),
  ].sort((a, b) => String(b.trashed_at).localeCompare(String(a.trashed_at)));
  return { ready: true, role: role || null, items };
}

// ── 30일 뒤 지우기 (하루 한 번 cron) ─────────────────────────────

const isFkBlock = (e) => /23503/.test(String((e && e.message) || ''));

/** 앱 설계(designs) 하나를 지운다 — 수주 · 제작 의뢰가 없을 때만. 그림 파일은 먼저 치운다. 지웠으면 true */
async function purgeAppDesign(env, design) {
  const blocked = await Promise.all([
    selectMany(env, 'orders', { design_id: `eq.${design.id}`, select: 'id', limit: '1' }),
    selectMany(env, 'production_requests', {
      design_id: `eq.${design.id}`,
      select: 'id',
      limit: '1',
    }).catch(() => []),
  ]);
  if (blocked.some((rows) => (rows || []).length)) return false;
  const renders =
    (await selectMany(env, 'design_renders', {
      design_id: `eq.${design.id}`,
      select: 'path',
      limit: '500',
    }).catch(() => [])) || [];
  const paths = renders.map((r) => r.path).filter((p) => typeof p === 'string' && p);
  if (paths.length) await removeObjects(env, RENDERS_BUCKET, paths).catch(() => {});
  try {
    await restDelete(env, 'designs', { id: `eq.${design.id}` });
    return true;
  } catch (e) {
    if (isFkBlock(e)) return false;
    throw e;
  }
}

/** 설계 하나를 지운다 (지울 날이 지난 버린 설계) → 'wiped' | 'kept' */
async function purgeDraft(env, d) {
  const designs =
    (await selectMany(env, 'designs', {
      company_id: `eq.${d.company_id}`,
      source: `eq.${PLANNER_SOURCE}`,
      source_ref: `eq.${d.id}`,
      select: 'id',
      limit: '10',
    })) || [];
  const appKept = [];
  for (const design of designs) if (!(await purgeAppDesign(env, design))) appKept.push(design.id);
  // 제작 의뢰가 가리키는 설계 — 낸 쪽(draft_id) · 받은 쪽 사본(factory_draft_id · preview_draft_id)
  const req = (filter) =>
    selectMany(env, 'production_requests', { ...filter, select: 'id', limit: '1' }).catch(() => []);
  const requested = (
    await Promise.all([
      req({ company_id: `eq.${d.company_id}`, draft_id: `eq.${d.id}` }),
      req({ factory_company_id: `eq.${d.company_id}`, factory_draft_id: `eq.${d.id}` }),
      req({ factory_company_id: `eq.${d.company_id}`, preview_draft_id: `eq.${d.id}` }),
    ])
  ).flat();
  const keep = appKept.length > 0 || requested.length > 0;
  if (!keep) {
    const photos =
      (await selectMany(env, 'planner_draft_photos', {
        company_id: `eq.${d.company_id}`,
        draft_id: `eq.${d.id}`,
        deleted_at: 'is.null',
        select: 'file',
        limit: '100',
      }).catch(() => [])) || [];
    if (photos.length) {
      await removeObjects(
        env,
        PHOTOS_BUCKET,
        photos.map((p) => `${d.company_id}/${d.id}/${p.file}`)
      ).catch(() => {});
      await updateBy(
        env,
        'planner_draft_photos',
        { company_id: `eq.${d.company_id}`, draft_id: `eq.${d.id}`, deleted_at: 'is.null' },
        { deleted_at: new Date().toISOString() }
      ).catch(() => {});
    }
  }
  // 기록이 가리키는 설계는 내용을 그대로 두고 지운 표시만 (되살리지 못하게)
  const patch = keep
    ? { purged_at: new Date().toISOString() }
    : { purged_at: new Date().toISOString(), name: '', model: {}, summary: {}, app_state: null };
  await updateBy(
    env,
    'planner_drafts',
    { company_id: `eq.${d.company_id}`, id: `eq.${d.id}`, purged_at: 'is.null' },
    patch
  );
  return keep ? 'kept' : 'wiped';
}

/** 프로젝트 하나를 지운다 (지울 날이 지난 휴지통 프로젝트) → 'deleted' | 'hidden' */
async function purgeProject(env, p) {
  const records = await recordsOf(env, p.company_id, p.id);
  if (!hasRecords(records)) {
    const files =
      (await selectMany(env, 'project_files', {
        project_id: `eq.${p.id}`,
        select: 'path',
        limit: '500',
      }).catch(() => [])) || [];
    const paths = files.map((f) => f.path).filter((x) => typeof x === 'string' && x);
    try {
      await restDelete(env, 'projects', { id: `eq.${p.id}`, company_id: `eq.${p.company_id}` });
      if (paths.length) await removeObjects(env, FILES_BUCKET, paths).catch(() => {});
      return 'deleted';
    } catch (e) {
      if (!isFkBlock(e)) throw e;
      // 다른 표가 잡고 있다 — 숨긴 채 남긴다
    }
  }
  await updateBy(
    env,
    'projects',
    { id: `eq.${p.id}`, company_id: `eq.${p.company_id}`, purged_at: 'is.null' },
    { purged_at: new Date().toISOString() }
  );
  return 'hidden';
}

/**
 * 하루 한 번 — 지울 날이 지난 휴지통 줄을 지운다. 설계 먼저(프로젝트와 같이 간 설계도), 그다음 프로젝트.
 * 한 번에 PURGE_BATCH 줄씩. DB 0096 전이면 조용히 건너뛴다. 던지지 않는다.
 */
export async function runTrashPurge(env, { nowMs = Date.now() } = {}) {
  const out = { designs: 0, projects: 0, kept: 0, failed: 0 };
  const now = new Date(nowMs).toISOString();
  let drafts;
  let projects;
  try {
    [drafts, projects] = await Promise.all([
      selectMany(env, 'planner_drafts', {
        discarded_at: 'not.is.null',
        purged_at: 'is.null',
        purge_after: `lte.${now}`,
        select: 'company_id,id,trashed_project_id',
        order: 'purge_after.asc',
        limit: String(PURGE_BATCH),
      }),
      selectMany(env, 'projects', {
        trashed_at: 'not.is.null',
        purged_at: 'is.null',
        purge_after: `lte.${now}`,
        select: 'id,company_id',
        order: 'purge_after.asc',
        limit: String(PURGE_BATCH),
      }),
    ]);
  } catch (e) {
    if (isMissingRelation(e)) return { ...out, skipped: 'db' };
    console.error('[trash] 읽기 실패:', e && e.statusCode ? e.statusCode : 'error');
    return { ...out, failed: 1 };
  }
  for (const d of drafts || []) {
    try {
      const r = await purgeDraft(env, d);
      out.designs += 1;
      if (r === 'kept') out.kept += 1;
    } catch (e) {
      out.failed += 1;
      console.error('[trash] 설계 지우기 실패:', e && e.statusCode ? e.statusCode : 'error');
    }
  }
  for (const p of projects || []) {
    try {
      const r = await purgeProject(env, p);
      out.projects += 1;
      if (r === 'hidden') out.kept += 1;
    } catch (e) {
      out.failed += 1;
      console.error('[trash] 프로젝트 지우기 실패:', e && e.statusCode ? e.statusCode : 'error');
    }
  }
  return out;
}

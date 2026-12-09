/**
 * 프로젝트 색 — 프로젝트마다 색 띠 하나 (2026-12-08 대표님 「프로젝트 메뉴를 책갈피 형식으로」: 구분되는 자료는 여러 색으로).
 *
 *   색은 0 ~ 11 (앱의 --pj-c0 ~ 11, DB 0103 projects.color). 값의 뜻은 앱이 정한다 — 서버는 번호만 안다.
 *   새 프로젝트 — 그 업체의 진행 중 · 보류 프로젝트가 가장 적게 쓰는 번호 (같으면 작은 번호).
 *                 열두 개가 다 쓰이고 있으면 가장 적게 쓴 번호를 다시 쓴다.
 *   PATCH /company/projects/:id/color { color: 0 ~ 11 } → { project_id, color } — 그 업체의 대표 · 실장만.
 *
 * DB 0103 적용 전: 새 프로젝트는 색 없이 만들고(nextColor → null), 바꾸기는 409 db_pending.
 * 색을 못 골라도 프로젝트 만들기는 막지 않는다 (색은 덧붙이는 값).
 */

import { ConflictError, NotFoundError, ValidationError, selectMany, updateBy } from './supabase.js';
import { projectCompanyOf } from './company-projects.js';
import { liveProjects } from './project-live.js';
import { isMissingRelation } from './work-order-data.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const COLOR_COUNT = 12;
/** 색을 고를 때 세는 프로젝트 — 진행 중 · 보류 (끝난 · 그만둔 · 넘긴 것은 색을 내놓는다) */
const BUSY = 'in.(active,on_hold)';
const BUSY_LIMIT = '2000';

export const isColor = (v) => Number.isInteger(v) && v >= 0 && v < COLOR_COUNT;

/** 쓰이고 있는 색들 → 가장 적게 쓰인 번호 (같으면 작은 번호) */
export function pickColor(used) {
  const count = new Array(COLOR_COUNT).fill(0);
  for (const c of used || []) if (isColor(c)) count[c] += 1;
  let best = 0;
  for (let i = 1; i < COLOR_COUNT; i += 1) if (count[i] < count[best]) best = i;
  return best;
}

/**
 * 새 프로젝트의 색 — 못 고르면 null (그 칸 없이 넣는다). 던지지 않는다.
 * @returns {Promise<number|null>}
 */
export async function nextColor(env, companyId) {
  try {
    const live = await liveProjects(env);
    const rows = await selectMany(env, 'projects', {
      company_id: `eq.${companyId}`,
      status: BUSY,
      ...live,
      select: 'color',
      limit: BUSY_LIMIT,
    });
    return pickColor((rows || []).map((r) => r.color));
  } catch (e) {
    if (!isMissingRelation(e)) console.error('project color: pick failed —', e && e.message);
    return null;
  }
}

/** 넣을 행에 색을 덧붙인다 — { ...row, color } (못 고르면 그대로) */
export async function withColor(env, companyId, row) {
  const color = await nextColor(env, companyId);
  return color === null ? row : { ...row, color };
}

/** PATCH /company/projects/:id/color */
export async function setProjectColor(env, { user, params, body }) {
  const projectId = params && params.id;
  if (!UUID_RE.test(String(projectId || ''))) throw new NotFoundError('프로젝트를 찾을 수 없습니다');
  if (body === null || typeof body !== 'object' || Array.isArray(body))
    throw new ValidationError('JSON 본문이 필요합니다');
  if (!isColor(body.color))
    throw new ValidationError(`color 는 0 ~ ${COLOR_COUNT - 1} 입니다`, { field: 'color' });
  // 대표 · 실장만 (manage — 아니면 403)
  const { company } = await projectCompanyOf(env, user, { manage: true });
  const live = await liveProjects(env);
  let rows;
  try {
    rows = await updateBy(
      env,
      'projects',
      { id: `eq.${projectId}`, company_id: `eq.${company.id}`, ...live, select: 'id,color' },
      { color: body.color }
    );
  } catch (e) {
    if (!isMissingRelation(e)) throw e;
    const err = new ConflictError('DB 0103 적용 전입니다 — 프로젝트 색은 적용 뒤에 바꿀 수 있습니다');
    err.code = 'db_pending';
    throw err;
  }
  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row) throw new NotFoundError('이 팩토리의 프로젝트를 찾을 수 없습니다');
  return { project_id: row.id, color: isColor(row.color) ? row.color : body.color };
}

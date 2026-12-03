/**
 * 프로젝트 실측 치수 · 철거 확정 (2026-12-03 대표님 「견적 정확도 높이기」 1단계 — DB 0089 project_measures).
 *   대표님이 정한 것: 「철거는 실측 때 확정」 · 「실측과 설계가 어긋나면 확인서 발행을 막는다」(허용 차이 생산 설정, 기본 10mm) ·
 *   「실측 없는 프로젝트는 지금처럼 '실측 후 조정' 문구로 발행」 · 「이미 나간 확인서 · 수주는 그대로 — 새 발행부터」.
 *
 *   GET /company/projects/:id/measure   그 업체 구성원 누구나 (플래너가 설계를 시작할 때도 읽는다)
 *     → { project_id, ready, measure: { walls, demolition, confirmed_at } | null, tolerance }
 *       ready false = DB 0089 적용 전 · tolerance = 생산 설정 실측 허용 차이 (mm)
 *   PUT /company/projects/:id/measure   { walls?, demolition? } — 보낸 칸만 바꾼다
 *     walls       [{ name?, length, ceiling?, depth? }] mm, 12개까지 (길이는 꼭, 천장 · 깊이는 안 쟀으면 null)
 *     demolition  null(미확정) · { state: 'none' } · { state: 'yes', upper_mm?, lower_mm?, tall_mm?, wardrobe_mm?, note? } (길이 합 > 0)
 *     → GET 과 같은 모양. 저장할 때마다 확정한 때 · 사람을 적는다.
 *     누가: 대표 · 실장 · 그 프로젝트의 담당자 (실측 일정과 같다 — company-project-visits.js canVisit). 진행 중인 프로젝트만 (409 not_active).
 *     DB 0089 적용 전이면 409 db_pending.
 *
 * 읽는 곳:
 *   snapshots.js  동결할 때 그 설계 프로젝트의 철거를 견적에 쓴다 (quote_payload.measure_used — 다시 계산해도 그 값)
 *   documents.js  고객 확인서 발행 — 설계 품목의 벽(items[].wall)과 실측 벽이 허용 차이보다 어긋나면 422 measure_mismatch
 *   work/sheet-issue.js · templates/site-order.js  철거 없음이면 철거 지시서를 내지 않는다 · 있으면 범위를 적는다
 */

import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  selectOne,
  upsertOne,
} from './supabase.js';
import { projectCompanyOf } from './company-projects.js';
import { canVisit } from './company-project-visits.js';
import { isMissingRelation } from './work-order-data.js';
import { companySettings } from './production/service.js';
import { DEFAULT_QUOTE } from './production/standards.js';
import { DEMOLITION_PARTS, demolitionMmOf } from './quote-sheet.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 아무 프로젝트도 아닌 번호 — 프로젝트가 없는 설계에서 표가 있는지만 볼 때 */
const NO_PROJECT = '00000000-0000-0000-0000-000000000000';
/** DB 0089 project_measures_walls_check 와 같다 */
export const MEASURE_WALLS_MAX = 12;
export const MEASURE_NAME_MAX = 20;
export const MEASURE_NOTE_MAX = 200;
/** 받는 범위 (mm) — 벽 길이 · 천장 · 깊이 · 철거 부위 길이 */
export const MEASURE_LIMITS = Object.freeze({ length: [100, 30000], ceiling: [1000, 6000], depth: [100, 3000], part: [0, 100000] });
const COLUMNS = 'id,project_id,walls,demolition,confirmed_at,confirmed_by,updated_at';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function conflict(message, code) {
  const err = new ConflictError(message);
  err.code = code;
  return err;
}
const dbPending = () => conflict('DB 0089 적용 전입니다 — 실측 치수는 적용 뒤에 적을 수 있습니다', 'db_pending');

/** mm 칸 — 정수로 올림 없이 반올림. 없거나 빈 값이면 null (optional), 범위 밖 · 숫자 아님은 422 */
function mm(v, [lo, hi], field, label, { optional = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return null;
    throw new ValidationError(`${label}을(를) 적어 주세요`, { field });
  }
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new ValidationError(`${label}이(가) 숫자가 아닙니다`, { field });
  const r = Math.round(n);
  if (r < lo || r > hi) throw new ValidationError(`${label}은(는) ${lo} ~ ${hi} mm 입니다`, { field });
  return r;
}

/** 벽 목록 검사 → 저장할 모양 */
export function cleanWalls(list) {
  if (!Array.isArray(list)) throw new ValidationError('walls 는 목록이어야 합니다', { field: 'walls' });
  if (list.length > MEASURE_WALLS_MAX) throw new ValidationError(`벽은 ${MEASURE_WALLS_MAX}개까지입니다`, { field: 'walls' });
  return list.map((w, i) => {
    if (!isPlainObject(w)) throw new ValidationError(`${i + 1}번째 벽이 올바르지 않습니다`, { field: `walls.${i}` });
    let name = null;
    if (w.name !== undefined && w.name !== null) {
      if (typeof w.name !== 'string') throw new ValidationError(`${i + 1}번째 벽 이름이 올바르지 않습니다`, { field: `walls.${i}.name` });
      name = w.name.trim().slice(0, MEASURE_NAME_MAX) || null;
    }
    const at = (k, label, optional) => mm(w[k], MEASURE_LIMITS[k], `walls.${i}.${k}`, `${i + 1}번째 벽 ${label}`, { optional });
    return { name, length: at('length', '길이', false), ceiling: at('ceiling', '천장 높이', true), depth: at('depth', '깊이', true) };
  });
}

/** 철거 검사 → 저장할 모양 (null = 미확정) */
export function cleanDemolition(d) {
  if (d === null) return null;
  if (!isPlainObject(d) || (d.state !== 'none' && d.state !== 'yes'))
    throw new ValidationError('철거는 미확정(null) · 없음(none) · 있음(yes) 가운데 하나입니다', { field: 'demolition' });
  if (d.state === 'none') return { state: 'none' };
  const out = { state: 'yes' };
  for (const [k, label] of DEMOLITION_PARTS) {
    const v = mm(d[k], MEASURE_LIMITS.part, `demolition.${k}`, `${label} 철거 길이`);
    if (v) out[k] = v;
  }
  if (!(demolitionMmOf(out) > 0))
    throw new ValidationError('철거할 가구 길이를 하나 이상 적어 주세요', { field: 'demolition' });
  if (d.note !== undefined && d.note !== null) {
    if (typeof d.note !== 'string') throw new ValidationError('철거 메모가 올바르지 않습니다', { field: 'demolition.note' });
    const note = d.note.trim();
    if (note.length > MEASURE_NOTE_MAX) throw new ValidationError(`철거 메모는 ${MEASURE_NOTE_MAX}자까지입니다`, { field: 'demolition.note' });
    if (note) out.note = note;
  }
  return out;
}

/** 화면에 주는 모양 — 확정한 사람 id 는 싣지 않는다 */
export function measureView(row) {
  if (!row) return null;
  return {
    walls: Array.isArray(row.walls) ? row.walls : [],
    demolition: isPlainObject(row.demolition) ? row.demolition : null,
    confirmed_at: row.confirmed_at || null,
  };
}

/**
 * 그 프로젝트의 실측 줄 → { ready, row }. ready false = DB 0089 전 (표가 없다).
 * projectId 가 없으면(프로젝트에 이어지지 않은 설계) 표가 있는지만 본다 — row 는 늘 null.
 */
export async function measureRowOf(env, companyId, projectId) {
  try {
    const row = await selectOne(env, 'project_measures', {
      company_id: `eq.${companyId}`,
      project_id: `eq.${projectId || NO_PROJECT}`,
      select: COLUMNS,
    });
    return { ready: true, row: projectId ? row || null : null };
  } catch (e) {
    if (isMissingRelation(e)) return { ready: false, row: null };
    throw e;
  }
}

/**
 * 설계에 쓸 실측 — 동결 · 확인서 발행 · 지시서 내기가 부른다. design = designs 행 (company_id · project_id).
 * 못 읽으면 실측 표가 없는 것으로 친다 (예전 셈 · 막지 않는다 — 원가 설정을 못 읽을 때와 같다, snapshots.js quoteSettingsOf).
 * @returns {Promise<{ ready: boolean, measure: object|null }>}
 */
export async function designMeasureOf(env, design) {
  if (!design || !design.company_id) return { ready: false, measure: null };
  try {
    const { ready, row } = await measureRowOf(env, design.company_id, design.project_id || null);
    return { ready, measure: measureView(row) };
  } catch (e) {
    console.warn('[measure] 실측을 읽지 못했습니다 — 실측 없이 계산합니다:', e && e.message);
    return { ready: false, measure: null };
  }
}

/**
 * 견적에 박는 실측 — 철거만 (견적 금액을 바꾸는 값). DB 0089 전이면 undefined (예전 셈).
 *   { demolition: null | {…}, confirmed_at } — 동결본 quote_payload.measure_used 로 남고, 다시 계산할 때 그 값을 쓴다.
 */
export function measureUsedOf({ ready, measure }) {
  if (!ready) return undefined;
  return { demolition: measure ? measure.demolition : null, confirmed_at: measure ? measure.confirmed_at : null };
}

/** 동결본 견적에 박힌 철거 — 박기 전 동결본이면 undefined (예전 셈) */
export function pinnedDemolitionOf(quote) {
  const used = quote && quote.measure_used;
  if (!isPlainObject(used)) return undefined;
  return isPlainObject(used.demolition) ? used.demolition : null;
}

/** 생산 설정의 실측 허용 차이 (mm) — 못 읽으면 기본값 */
export async function toleranceOf(env, companyId) {
  try {
    const { settings } = await companySettings(env, companyId);
    const v = Number(settings && settings.quote && settings.quote.measureTolerance);
    return Number.isFinite(v) && v >= 0 ? v : DEFAULT_QUOTE.measureTolerance;
  } catch (e) {
    console.warn('[measure] 생산 설정을 읽지 못했습니다 — 기본 허용 차이:', e && e.message);
    return DEFAULT_QUOTE.measureTolerance;
  }
}

/**
 * 설계 품목의 벽과 실측 벽이 어긋난 곳 — [{ wall, item, field, design, measured, diff }].
 *   설계 품목에 벽 칸(items[].wall { length, ceiling, measure })이 있고 measure(실측 벽 차례)가 실측 벽을 가리킬 때만 본다
 *   (간편 플래너가 실측으로 시작한 벽 — 옛 설계 · 실측에 없는 벽은 보지 않는다).
 *   길이 · 천장 높이가 둘 다 있을 때만 견준다. 차이가 tolerance 보다 크면 어긋남.
 */
export function measureMismatches(designPayload, measure, tolerance) {
  const walls = measure && Array.isArray(measure.walls) ? measure.walls : [];
  const items = designPayload && Array.isArray(designPayload.items) ? designPayload.items : [];
  const tol = Number.isFinite(Number(tolerance)) ? Number(tolerance) : DEFAULT_QUOTE.measureTolerance;
  const out = [];
  items.forEach((item, i) => {
    const w = item && isPlainObject(item.wall) ? item.wall : null;
    if (!w || !Number.isInteger(w.measure) || !walls[w.measure]) return;
    const m = walls[w.measure];
    for (const field of ['length', 'ceiling']) {
      const a = Number(w[field]);
      const b = Number(m[field]);
      if (!(a > 0) || !(b > 0)) continue;
      const diff = Math.round(Math.abs(a - b));
      if (diff > tol) out.push({ wall: m.name || `벽 ${w.measure + 1}`, item: i, field, design: Math.round(a), measured: Math.round(b), diff });
    }
  });
  return out;
}

/** 구성원 · 직책 · 그 업체 프로젝트 — 없으면 404 */
async function projectOf(env, user, projectId) {
  if (typeof projectId !== 'string' || !UUID_RE.test(projectId)) throw new NotFoundError('프로젝트를 찾을 수 없습니다');
  const { company, role } = await projectCompanyOf(env, user);
  const project = await selectOne(env, 'projects', {
    id: `eq.${projectId}`,
    company_id: `eq.${company.id}`,
    select: 'id,status,assignee_id',
  });
  if (!project) throw new NotFoundError('이 팩토리의 프로젝트를 찾을 수 없습니다');
  return { company, role, project };
}

async function answer(env, company, project, ready, row) {
  return { project_id: project.id, ready, measure: measureView(row), tolerance: await toleranceOf(env, company.id) };
}

/** GET /company/projects/:id/measure */
export async function getProjectMeasure(env, { user, params }) {
  const { company, project } = await projectOf(env, user, params && params.id);
  const { ready, row } = await measureRowOf(env, company.id, project.id);
  return answer(env, company, project, ready, row);
}

/** PUT /company/projects/:id/measure */
export async function putProjectMeasure(env, { user, params, body }) {
  if (!isPlainObject(body) || (!has(body, 'walls') && !has(body, 'demolition')))
    throw new ValidationError('walls · demolition 가운데 하나는 보내 주세요');
  const patch = {};
  if (has(body, 'walls')) patch.walls = cleanWalls(body.walls);
  if (has(body, 'demolition')) patch.demolition = cleanDemolition(body.demolition);

  const { company, role, project } = await projectOf(env, user, params && params.id);
  if (!canVisit(project, { role, user_id: user.id }))
    throw new ForbiddenError('실측은 대표 · 실장이나 이 프로젝트의 담당자가 적습니다', 'not_allowed');
  if (project.status !== 'active') throw conflict('진행 중인 프로젝트만 실측을 적을 수 있습니다', 'not_active');

  let row;
  try {
    row = await upsertOne(
      env,
      'project_measures',
      { company_id: company.id, project_id: project.id, ...patch, confirmed_at: new Date().toISOString(), confirmed_by: user.id },
      'project_id'
    );
  } catch (e) {
    if (isMissingRelation(e)) throw dbPending();
    throw e;
  }
  if (!row) throw conflict('실측을 저장하지 못했습니다', 'not_saved');
  return answer(env, company, project, true, row);
}

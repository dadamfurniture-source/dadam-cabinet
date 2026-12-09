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
 * 사진 위 선 (2026-12-08 대표님 「실측 = 사진 위에 선을 긋고 선마다 종류 · 치수, 선은 그룹(벽 A · B …)으로」 — DB 0103 marks)
 *   PUT { marks, demolition_state?, demolition_note? } — 선을 보내면 벽 · 철거는 서버가 선에서 셈해 같이 저장한다 (walls · demolition 과 함께 못 보낸다)
 *     marks  [{ file, lines }] 30개까지. file = 실측 단계에 올린 사진의 번호 (null = 사진 없이 적은 「치수만」 줄 — 하나만)
 *            lines [{ group, kind, mm, a?, b? }] 40개까지 — group 0 ~ 11 (벽 A · B …) · kind = MARK_KINDS · mm 는 아직 안 적었으면 null
 *                  a · b = 사진 위 두 끝 [x, y] (0 ~ 1). 「치수만」 줄에는 없다
 *     벽      그룹마다 한 줄 「벽 A」… — 길이 · 천장 · 깊이는 그 그룹의 그 종류 선 가운데 마지막 것. 길이 선이 없는 그룹은 벽이 아니다
 *             「마지막」 = 받은 차례 (marks 의 묶음 차례 → 묶음 안 줄 차례). 화면(segan/measure-marks.js bundles · summary)이 같은 차례로 셈해 보여 준다 —
 *             「치수만」 묶음도 맨 뒤로 옮기지 않고 받은 자리에 저장 · 돌려준다 (2026-12-09 — 보이는 값과 저장되는 값이 달랐다)
 *     철거    철거 종류 선의 치수를 종류마다 더한다 — 합이 있으면 「있음」. 없으면 demolition_state 가 정한다 (null 미확정 · 'none' 없음)
 *   GET · PUT 답에 marks_ready(DB 0103 적용됐나) · marks [{ file, lines }] 를 같이 준다 — 지운 사진의 선은 「치수만」 줄로 옮겨 준다 (치수는 남긴다)
 *   DB 0103 전이면 marks 를 보낸 PUT 은 409 db_pending (walls · demolition 만 보내는 예전 길은 그대로).
 *
 * 읽는 곳:
 *   snapshots.js  동결할 때 그 설계 프로젝트의 철거를 견적에 쓴다 (quote_payload.measure_used — 다시 계산해도 그 값)
 *   documents.js  고객 확인서 발행 — 설계 품목의 벽(items[].wall)과 실측 벽이 허용 차이보다 어긋나면 422 measure_mismatch
 *                 (어느 실측 벽인지 = 플래너가 보낸 실측 벽 이름 measureName 먼저, 없으면 차례 measure — measureWallIndexOf, 2026-12-10 r10)
 *   production-requests/order.js  제작의뢰서의 어긋남 줄 — 같은 measureMismatches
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
import { liveStageFiles } from './company-project-files.js';
import { isMissingRelation } from './work-order-data.js';
import { liveProjects } from './project-live.js';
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

/** 사진 위 선의 종류 — 벽 치수 셋 · 철거 넷(→ demolition 의 부위 칸) · 그 밖 */
export const MARK_KINDS = Object.freeze(['length', 'ceiling', 'depth', 'demo_upper', 'demo_lower', 'demo_tall', 'demo_wardrobe', 'other']);
const MARK_DEMO = Object.freeze({ demo_upper: 'upper_mm', demo_lower: 'lower_mm', demo_tall: 'tall_mm', demo_wardrobe: 'wardrobe_mm' });
/** DB 0103 project_measures_marks_check 와 같다 (30개) */
export const MARKS_MAX = 30;
export const MARK_LINES_MAX = 40;
const MARK_STAGE = 'measure';

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function conflict(message, code) {
  const err = new ConflictError(message);
  err.code = code;
  return err;
}
const dbPending = () => conflict('DB 0089 적용 전입니다 — 실측 치수는 적용 뒤에 적을 수 있습니다', 'db_pending');
const marksPending = () => conflict('DB 0103 적용 전입니다 — 사진 위 선은 적용 뒤에 적을 수 있습니다', 'db_pending');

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

/** 그룹 이름 — 벽 A · 벽 B … */
export const groupName = (g) => `벽 ${String.fromCharCode(65 + g)}`;

function point(v, field) {
  if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1))
    throw new ValidationError('선의 자리가 올바르지 않습니다', { field });
  return v.map((n) => Math.round(n * 10000) / 10000);
}

/** 사진 위 선 검사 → [{ file, lines: [{ group, kind, mm, a?, b? }] }] (file null = 「치수만」 줄) */
export function cleanMarks(list) {
  if (!Array.isArray(list)) throw new ValidationError('marks 는 목록이어야 합니다', { field: 'marks' });
  if (list.length > MARKS_MAX) throw new ValidationError(`선을 그은 사진은 ${MARKS_MAX}장까지입니다`, { field: 'marks' });
  const seen = new Set();
  return list.map((m, i) => {
    const at = `marks.${i}`;
    if (!isPlainObject(m)) throw new ValidationError(`${i + 1}번째 사진의 선이 올바르지 않습니다`, { field: at });
    const file = m.file === undefined || m.file === null ? null : m.file;
    if (file !== null && (typeof file !== 'string' || !UUID_RE.test(file)))
      throw new ValidationError('사진 번호가 올바르지 않습니다', { field: `${at}.file` });
    const key = file === null ? '' : file.toLowerCase();
    if (seen.has(key)) throw new ValidationError('같은 사진이 두 번 들어 있습니다', { field: `${at}.file` });
    seen.add(key);
    if (!Array.isArray(m.lines)) throw new ValidationError('lines 는 목록이어야 합니다', { field: `${at}.lines` });
    if (m.lines.length > MARK_LINES_MAX) throw new ValidationError(`사진 한 장에 선은 ${MARK_LINES_MAX}개까지입니다`, { field: `${at}.lines` });
    const lines = m.lines.map((l, j) => {
      const f = `${at}.lines.${j}`;
      if (!isPlainObject(l)) throw new ValidationError(`${j + 1}번째 선이 올바르지 않습니다`, { field: f });
      if (!Number.isInteger(l.group) || l.group < 0 || l.group >= MEASURE_WALLS_MAX)
        throw new ValidationError(`그룹은 ${MEASURE_WALLS_MAX}개까지입니다`, { field: `${f}.group` });
      if (!MARK_KINDS.includes(l.kind)) throw new ValidationError('선의 종류가 올바르지 않습니다', { field: `${f}.kind` });
      const out = { group: l.group, kind: l.kind, mm: mm(l.mm, MEASURE_LIMITS.part, `${f}.mm`, `${j + 1}번째 선 치수`) || null };
      if (file !== null) {
        out.a = point(l.a, `${f}.a`);
        out.b = point(l.b, `${f}.b`);
      }
      return out;
    });
    return { file: file === null ? null : key, lines };
  });
}

/** 선 → 벽 목록 (cleanWalls 에 넣을 모양). 그룹마다 그 종류 선 가운데 마지막 치수 (받은 차례 — 화면 summary 와 같다), 길이 선이 없는 그룹은 벽이 아니다 */
export function wallsOfMarks(marks) {
  const by = new Map();
  for (const m of marks)
    for (const l of m.lines) {
      if (!l.mm || !['length', 'ceiling', 'depth'].includes(l.kind)) continue;
      if (!by.has(l.group)) by.set(l.group, {});
      by.get(l.group)[l.kind] = l.mm;
    }
  return [...by.keys()]
    .sort((a, b) => a - b)
    .filter((g) => by.get(g).length)
    .map((g) => ({ name: groupName(g), length: by.get(g).length, ceiling: by.get(g).ceiling ?? null, depth: by.get(g).depth ?? null }));
}

/** 선 → 철거 (cleanDemolition 에 넣을 모양). 철거 선의 합이 있으면 있음, 없으면 state 가 정한다 (null 미확정 · 'none' 없음) */
export function demolitionOfMarks(marks, state, note) {
  if (state !== undefined && state !== null && state !== 'none' && state !== 'yes')
    throw new ValidationError('철거는 미확정(null) · 없음(none) · 있음(yes) 가운데 하나입니다', { field: 'demolition_state' });
  const sum = {};
  for (const m of marks)
    for (const l of m.lines) {
      const k = MARK_DEMO[l.kind];
      if (k && l.mm) sum[k] = (sum[k] || 0) + l.mm;
    }
  const any = Object.keys(sum).length > 0;
  if (any && state === 'none')
    throw new ValidationError('철거 선이 있습니다 — 「철거 없음」으로 하려면 철거 선을 지워 주세요', { field: 'demolition_state' });
  if (!any && state !== 'yes') return state === 'none' ? { state: 'none' } : null;
  return { state: 'yes', ...sum, ...(note === undefined || note === null ? {} : { note }) };
}

/**
 * 화면에 주는 선 — 버킷 경로는 싣지 않는다. 지운 사진(liveIds 에 없는 것)의 선은 「치수만」 줄로 옮긴다 (치수는 남긴다).
 * @param {unknown} raw 저장된 marks · @param {Set<string>|null} liveIds 살아 있는 실측 사진 번호 (null = 확인하지 못했다 — 그대로 준다)
 */
export function marksView(raw, liveIds) {
  const out = [];
  let loose = null;
  for (const m of Array.isArray(raw) ? raw : []) {
    if (!isPlainObject(m) || !Array.isArray(m.lines)) continue;
    const lines = m.lines.filter((l) => isPlainObject(l) && Number.isInteger(l.group) && MARK_KINDS.includes(l.kind));
    const file = typeof m.file === 'string' ? m.file : null;
    if (file && (!liveIds || liveIds.has(file))) out.push({ file, lines: lines.map((l) => ({ group: l.group, kind: l.kind, mm: l.mm ?? null, a: l.a, b: l.b })) });
    else if (lines.length) {
      // 「치수만」 묶음은 처음 나온 자리에 둔다 — 저장한 차례가 곧 셈한 차례다 (wallsOfMarks). 맨 뒤로 보내면 다시 저장할 때 벽 치수가 바뀐다
      if (!loose) out.push((loose = { file: null, lines: [] }));
      loose.lines.push(...lines.map((l) => ({ group: l.group, kind: l.kind, mm: l.mm ?? null })));
    }
  }
  return out;
}

/** 그 프로젝트의 선 → { ready, marks } (화면 모양). ready false = DB 0103 전 (칸이 없다) · DB 0089 전 */
export async function marksOf(env, companyId, projectId) {
  let row;
  try {
    row = await selectOne(env, 'project_measures', { company_id: `eq.${companyId}`, project_id: `eq.${projectId}`, select: 'project_id,marks' });
  } catch (e) {
    if (isMissingRelation(e)) return { ready: false, marks: [] };
    throw e;
  }
  const raw = row && Array.isArray(row.marks) ? row.marks : [];
  if (!raw.some((m) => m && m.file)) return { ready: true, marks: marksView(raw, null) };
  const files = await liveStageFiles(env, companyId, projectId, MARK_STAGE);
  return { ready: true, marks: marksView(raw, files ? new Set(files.map((f) => f.id)) : null) };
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
 * 설계 품목의 벽 칸이 가리키는 실측 벽의 차례 (없으면 -1).
 *   measureName(플래너가 이을 때 적은 실측 벽 이름 — 「벽 A」 …)이 있으면 이름으로 맞춘다 (2026-12-10 대표님 결정 r10 ①):
 *     실측 벽 목록은 길이 선이 있는 그룹만 차례로 담아(wallsOfMarks) 그룹 하나가 빠지면 뒤 벽의 차례가 한 칸씩 당겨진다 —
 *     차례(measure)만으로는 설계가 물은 벽을 잃는다. 이름이 measure 자리에 그대로 있으면 그 자리, 다른 자리로 옮겼으면 처음 나온 같은 이름,
 *     그 이름의 벽이 이제 없으면 -1 (빠진 벽 — 차례로 다른 벽과 견주지 않는다).
 *   이름이 없으면(옛 플래너 · 이름 없는 실측 벽) 예전 그대로 차례.
 */
export function measureWallIndexOf(walls, w) {
  const list = Array.isArray(walls) ? walls : [];
  const at = Number.isInteger(w && w.measure) ? w.measure : -1;
  const name = w && typeof w.measureName === 'string' ? w.measureName.trim() : '';
  if (!name) return at >= 0 && list[at] ? at : -1;
  if (at >= 0 && list[at] && list[at].name === name) return at;
  return list.findIndex((m) => m && m.name === name);
}

/**
 * 설계 품목의 벽과 실측 벽이 어긋난 곳 — [{ wall, item, field, design, measured, diff }].
 *   설계 품목에 벽 칸(items[].wall { length, ceiling, measure, measureName? })이 있고 그 칸이 실측 벽을 가리킬 때만 본다
 *   (간편 플래너가 실측으로 시작한 벽 — 옛 설계 · 실측에 없는 벽은 보지 않는다). 어느 벽인지는 measureWallIndexOf (이름 먼저 · 없으면 차례).
 *   길이 · 천장 높이가 둘 다 있을 때만 견준다. 차이가 tolerance 보다 크면 어긋남.
 */
export function measureMismatches(designPayload, measure, tolerance) {
  const walls = measure && Array.isArray(measure.walls) ? measure.walls : [];
  const items = designPayload && Array.isArray(designPayload.items) ? designPayload.items : [];
  const tol = Number.isFinite(Number(tolerance)) ? Number(tolerance) : DEFAULT_QUOTE.measureTolerance;
  const out = [];
  items.forEach((item, i) => {
    const w = item && isPlainObject(item.wall) ? item.wall : null;
    if (!w) return;
    const k = measureWallIndexOf(walls, w);
    if (k < 0) return;
    const m = walls[k];
    for (const field of ['length', 'ceiling']) {
      const a = Number(w[field]);
      const b = Number(m[field]);
      if (!(a > 0) || !(b > 0)) continue;
      const diff = Math.round(Math.abs(a - b));
      if (diff > tol) out.push({ wall: m.name || `벽 ${k + 1}`, item: i, field, design: Math.round(a), measured: Math.round(b), diff });
    }
  });
  return out;
}

/** 구성원 · 직책 · 그 업체 프로젝트 — 없으면 404 */
async function projectOf(env, user, projectId) {
  if (typeof projectId !== 'string' || !UUID_RE.test(projectId)) throw new NotFoundError('프로젝트를 찾을 수 없습니다');
  const { company, role } = await projectCompanyOf(env, user);
  // 휴지통 프로젝트는 없는 것으로 (DB 0096 — 한 건 화면 company-project.js 와 같다)
  const project = await selectOne(env, 'projects', {
    id: `eq.${projectId}`,
    company_id: `eq.${company.id}`,
    ...(await liveProjects(env)),
    select: 'id,status,assignee_id',
  });
  if (!project) throw new NotFoundError('이 팩토리의 프로젝트를 찾을 수 없습니다');
  return { company, role, project };
}

async function answer(env, company, project, ready, row) {
  const [tolerance, marks] = await Promise.all([
    toleranceOf(env, company.id),
    ready ? marksOf(env, company.id, project.id) : { ready: false, marks: [] },
  ]);
  return { project_id: project.id, ready, measure: measureView(row), tolerance, marks_ready: marks.ready, marks: marks.marks };
}

/** GET /company/projects/:id/measure */
export async function getProjectMeasure(env, { user, params }) {
  const { company, project } = await projectOf(env, user, params && params.id);
  const { ready, row } = await measureRowOf(env, company.id, project.id);
  return answer(env, company, project, ready, row);
}

/** PUT /company/projects/:id/measure */
export async function putProjectMeasure(env, { user, params, body }) {
  const byMarks = isPlainObject(body) && has(body, 'marks');
  if (!isPlainObject(body) || (!byMarks && !has(body, 'walls') && !has(body, 'demolition')))
    throw new ValidationError('marks 나 walls · demolition 가운데 하나는 보내 주세요');
  if (byMarks && (has(body, 'walls') || has(body, 'demolition')))
    throw new ValidationError('선(marks)을 보낼 때는 벽 · 철거를 따로 보내지 않습니다 — 선에서 셈합니다', { field: 'marks' });
  const patch = {};
  let marks = null;
  if (byMarks) {
    // 선에서 벽 · 철거를 셈해 같은 검사를 거친다 (견적 · 확인서 검사 · 지시서 · 플래너가 읽는 칸은 그대로)
    marks = cleanMarks(body.marks);
    patch.walls = cleanWalls(wallsOfMarks(marks));
    patch.demolition = cleanDemolition(demolitionOfMarks(marks, body.demolition_state, body.demolition_note));
  } else {
    if (has(body, 'walls')) patch.walls = cleanWalls(body.walls);
    if (has(body, 'demolition')) patch.demolition = cleanDemolition(body.demolition);
  }

  const { company, role, project } = await projectOf(env, user, params && params.id);
  if (!canVisit(project, { role, user_id: user.id }))
    throw new ForbiddenError('실측은 대표 · 실장이나 이 프로젝트의 담당자가 적습니다', 'not_allowed');
  if (project.status !== 'active') throw conflict('진행 중인 프로젝트만 실측을 적을 수 있습니다', 'not_active');

  if (marks) {
    const measure = await measureRowOf(env, company.id, project.id);
    if (!measure.ready) throw dbPending();
    if (!(await marksOf(env, company.id, project.id)).ready) throw marksPending();
    // 사진은 이 프로젝트의 실측 단계에 올린 것만 — 저장할 때 버킷 경로를 같이 적는다 (DB 0103 의 모양)
    const files = marks.some((m) => m.file) ? await liveStageFiles(env, company.id, project.id, MARK_STAGE) : [];
    const paths = new Map((files || []).map((f) => [f.id, f.path]));
    patch.marks = marks.map((m, i) => {
      if (m.file === null) return { file: null, path: null, lines: m.lines };
      if (!paths.has(m.file)) throw new ValidationError('실측 단계에 올린 사진이 아닙니다 — 사진을 다시 골라 주세요', { field: `marks.${i}.file` });
      return { file: m.file, path: paths.get(m.file), lines: m.lines };
    });
  }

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

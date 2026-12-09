/**
 * 프로젝트 출처 — 그 일이 어디서 들어왔나 (2026-12-07 대표님 「연출컷 상담 / 영업 제작 의뢰 색 구분」 — 정한 것 7).
 *
 *   'render'  연출컷으로 들어온 고객 상담 — 그 프로젝트에 이어진 상담(consultations.project_id), 또는 그 원래 상담
 *             (origin_consultation_id — 본사가 배정한 사본의 원본)에 연출컷(generation_id)이 있다
 *   'sales'   영업 사원의 제작 의뢰로 생긴 프로젝트 — production_requests.factory_project_id (받은 팩토리의 프로젝트)
 *   그 밖      값 없음 (Map 에 없다 — 전화 · 방문으로 업체가 직접 만든 프로젝트 등)
 *   둘 다이면 'sales' — 프로젝트 줄 자체가 제작 의뢰를 받으면서 생겼다 (production-requests/factory.js acceptInto).
 *
 * DB 칸은 없다 — 읽어서 셈만 한다. 화면에 싣는 것은 이 한 낱말뿐이다 (상담 내용 · 연출컷 id · 의뢰 id 는 싣지 않는다).
 * 싣는 곳: 프로젝트 목록 · 프로젝트 창(company-projects.js projectRow) · 「새로 생긴 일」 소식(company-inbox.js) · 알림함(push/inbox.js).
 *
 * 덧붙이는 값이다 — 표가 없거나 읽지 못하면 빈 것을 돌려준다 (던지지 않는다. 목록 · 알림함은 출처 없이 예전 그대로 나간다).
 * 한 번에 읽는다 — 프로젝트 수만큼 묻지 않는다 (id 는 ID_CHUNK 개씩 묶어 in.(…)).
 * 자기 업체 것만 — 상담 · 제작 의뢰는 그 업체(company_id · factory_company_id)의 줄만 읽는다.
 * 제작 의뢰를 받지 않는 업체(영업 사원 업체 — Manager 등급)는 받은 의뢰를 묻지 않는다 (factory false).
 */

import { selectMany } from './supabase.js';
import { isMissingRelation } from './work-order-data.js';

/** 출처 값 — 화면의 태그(연출컷 상담 · 영업 의뢰)와 짝 */
export const PROJECT_SOURCES = Object.freeze(['render', 'sales']);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);
/** in.(…) 한 번에 싣는 id 수 */
const ID_CHUNK = 100;
/** 한 번에 읽는 행 수 */
const ROW_LIMIT = '1000';

const uniqIds = (list) => [...new Set((Array.isArray(list) ? list : []).filter(isUuid))];
const inList = (ids) => `in.(${ids.join(',')})`;
function chunksOf(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) out.push(ids.slice(i, i + ID_CHUNK));
  return out;
}

/** 표 · 칸이 아직 없으면(DB 적용 전) 빈 목록 */
async function orEmpty(promise) {
  try {
    return (await promise) || [];
  } catch (e) {
    if (isMissingRelation(e)) return [];
    throw e;
  }
}

/** 묶음마다 읽어 한 목록으로 */
async function readChunks(ids, read) {
  const parts = await Promise.all(chunksOf(ids).map((part) => orEmpty(read(inList(part)))));
  return parts.flat();
}

/** 덧붙이는 값 — 실패하면 빈 것 (글 · id 는 적지 않는다) */
async function quiet(what, empty, fn) {
  try {
    return await fn();
  } catch (e) {
    console.error(`project source: ${what} failed —`, e && e.statusCode ? e.statusCode : 'error');
    return empty;
  }
}

/** 상담 id 들 가운데 연출컷(generation_id)이 있는 것 — Set(상담 id). 던질 수 있다 (부르는 쪽이 감싼다) */
async function withRender(env, consultationIds) {
  const ids = uniqIds(consultationIds);
  if (!ids.length) return new Set();
  const rows = await readChunks(ids, (inIds) =>
    selectMany(env, 'consultations', { id: inIds, select: 'id,generation_id', limit: ROW_LIMIT })
  );
  return new Set(rows.filter((r) => r && r.generation_id).map((r) => r.id));
}

/**
 * 프로젝트마다 출처 — Map(프로젝트 id → 'render' | 'sales'). 출처가 없는 프로젝트는 Map 에 없다.
 * @param {object} env
 * @param {{ companyId: string, projectIds: string[], factory?: boolean }} o
 *        projectIds = 그 업체의 프로젝트 id (부르는 쪽이 이미 그 업체 것으로 읽은 것)
 *        factory = 제작 의뢰를 받는 업체인가 (company-pipeline.js isFactory) — false 면 받은 의뢰를 읽지 않는다
 */
export async function projectSourcesOf(env, { companyId, projectIds, factory = true } = {}) {
  const ids = uniqIds(projectIds);
  if (!isUuid(companyId) || !ids.length) return new Map();
  return quiet('projects', new Map(), async () => {
    const co = `eq.${companyId}`;
    const [born, consults] = await Promise.all([
      // 받은 제작 의뢰로 생긴 프로젝트 — 이 업체가 받은 팩토리인 줄만
      factory
        ? readChunks(ids, (inIds) =>
            selectMany(env, 'production_requests', {
              factory_company_id: co,
              factory_project_id: inIds,
              select: 'factory_project_id',
              limit: ROW_LIMIT,
            })
          )
        : [],
      // 프로젝트에 이어진 상담 — 이 업체의 줄만 (돌려보낸 사본은 뺀다)
      readChunks(ids, (inIds) =>
        selectMany(env, 'consultations', {
          company_id: co,
          project_id: inIds,
          status: 'neq.returned',
          select: 'id,project_id,origin_consultation_id,generation_id',
          limit: ROW_LIMIT,
        })
      ),
    ]);
    const mine = new Set(ids);
    const out = new Map();
    const linked = consults.filter((c) => c && mine.has(c.project_id));
    const origins = await withRender(
      env,
      linked.filter((c) => !c.generation_id).map((c) => c.origin_consultation_id)
    );
    for (const c of linked) if (c.generation_id || origins.has(c.origin_consultation_id)) out.set(c.project_id, 'render');
    // 둘 다이면 제작 의뢰가 먼저 — 프로젝트 줄이 의뢰를 받으면서 생겼다
    for (const r of born) if (r && mine.has(r.factory_project_id)) out.set(r.factory_project_id, 'sales');
    return out;
  });
}

/**
 * 본사 상담(원래 상담) id 들 가운데 연출컷으로 들어온 것 — Set(상담 id). 「새 상담이 배정됐습니다」 소식이 쓴다
 * (배정 줄 consult_assignments.consultation_id 는 부르는 쪽이 자기 업체 것으로 읽었다).
 */
export async function renderConsultsOf(env, consultationIds) {
  return quiet('consults', new Set(), () => withRender(env, consultationIds));
}

/**
 * 연출컷으로 들어온 상담의 배정 — Map(배정 id → { source: 'render', company_id }). 알림함의 「새 상담」 알림(ref_id = 배정 id)이 쓴다.
 * companyIds = 내가 지금 구성원인 업체 — 그 업체가 받은 배정만 읽는다. company_id 는 알림 줄의 업체와 맞춰 보라고 같이 준다.
 */
export async function assignmentSourcesOf(env, { companyIds, assignmentIds } = {}) {
  const cos = uniqIds(companyIds);
  const ids = uniqIds(assignmentIds);
  if (!cos.length || !ids.length) return new Map();
  return quiet('assignments', new Map(), async () => {
    const rows = await readChunks(ids, (inIds) =>
      selectMany(env, 'consult_assignments', {
        id: inIds,
        company_id: inList(cos),
        select: 'id,company_id,consultation_id',
        limit: ROW_LIMIT,
      })
    );
    const mine = rows.filter((r) => r && cos.includes(r.company_id));
    const render = await withRender(env, mine.map((r) => r.consultation_id));
    return new Map(mine.filter((r) => render.has(r.consultation_id)).map((r) => [r.id, { source: 'render', company_id: r.company_id }]));
  });
}

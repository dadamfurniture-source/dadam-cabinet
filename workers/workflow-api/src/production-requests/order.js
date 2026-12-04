/**
 * 제작의뢰서 — GET /production-requests/:id/order (A4 인쇄 HTML).
 * (2026-12-04 대표님 「제작의뢰서 미리보기 만들어서 띄워줘」 → 시안 https://claude.ai/artifact/XFeECxn8XDrCSmAEuTri9u → 「제작 시작 누른 때로」)
 *
 * 누가 여나
 *   의뢰한 업체(Manager) 구성원 — 제 업체의 의뢰 (상태 상관없이)
 *   고른 팩토리 구성원 — 답 기다림(chosen) · 제작 대기(held) · 제작 요청 완료(accepted)
 *   그 밖은 있는지도 모르게 404. 새 등급 · 직책 문턱은 두지 않는다 (의뢰 화면을 볼 수 있는 사람이면 연다).
 *
 * 어느 설계 판으로 그리나 (대표님 「제작 시작 누른 때로」)
 *   제작 요청 완료(accepted) — 제작 시작을 누른 때(status_at — 끝난 의뢰는 지킴이가 이 칸을 못 바꾸게 막는다, DB 0088)까지 앱에 보낸
 *     동결본 가운데 마지막 판. 그 뒤에 다시 보낸 판은 쓰지 않는다 → 늘 같은 판.
 *   그 전 — 지금의 마지막 동결본으로 「미리보기」.
 *   설계 = 의뢰에 이어진 앱 설계, 없으면 그 플래너 설계를 앱에 보낸 설계 (createRequest 와 같은 잇기). 앱에 보낸 적이 없으면 사양 칸은 「앱으로 보낸 설계 없음」.
 *
 * 고객 정보 (제작 시작 뒤 팩토리에 고객 정보 — stage.js factoryExtrasOf 와 같은 값)
 *   제작 시작 전: 현장은 시/도 · 시/군/구만, 고객 이름 · 연락처 · 상세 주소 · 현장 사진은 싣지 않는다 (제목에도 고객 이름이 든 프로젝트 이름 대신 품목).
 *   제작 시작 뒤: 고객 이름 · 연락처 · 현장 주소 · 설치일 · 현장 사진 수.
 * 금액은 싣지 않는다.
 */

import { NotFoundError, selectMany, selectOne } from '../supabase.js';
import { isUuid, itemLabel, loadRequest, myCompanyOf, regionOf, companiesById } from './common.js';
import { factoryExtrasOf } from './stage.js';
import { requestDeposit } from './manager.js';
import { PLANNER_SOURCE } from '../planner-handoff.js';
import { designMeasureOf, measureMismatches, toleranceOf } from '../company-project-measure.js';
import { visitsOf } from '../company-project-visits.js';
import { collectRenders } from '../work-order-data.js';
import { createSignedUrls, RENDERS_BUCKET, SIGNED_URL_TTL_SEC } from '../storage.js';
import { sitePhotosOf } from '../work/job-sheet.js';
import { renderMakeOrder } from '../templates/make-order.js';

/** 팩토리가 여는 상태 */
export const FACTORY_ORDER_STATES = Object.freeze(['chosen', 'held', 'accepted']);
const SNAP_COLUMNS = 'id,design_id,rev,content_hash,design_title,design_payload,bom_payload,cut_plan_payload,created_at';

const STAMP = Object.freeze({ chosen: '팩토리 답 기다림', held: '제작 대기', accepted: '제작 요청 완료' });

const compact = (iso) => {
  const d = new Date(iso || Date.now());
  const kst = new Date(d.getTime() + 9 * 3600 * 1000);
  return kst.toISOString().slice(0, 10).replace(/-/g, '');
};

/** 문서 번호 — MR-의뢰 날짜-의뢰 id 앞 4자-r설계 판 */
export function makeOrderNo(req, rev) {
  return `MR-${compact(req.created_at)}-${String(req.id).slice(0, 4).toUpperCase()}${rev ? `-r${rev}` : ''}`;
}

/** 여는 사람 → 'manager' | 'factory'. 아니면 404 */
export async function viewerOf(env, user, req) {
  const { company } = await myCompanyOf(env, user);
  if (company.id === req.company_id) return 'manager';
  if (company.id === req.factory_company_id && FACTORY_ORDER_STATES.includes(req.status)) return 'factory';
  throw new NotFoundError('제작 의뢰를 찾을 수 없습니다');
}

/** 의뢰의 앱 설계 — 이어진 설계, 없으면 그 플래너 설계를 앱에 보낸 설계 */
export async function orderDesignOf(env, req) {
  const cols = 'id,company_id,project_id,source,source_ref,title';
  if (isUuid(req.design_id)) {
    const d = await selectOne(env, 'designs', { id: `eq.${req.design_id}`, company_id: `eq.${req.company_id}`, select: cols });
    if (d) return d;
  }
  if (req.draft_id) {
    return (
      (await selectOne(env, 'designs', {
        company_id: `eq.${req.company_id}`,
        source: `eq.${PLANNER_SOURCE}`,
        source_ref: `eq.${req.draft_id}`,
        select: cols,
      })) || null
    );
  }
  return null;
}

/**
 * 그릴 동결본 — 제작 요청 완료면 제작 시작 때(status_at)까지의 마지막 판, 그 전이면 지금의 마지막 판. 없으면 null
 */
export async function orderSnapshotOf(env, design, req) {
  if (!design) return null;
  const q = { design_id: `eq.${design.id}`, select: SNAP_COLUMNS, order: 'rev.desc', limit: '1' };
  if (req.status === 'accepted' && req.status_at) q.created_at = `lte.${req.status_at}`;
  const rows = (await selectMany(env, 'design_snapshots', q)) || [];
  return rows[0] || null;
}

const soft = async (job, what, empty = null) => {
  try {
    return await job;
  } catch (e) {
    console.warn(`[make-order] ${what}:`, e && e.message);
    return empty;
  }
};

/**
 * 제작의뢰서에 그릴 값 (금액 없음). 고객 정보를 가리는 것은 여기서 한다.
 * @returns {Promise<{view:object, renderPaths:string[]}>}
 */
export async function makeOrderView(env, { req, viewer }) {
  const started = req.status === 'accepted';
  const design = await orderDesignOf(env, req);
  const snapshot = await orderSnapshotOf(env, design, req);
  const projectId = (isUuid(req.project_id) && req.project_id) || (design && isUuid(design.project_id) && design.project_id) || null;
  const companies = await companiesById(env, [req.company_id, req.factory_company_id].filter(isUuid));
  const manager = companies.get(req.company_id) || null;
  const factory = req.factory_company_id ? companies.get(req.factory_company_id) || null : null;

  const [measure, tolerance, visits, deposit, extras, project] = await Promise.all([
    design ? designMeasureOf(env, { company_id: req.company_id, project_id: projectId }) : { ready: false, measure: null },
    toleranceOf(env, req.company_id),
    projectId ? soft(visitsOf(env, req.company_id, { projectId }), '실측 일정 읽기 실패') : null,
    req.status === 'held' ? soft(requestDeposit(env, req), '계약금 읽기 실패') : null,
    started && req.factory_company_id
      ? soft(factoryExtrasOf(env, { companyId: req.factory_company_id, reqs: [req], canAct: false, userId: null }), '고객 읽기 실패', new Map())
      : new Map(),
    started && projectId ? soft(selectOne(env, 'projects', { id: `eq.${projectId}`, company_id: `eq.${req.company_id}`, select: 'id,title' }), '프로젝트 읽기 실패') : null,
  ]);
  const visit = visits && visits.byProject ? visits.byProject.get(projectId) : null;
  const extra = extras && extras.get ? extras.get(req.id) || null : null;

  // 그림 — 확인서와 같은 플래너 입체도 (그 판과 같이 온 것만)
  let isoRenders = [];
  if (snapshot) {
    const items = snapshot.design_payload && Array.isArray(snapshot.design_payload.items) ? snapshot.design_payload.items : [];
    isoRenders = await soft(collectRenders(env, design.id, items, 'iso', { contentHash: snapshot.content_hash || null }), '입체도 읽기 실패', []);
  }
  // 현장 사진 — 제작 시작 뒤에만 수. 팩토리에게는 작업자와 같은 차례(고객이 올린 사진 빼고)
  const sitePhoto = started && design ? ((await soft(sitePhotosOf(env, { design, worker: viewer === 'factory' }), '현장 사진 읽기 실패', [])) || []).length : null;

  const item = itemLabel(req.item) || '';
  const region = regionOf(req);
  const title = started && project && project.title ? project.title : [item, snapshot && snapshot.design_title].filter(Boolean).join(' · ') || '제작 의뢰';
  const customer = started && extra && extra.customer ? extra.customer : null;
  const view = {
    preview: !started,
    started,
    status: req.status,
    stamp: STAMP[req.status] ? (req.status === 'held' && deposit ? `${STAMP.held} · ${deposit.paid ? '계약금 완료' : '계약금 전'}` : STAMP[req.status]) : req.status,
    docNo: makeOrderNo(req, snapshot && snapshot.rev),
    title,
    heldAt: req.status === 'held' ? req.status_at : null,
    startedAt: started ? req.status_at : null,
    managerName: manager ? manager.name : null,
    factoryName: factory ? factory.name : null,
    wantedDate: req.wanted_done_date || null,
    deposit: started ? true : deposit ? deposit.paid : null,
    site: started && customer && customer.address ? [region, customer.address].filter(Boolean).join(' · ') : region || null,
    elevator: visit && (visit.has_elevator === true || visit.has_elevator === false) ? visit.has_elevator : null,
    customer: customer ? { name: customer.name || null, phone: customer.phone || null } : null,
    installAt: started && extra && extra.install ? extra.install.scheduled_at : null,
    note: req.note || null,
    snapshot,
    measure: measure.measure,
    mismatches: snapshot && measure.measure ? measureMismatches(snapshot.design_payload, measure.measure, tolerance) : [],
    tolerance,
    isoRenders,
    sitePhoto,
  };
  return { view, renderPaths: isoRenders.map((r) => r && r.path).filter((p) => typeof p === 'string' && p) };
}

/** GET /production-requests/:id/order — 인쇄 HTML */
export async function printMakeOrder(env, { user, params }) {
  const req = await loadRequest(env, params.id);
  const viewer = await viewerOf(env, user, req);
  const { view, renderPaths } = await makeOrderView(env, { req, viewer });
  const renderUrls = renderPaths.length
    ? await soft(createSignedUrls(env, RENDERS_BUCKET, renderPaths, SIGNED_URL_TTL_SEC), '그림 서명 주소 실패', new Map())
    : new Map();
  return renderMakeOrder(view, { toolbar: true, renderUrls });
}

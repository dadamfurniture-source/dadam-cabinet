/**
 * 설치일이 바뀌면 열린 제작 의뢰의 설치일도 — 제작 시작 전이면 고른 팩토리에 다시 묻는다 (DB 0104).
 *
 *   2026-12-08 대표님: 「설치일에 따라 팩토리 상황에 대한 제작의뢰 승인 여부 달라질 수 있으니 제작의뢰 전 설치일 확정 해야할 듯.」
 *   답 (질문 창): 「의뢰 창에서 필수」(1단계 — manager.js parseRequest) · 「제작 시작 전이면 다시 답」(여기 — 2단계).
 *
 *   설계의 설치 일정(installation)을 새로 넣거나 옮기면(worker.js afterInstallSet · handleUpdateSchedule) 그 설계의
 *   받기 · 거두기 전 의뢰마다:
 *     · 제작 대기(held)   → 설치일을 바꾸며 답 기다림(chosen)으로, 그 팩토리 추천 줄은 미리 받은 답을 비우고 기한을 새로 24시간
 *     · 답 기다림(chosen) → 설치일을 바꾸고 기한을 새로 24시간
 *       → 팩토리 대표 · 실장에게 「설치일 바뀜 — 다시 답」 알림. 못 받음 · 답 없음이면 지금처럼 본사로 돌아간다.
 *     · 그 밖(본사 차례 · 추천 도착 · 못 받음 · 답 없음) → 설치일만 (본사 · 다음 팩토리가 새 날을 본다)
 *   제작 시작(accepted) 뒤에는 바꾸지 않는다 — 지금처럼 팩토리에 알림만 (worker.js production_install).
 *   설치 일정을 지우기(취소)만 했으면 건드리지 않는다.
 *
 * DB 0104 전이면 아무것도 하지 않는다 (지킴이가 설치일을 막는다). 던지지 않는다 — 일정은 이미 저장돼 있다.
 */

import { selectMany, selectOne, updateBy } from '../supabase.js';
import { isMissingRelation } from '../work-order-data.js';
import { DRAFT_ID_RE } from '../planner-drafts.js';
import { logProject } from '../project-log.js';
import { REC_COLUMNS, REQUEST_COLUMNS, later, notifyActors } from './common.js';

const KST_MS = 9 * 3600 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 일정 시각 → 한국 날짜 'YYYY-MM-DD' (manager.js 와 같다) */
export const kstDayOf = (at) => {
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? new Date(ms + KST_MS).toISOString().slice(0, 10) : null;
};

/** 다시 묻는 상태 — 팩토리를 골랐고 아직 제작 시작 전 */
export const REASK_STATES = Object.freeze(['chosen', 'held']);
/** 설치일만 따라 바꾸는 상태 — 받기 · 거두기 전 나머지 */
export const FOLLOW_STATES = Object.freeze(['submitted', 'recommending', 'recommended', 'declined', 'expired']);

/** DB 0104 적용 뒤인가 — 설치일 바뀐 때 칸이 있다 */
export async function reaskReady(env) {
  try {
    await selectMany(env, 'production_requests', { select: 'id,install_changed_at', limit: '1' });
    return true;
  } catch (e) {
    if (isMissingRelation(e)) return false;
    throw e;
  }
}

/** 그 설계로 낸 받기 · 거두기 전 의뢰 — 앱 설계(design_id) 또는 플래너 설계(draft_id = 설계의 source_ref) */
async function openRequestsOf(env, design) {
  const or = [`design_id.eq.${design.id}`];
  if (design.source === 'planner-lite' && DRAFT_ID_RE.test(String(design.source_ref || '')))
    or.push(`draft_id.eq.${design.source_ref}`);
  return (
    (await selectMany(env, 'production_requests', {
      or: `(${or.join(',')})`,
      company_id: `eq.${design.company_id}`,
      status: `in.(${[...REASK_STATES, ...FOLLOW_STATES].join(',')})`,
      select: REQUEST_COLUMNS,
      order: 'created_at.desc',
    })) || []
  );
}

/** 고른 팩토리의 추천 줄 (그 차례) */
async function chosenRecOf(env, req) {
  const rows =
    (await selectMany(env, 'production_recommendations', {
      request_id: `eq.${req.id}`,
      company_id: `eq.${req.factory_company_id}`,
      round: `eq.${req.round}`,
      chosen: 'eq.true',
      select: REC_COLUMNS,
      limit: '1',
    })) || [];
  return rows[0] || null;
}

/**
 * 의뢰 하나 — 상태에 맞게 설치일을 바꾸고 (다시 묻기면) 추천 줄을 새로 · 팩토리에 알림.
 * @returns {Promise<'reasked'|'followed'|'same'|'lost'>} lost = 그사이 상태가 바뀌어 잠금에 졌다
 */
async function syncOne(env, ctx, req, day) {
  if (req.wanted_done_date === day) return 'same';
  const reask = REASK_STATES.includes(req.status);
  const patch = { wanted_done_date: day };
  if (req.status === 'held') patch.status = 'chosen';
  const locked = await updateBy(
    env,
    'production_requests',
    { id: `eq.${req.id}`, status: `eq.${req.status}`, round: `eq.${req.round}`, select: 'id,install_changed_at' },
    patch
  );
  if (!locked || !locked.length) return 'lost';
  if (!reask) return 'followed';
  const rec = await chosenRecOf(env, req);
  if (rec) {
    // 지킴이가 고른 때 · 기한을 지금 · 지금 + 24시간으로 찍는다 (보낸 기한 값은 쓰지 않는다)
    const refreshed = await updateBy(
      env,
      'production_recommendations',
      { id: `eq.${rec.id}`, select: REC_COLUMNS },
      { expires_at: new Date().toISOString(), response: null, responded_by: null, reason: null }
    );
    const now = (refreshed && refreshed[0]) || rec;
    await later(
      ctx,
      notifyActors(env, {
        companyId: req.factory_company_id,
        kind: 'production_offered',
        params: { item: req.item, reask: true },
        refId: rec.id,
        dedupeSuffix: `reask:${now.chosen_at || locked[0].install_changed_at || day}`,
      })
    );
  }
  await logProject(env, ctx, {
    companyId: req.company_id,
    projectId: req.project_id,
    actor: { kind: 'system' },
    type: 'request_reasked',
    from: req.status,
    to: 'chosen',
    subject: { type: 'request', id: req.id },
  });
  return 'reasked';
}

/** 설계 번호로 — 설계를 읽어 맞춘다 (worker.js 일정 길). 던지지 않는다 */
export async function syncInstallOfDesign(env, ctx, designId, at) {
  try {
    const design = await selectOne(env, 'designs', {
      id: `eq.${designId}`,
      select: 'id,company_id,source,source_ref',
    });
    if (!design) return { reasked: 0, followed: 0, skipped: 'design' };
    return await syncInstallToRequests(env, ctx, { design, at });
  } catch (e) {
    console.error('[production] 설치일 맞추기 실패:', e && e.statusCode ? e.statusCode : 'error');
    return { reasked: 0, followed: 0, skipped: 'error' };
  }
}

/**
 * 설치 일정이 정해지거나 옮겨진 뒤 — 그 설계의 열린 의뢰 설치일 맞추기 (던지지 않는다).
 * @param {{ design: { id, company_id, source?, source_ref? }, at: string }} p  at = 설치 일정 scheduled_at
 * @returns {Promise<{ reasked: number, followed: number, skipped?: string }>}
 */
export async function syncInstallToRequests(env, ctx, { design, at }) {
  const out = { reasked: 0, followed: 0 };
  const day = kstDayOf(at);
  if (!design || !design.id || !design.company_id || !day || !DATE_RE.test(day)) return { ...out, skipped: 'input' };
  try {
    if (!(await reaskReady(env))) return { ...out, skipped: 'db' };
    for (const req of await openRequestsOf(env, design)) {
      const r = await syncOne(env, ctx, req, day);
      if (r === 'reasked') out.reasked += 1;
      else if (r === 'followed') out.followed += 1;
    }
  } catch (e) {
    console.error('[production] 설치일 맞추기 실패:', e && e.statusCode ? e.statusCode : 'error');
    return { ...out, skipped: 'error' };
  }
  return out;
}

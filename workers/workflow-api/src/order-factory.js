/**
 * 제작 의뢰를 받은 팩토리가 이끄는 영업 사원 수주 — 수주 창은 읽기만 (2026-12-05 리허설 F30 · 계획 3차
 * 「팩토리가 설치까지 하므로 영업 사원에게는 생산 · 설치 단추 없음 · 읽기만」).
 *
 *   factoryLeadOf(env, order) → { request_id, name, work_stage } | null
 *     받은(accepted) 제작 의뢰 가운데 그 수주로 이어지는 것 (production-requests/stage.js managerOrdersOf 의 짝짓기 그대로).
 *     DB 0097 전(진행 단계 칸 없음)이면 null — 예전 그대로 영업 사원이 단추로 옮긴다.
 *   assertNotFactoryLed(env, order, to)
 *     팩토리가 이끄는 수주의 상태는 영업 사원이 바꾸지 못한다 — 409 factory_led.
 *     단 하나, 팩토리가 설치를 마친 뒤(설치 완료 · 완료 보고)의 「완료」는 된다: 잔금이 남아 「설치 중」에 멈춘 수주를
 *     잔금을 받은 뒤 영업 사원이 끝낸다 (order-balance.js — 2026-12-07 D2).
 */
import { ConflictError, selectMany, selectOne } from './supabase.js';
import { isMissingRelation } from './work-order-data.js';
import { REQUEST_COLUMNS, STAGE_COLUMNS } from './production-requests/common.js';
import { managerOrdersOf } from './production-requests/stage.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 팩토리가 설치를 마친 단계 — 이 뒤로는 영업 사원이 「완료」를 할 수 있다 */
export const FACTORY_DONE_STAGES = ['installed', 'done'];

export async function factoryLeadOf(env, order) {
  if (!order || !UUID_RE.test(String(order.company_id || ''))) return null;
  let reqs;
  try {
    reqs = (await selectMany(env, 'production_requests', {
      company_id: `eq.${order.company_id}`,
      status: 'eq.accepted',
      select: `${REQUEST_COLUMNS},${STAGE_COLUMNS}`,
      order: 'created_at.desc',
      limit: '100',
    })) || [];
  } catch (e) {
    if (isMissingRelation(e)) return null; // 0088 · 0097 전
    // 못 읽으면 막지 않는다 — 예전 그대로 영업 사원이 옮긴다 (수주 창이 멈추지 않게)
    console.warn('[order-factory] 의뢰 읽기 실패:', e && (e.code || e.statusCode) ? e.code || e.statusCode : 'error');
    return null;
  }
  if (!reqs.length) return null;
  const orders = await managerOrdersOf(env, reqs).catch(() => new Map());
  const req = reqs.find((r) => orders.get(r.id) && orders.get(r.id).id === order.id);
  if (!req || req.work_stage === undefined) return null;
  let name = null;
  if (UUID_RE.test(String(req.factory_company_id || ''))) {
    const c = await selectOne(env, 'companies', { id: `eq.${req.factory_company_id}`, select: 'name' }).catch(() => null);
    name = (c && typeof c.name === 'string' && c.name.trim()) || null;
  }
  return { request_id: req.id, name, work_stage: req.work_stage || null };
}

export function factoryLedError(lead) {
  const who = (lead && lead.name) || '받은 팩토리';
  const e = new ConflictError(`${who}가 제작 · 설치 단계를 옮깁니다 — 수주 상태는 바꿀 수 없습니다`, { request_id: lead && lead.request_id });
  e.code = 'factory_led';
  return e;
}

/** 상태 바꾸기 전에 — 팩토리가 이끄는 수주면 409 factory_led (설치를 마친 뒤의 「완료」만 된다) */
export async function assertNotFactoryLed(env, order, to) {
  const lead = await factoryLeadOf(env, order);
  if (!lead) return null;
  if (to === 'completed' && FACTORY_DONE_STAGES.includes(lead.work_stage)) return lead;
  throw factoryLedError(lead);
}

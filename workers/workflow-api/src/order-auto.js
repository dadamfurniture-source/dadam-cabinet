/**
 * 일어난 일로 수주 상태를 저절로 넘긴다 (2026-12-08 대표님 「상태 = 일어난 일로 자동 —
 * 계약금 받음 → 생산 중 · 설치 날 → 설치 중 · 설치 완료 보고 + 잔금 → 완료」).
 *
 *   계약금 받음 → 생산 중           src/deposit-produce.js (그대로)
 *   설치 날 → 설치 중              runInstallDayMove — 1분 cron 이 10분마다
 *   설치 완료 보고 + 잔금 받음 → 완료  completeIfDone — 완료 보고 저장 · 수금 저장 뒤 (같은 요청 안에서)
 *
 * 설치 날 (runInstallDayMove)
 *   생산 중(in_production)인 수주의 설계에 취소하지 않은 설치 일정이 있고 그 날(KST)이 오늘이거나 지났으면 「설치 중」으로.
 *   받은 팩토리가 이끄는 영업 사원 수주(order-factory.js factoryLeadOf)는 옮기지 않는다 — 팩토리 단계가 옮긴다 (2026-12-05 리허설 F30).
 *   승인을 기다리는 요청이 있는 수주도 그대로 (손으로 옮길 때와 같은 검사 · 같은 기록).
 *
 * 완료 (completeIfDone)
 *   생산 중 · 설치 중인 수주에 설치를 마친 일이 있고 — 설치 완료 보고(order_reports install_done) 또는 받은 팩토리의 설치 완료 단계 —
 *   남은 돈이 없으면(order-balance.js balanceDueOf — 계약금액이 0 이면 묻지 않는다) 「완료」로.
 *   설치는 마쳤는데 돈이 남았으면 「설치 중」까지만 옮기고 남은 돈만큼 잔금 일정을 넣는다 (2026-12-07 리허설 D1 · D2 와 같은 길).
 *
 * 무엇이 실패해도 던지지 않는다 — 보고 · 수금은 이미 저장됐다. 못 옮긴 수주는 수주 창의 「상태 고치기」로 옮기면 된다.
 * 하지 않는 것: 온라인 결제(payments-api)가 적은 잔금은 이 워커를 지나지 않아 그 자리에서 옮기지 않는다 · 되돌리지 않는다.
 * 일지에는 payload.by — 'install_day'(설치 날이 되어) · 'done'(완료 보고 · 잔금이 모두 끝나).
 */
import { selectOne, selectMany } from './supabase.js';
import { isMissingRelation } from './work-order-data.js';
import { balanceDueOf, ensureBalanceSchedule, kstDayOf } from './order-balance.js';
import { applyStatusChange, assertDepositFor, assertNoPendingEvent, planStatusChange, statusPatch } from './order-events.js';
import { FACTORY_DONE_STAGES, factoryLeadOf } from './order-factory.js';
import { logAt } from './project-log.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER_COLUMNS = 'id,status,company_id,project_id,design_id,order_no,contract_amount,received_amount,delivered_at,completed_at';
const ROW_LIMIT = '500';
/** 설치 날 옮기기는 10분마다 (분 % 10 === 3 — 5분마다 도는 다른 일과 겹치지 않게) */
export const isInstallMoveTime = (ms) => new Date(ms).getUTCMinutes() % 10 === 3;

const warn = (what, e) => console.warn(`[order-auto] ${what}:`, e && (e.code || e.statusCode || e.message) ? e.code || e.statusCode || e.message : 'error');

/** 수주를 to 로 (손으로 옮길 때와 같은 검사 · 같은 기록) → true 옮겼다. 던진다 */
async function move(env, ctx, order, to, user, by) {
  await assertNoPendingEvent(env, order.id);
  await assertDepositFor(env, order, to);
  const actor = user && user.id ? user : { id: null };
  const plan = await planStatusChange(env, { order, user: actor, to, reason: null });
  if (plan.pending) return false;
  await applyStatusChange(env, { order, user: actor, plan, patch: statusPatch(order, to) });
  await logAt(
    env,
    ctx,
    { order: order.id },
    {
      actor: actor.id ? { id: actor.id } : { kind: 'system' },
      type: 'order_status',
      subject: { type: 'order', id: order.id },
      from: plan.from,
      to: plan.to,
      payload: { kind: plan.kind, by },
    }
  );
  return true;
}

/** 그 수주에 설치 완료 보고가 있나 (표가 없으면 없다) */
async function installReported(env, orderId) {
  try {
    return !!(await selectOne(env, 'order_reports', { order_id: `eq.${orderId}`, kind: 'eq.install_done', select: 'id' }));
  } catch (e) {
    if (isMissingRelation(e)) return false;
    throw e;
  }
}

/**
 * 완료 보고 · 수금 저장 뒤 — 설치를 마쳤고 남은 돈이 없으면 「완료」, 돈이 남았으면 「설치 중」까지.
 * → 'completed' | 'delivered' | null(그대로). 던지지 않는다.
 */
export async function completeIfDone(env, ctx, { orderId, user = null }) {
  try {
    if (!UUID_RE.test(String(orderId || ''))) return null;
    const order = await selectOne(env, 'orders', { id: `eq.${orderId}`, select: ORDER_COLUMNS });
    if (!order || !['in_production', 'delivered'].includes(order.status)) return null;
    const lead = await factoryLeadOf(env, order);
    const installed = lead ? FACTORY_DONE_STAGES.includes(lead.work_stage) : await installReported(env, order.id);
    if (!installed) return null;
    const b = await balanceDueOf(env, order.id);
    if (b.remaining > 0) {
      await ensureBalanceSchedule(env, order.id, b, user);
      // 받은 팩토리가 이끄는 수주는 팩토리 단계가 「설치 중」으로 옮긴다 (production-requests/stage.js)
      if (lead || order.status !== 'in_production') return null;
      return (await move(env, ctx, order, 'delivered', user, 'done')) ? 'delivered' : null;
    }
    return (await move(env, ctx, order, 'completed', user, 'done')) ? 'completed' : null;
  } catch (e) {
    warn('완료로 못 옮김', e);
    return null;
  }
}

/**
 * 설치 날이 된 생산 중 수주를 「설치 중」으로 → { moved, skipped }. 던지지 않는다.
 * 설치 일정은 지난 60일 ~ 오늘(KST) 것만 본다 — 오래 묵은 수주를 한꺼번에 옮기지 않는다.
 */
export async function runInstallDayMove(env, { nowMs = Date.now(), ctx = null } = {}) {
  const out = { moved: 0, skipped: 0 };
  try {
    const today = kstDayOf(new Date(nowMs).toISOString());
    const endMs = Date.parse(`${today}T00:00:00+09:00`) + 24 * 3600 * 1000; // 오늘(KST)의 끝
    const fromIso = new Date(endMs - 61 * 24 * 3600 * 1000).toISOString();
    let schedules;
    try {
      schedules =
        (await selectMany(env, 'design_schedules', {
          type: 'eq.installation',
          status: 'neq.cancelled',
          scheduled_at: `lt.${new Date(endMs).toISOString()}`,
          select: 'design_id,scheduled_at',
          order: 'scheduled_at.desc',
          limit: ROW_LIMIT,
        })) || [];
    } catch (e) {
      if (isMissingRelation(e)) return out;
      throw e;
    }
    const designIds = [
      ...new Set(schedules.filter((s) => String(s.scheduled_at || '') >= fromIso || Date.parse(s.scheduled_at) >= Date.parse(fromIso)).map((s) => s.design_id).filter((id) => UUID_RE.test(String(id || '')))),
    ];
    if (!designIds.length) return out;
    const orders =
      (await selectMany(env, 'orders', {
        design_id: `in.(${designIds.join(',')})`,
        status: 'eq.in_production',
        select: ORDER_COLUMNS,
        limit: ROW_LIMIT,
      })) || [];
    for (const order of orders) {
      try {
        // 그 설계의 가장 늦은 설치 일정이 아직 앞날이면 그대로 (일정을 뒤로 미룬 수주)
        const latest = await selectOne(env, 'design_schedules', {
          design_id: `eq.${order.design_id}`,
          type: 'eq.installation',
          status: 'neq.cancelled',
          select: 'scheduled_at',
          order: 'scheduled_at.desc',
        });
        if (!latest || !(Date.parse(latest.scheduled_at) < endMs)) {
          out.skipped += 1;
          continue;
        }
        if (await factoryLeadOf(env, order)) {
          out.skipped += 1;
          continue;
        }
        if (await move(env, ctx, order, 'delivered', null, 'install_day')) out.moved += 1;
        else out.skipped += 1;
      } catch (e) {
        out.skipped += 1;
        warn('설치 중으로 못 옮김', e);
      }
    }
  } catch (e) {
    warn('설치 날 훑기 실패', e);
  }
  return out;
}

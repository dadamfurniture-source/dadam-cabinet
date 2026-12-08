/**
 * 잔금이 남은 수주는 완료로 바꾸지 않는다 · 남은 돈만큼 잔금 일정을 저절로 만든다
 * (2026-12-04 · 12-07 대표님 — 5차 리허설 결과 D1 「완료로 바꿀 때 남은 돈만큼 잔금 일정을 저절로」 · D2 「잔금이 남았으면 완료로 안 바뀜」,
 *  12-05 길 B F29 — 팩토리 「설치 완료」가 잔금 221만 원이 남은 영업 사원 수주를 저절로 「완료」로 바꿨다).
 *
 *   남은 돈 = 계약금액 − 받은 돈 (수금 일정이 있으면 받은 날이 적힌 줄의 합, 없으면 수주의 수금액 칸)
 *   일정 없는 돈 = 남은 돈 − 아직 안 받은 일정 줄의 합 → 0 보다 크면 그만큼 잔금 줄(받기로 한 날 = 설치일, 없으면 오늘)을 넣는다
 *   계약금액이 없거나(0) 다 받았으면 막지 않는다.
 *   수금 일정이 하나도 없는데 수금액 칸에 받은 돈이 있는 옛 수주는 일정을 만들지 않고 막기만 한다 — 잔금 줄 하나만 넣으면
 *   수금액이 그 줄(받은 날)의 합으로 맞춰지며(payments.js syncReceived) 앞서 받은 돈이 사라진다. 받은 날을 모르는 줄을 지어내지 않는다.
 *
 * 막는 곳: 수주 창 「상태 바꾸기」(orders.js updateOrder) · 받은 팩토리의 단계 맞추기(production-requests/stage.js syncManagerOrder —
 *   완료 대신 「설치 중」까지만). 설치일 전 완료는 막지 않는다 (대표님이 정하지 않았다).
 */
import { selectOne, selectMany, insertOne, ConflictError } from './supabase.js';
import { isMissingRelation } from './work-order-data.js';

const KST_MS = 9 * 3600 * 1000;
const kstToday = (nowMs = Date.now()) => new Date(nowMs + KST_MS).toISOString().slice(0, 10);
const won = (n) => Number(n || 0).toLocaleString('ko-KR');
const sum = (rows) => rows.reduce((s, p) => s + (Number(p.amount) || 0), 0);

/** 남은 돈 (순수) — { contract, received, remaining, unscheduled } */
export function balanceOfRows(order, payments) {
  const rows = Array.isArray(payments) ? payments : [];
  const contract = Math.max(0, Number(order && order.contract_amount) || 0);
  const received = rows.length ? sum(rows.filter((p) => p.paid_on)) : Math.max(0, Number(order && order.received_amount) || 0);
  const remaining = Math.max(0, contract - received);
  const scheduled = sum(rows.filter((p) => !p.paid_on));
  const legacy = !rows.length && received > 0;
  return { contract, received, remaining, unscheduled: legacy ? 0 : Math.max(0, remaining - scheduled), legacy };
}

/** 수주 하나의 남은 돈 — 수금 표가 아직 없으면(옛 DB) 수주 칸으로 */
export async function balanceDueOf(env, orderId) {
  const order = await selectOne(env, 'orders', { id: `eq.${orderId}`, select: 'id,contract_amount,received_amount' });
  if (!order) return balanceOfRows(null, []);
  let rows = [];
  try {
    rows = (await selectMany(env, 'order_payments', { order_id: `eq.${orderId}`, select: 'stage,amount,paid_on', limit: '100' })) || [];
  } catch (e) {
    if (!isMissingRelation(e)) throw e;
  }
  return balanceOfRows(order, rows);
}

/** 시각 → KST 날짜 'YYYY-MM-DD' (순수). 못 읽으면 null */
export function kstDayOf(at) {
  const ms = typeof at === 'string' && at ? Date.parse(at) : NaN;
  return Number.isFinite(ms) ? kstToday(ms) : null;
}

/**
 * 그 수주 설계의 설치일 (KST 날짜) — 취소하지 않은 설치 일정 가운데 가장 늦은 것. 없거나 못 읽으면 null.
 * 저절로 만든 잔금 줄의 받기로 한 날 기본값 (2026-12-08 대표님 — 6차 리허설 「기본값은 설치일, 따로 고칠 수 있게」)
 */
export async function installDayOfOrder(env, orderId) {
  try {
    const order = await selectOne(env, 'orders', { id: `eq.${orderId}`, select: 'id,design_id' });
    if (!order || !order.design_id) return null;
    const rows =
      (await selectMany(env, 'design_schedules', {
        design_id: `eq.${order.design_id}`,
        type: 'eq.installation',
        status: 'neq.cancelled',
        select: 'scheduled_at',
        order: 'scheduled_at.desc',
        limit: '1',
      })) || [];
    return rows.length ? kstDayOf(rows[0].scheduled_at) : null;
  } catch (e) {
    if (!isMissingRelation(e)) console.warn('[order-balance] 설치일 읽기 실패:', e && (e.code || e.message));
    return null;
  }
}

/**
 * 일정 없는 남은 돈만큼 잔금 줄을 넣는다 (서비스 키 — 팩토리 사람이 맞출 때도). 넣었으면 그 금액, 아니면 0.
 * 받기로 한 날 = 설치일, 설치 일정이 없으면 오늘. 영업 사원은 수금 칸에서 날짜를 고칠 수 있다 (payments.js PATCH)
 */
export async function ensureBalanceSchedule(env, orderId, balance, user, nowMs = Date.now()) {
  const amount = balance && balance.unscheduled > 0 ? Math.round(balance.unscheduled) : 0;
  if (!amount) return 0;
  const due = (await installDayOfOrder(env, orderId)) || kstToday(nowMs);
  try {
    await insertOne(env, 'order_payments', {
      order_id: orderId,
      stage: 'balance',
      amount,
      due_on: due,
      memo: '완료 전 남은 돈 — 저절로 만든 잔금 일정',
      created_by: (user && user.id) || null,
    });
  } catch (e) {
    if (isMissingRelation(e)) return 0;
    throw e;
  }
  return amount;
}

export function balanceDueError(remaining, { legacy = false } = {}) {
  const e = new ConflictError(
    legacy
      ? `잔금 ${won(remaining)}원이 남아 완료로 바꾸지 않았습니다 — 수금 일정에 받은 돈과 잔금을 적은 뒤 완료로 바꿔 주세요`
      : `잔금 ${won(remaining)}원이 남아 완료로 바꾸지 않았습니다 — 수금 일정에 잔금을 넣어 두었습니다. 받은 날을 적은 뒤 완료로 바꿔 주세요`,
    { remaining },
  );
  e.code = 'balance_due';
  return e;
}

/** 완료로 옮기기 전에 — 잔금이 남았으면 잔금 일정을 만들고 409 balance_due */
export async function assertBalanceFor(env, order, to, user) {
  if (to !== 'completed' || !order || !order.id) return;
  const b = await balanceDueOf(env, order.id);
  if (b.remaining <= 0) return;
  await ensureBalanceSchedule(env, order.id, b, user);
  throw balanceDueError(b.remaining, b);
}

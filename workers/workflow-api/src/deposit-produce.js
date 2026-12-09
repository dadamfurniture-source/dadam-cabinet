/**
 * 계약금이 들어오면 생산 시작 (2026-12-08 대표님 「고객 확인하고 계약금 받았으면 생산단계로 넘어가도록 해줘」).
 *
 * 전에는 확인서 승인 → 계약 만들기 → 수금에 계약금 받은 날 적기 뒤에도 「생산 시작」을 따로 눌러야 했다.
 * 이제 수금 저장(POST /orders/:id/payments · PATCH /orders/:id/payments/:pid)이 그 수주의 계약금을 처음 들어오게 하면
 * 같은 요청 안에서 「생산 시작」과 같은 길(worker.js changeOrder → orders.js updateOrder)로 수주를 생산 중으로 옮긴다.
 *
 * 옮기는 수주 (autoProduceOrder — 모두 맞아야):
 *   · 수주 상태가 접수(confirmed)
 *   · 수주 업체가 스스로 생산하는 업체 — 다담 공장 · Expert · Agent (company-pipeline.js isFactory, pipeline.js f.factory 와 같은 판정).
 *     영업 사원(Manager) 업체의 수주는 그대로 — 생산은 제작 의뢰로 넘기고 「제작 시작(계약금 완료)」 단추가 따로 있다 (2026-12-02)
 *   · 고객이 승인한 고객 확인서에서 나온 수주 (orders.document_id → design_documents doc_type customer_confirmation · decision approved).
 *     수주는 지금 그 길(orders.js createOrderFromDocument)로만 생기고 document_id 는 NOT NULL 이지만, 대표님 조건 「고객 확인하고」를 여기서도 다시 본다
 *   · 팩토리가 받은 제작 의뢰로 생긴 프로젝트(production_requests.factory_project_id)의 수주가 아니다 — 제작 의뢰 길은 그대로
 * 계약금이 「처음」 들어왔는지는 payments.js 가 가린다 (first_deposit) — 날짜만 고친 것 · 되돌린 수주는 옮기지 않는다.
 *
 * 프로젝트 기준 (2026-12-10 대표님 결정 r2 「계약금은 프로젝트 기준 — 자동 넘김도」):
 *   계약금이 들어오면 그 수주만이 아니라 **같은 프로젝트 · 같은 업체의 접수 수주 가운데 위 조건에 맞는 것**을 모두 생산으로 넘긴다
 *   (계약금 판정이 order-events.js orderDepositPaid — 프로젝트 기준 — 이라, 같은 프로젝트의 다른 품목도 이미 「계약금 받음」이다).
 *   넘기지 않는 것: 사람이 「생산 중 → 접수」로 되돌린 수주(수주 기록의 가장 최근 상태 바꾸기가 그 되돌리기 — order-auto.js 와 같은 규칙) ·
 *   취소된 수주 · 휴지통(trashed_at) · 보류(on_hold) · 그만둔(cancelled) 프로젝트의 수주 (그 프로젝트에서는 계약금을 적은 수주도 넘기지 않는다).
 *   프로젝트에 묶이지 않은 수주는 그 수주만.
 *
 * 하지 않는 것: 계약금 받은 날을 지워도 되돌리지 않는다 · 계약금 줄이 없는 수주는 그대로 · 옛 수주를 한꺼번에 옮기지 않는다 ·
 *   온라인 결제(payments-api — 토스 결제창 · 가상계좌)가 적은 계약금은 이 워커를 지나지 않아 옮기지 않는다.
 */
import { selectOne, selectMany } from './supabase.js';
import { isFactory } from './company-pipeline.js';
import { isMissingRelation } from './work-order-data.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 팩토리가 받은 제작 의뢰로 생긴 프로젝트인가 (표가 없으면 아니다) */
async function bornProject(env, projectId) {
  if (!UUID_RE.test(String(projectId || ''))) return false;
  try {
    return !!(await selectOne(env, 'production_requests', { factory_project_id: `eq.${projectId}`, select: 'id' }));
  } catch (e) {
    if (isMissingRelation(e)) return false;
    throw e;
  }
}

/** 같이 넘길 수주를 한 번에 몇 개까지 보나 (한 프로젝트의 품목 수보다 넉넉히) */
const SIBLING_LIMIT = '50';

/** 그 프로젝트가 열려 있나 — 휴지통 · 보류 · 그만둠이 아니다 (orders.js assertProjectOpen 과 같은 칸). 프로젝트가 없거나 못 찾으면 열린 것으로 */
async function projectOpen(env, projectId) {
  if (!UUID_RE.test(String(projectId || ''))) return true;
  const project = await selectOne(env, 'projects', { id: `eq.${projectId}`, select: '*' });
  if (!project) return true;
  return !project.trashed_at && project.status !== 'on_hold' && project.status !== 'cancelled';
}

/**
 * 사람이 「생산 중 → 접수」로 되돌린 수주인가 — 수주 기록(order_events)의 가장 최근 「실제로 바뀐」 줄(done · approved)이 그 되돌리기.
 * 되돌린 수주는 자동 옮김이 다시 넘기지 않는다 (order-auto.js revertedAt 과 같은 규칙 — 2026-12-09).
 */
export async function revertedToConfirmed(env, orderId) {
  const last = await selectOne(env, 'order_events', {
    order_id: `eq.${orderId}`,
    state: 'in.(done,approved)',
    select: 'from_status,to_status,created_at',
    order: 'created_at.desc',
  });
  return !!last && last.from_status === 'in_production' && last.to_status === 'confirmed';
}

/** 계약금이 들어오면 저절로 생산을 시작하는 수주인가 — 위 조건 */
export async function autoProduceOrder(env, orderId) {
  const order = await selectOne(env, 'orders', { id: `eq.${orderId}`, select: 'id,status,company_id,project_id,document_id' });
  if (!order || order.status !== 'confirmed') return false;
  if (!UUID_RE.test(String(order.company_id || '')) || !order.document_id) return false;
  const company = await selectOne(env, 'companies', { id: `eq.${order.company_id}`, select: 'id,kind,plan' });
  if (!isFactory(company)) return false;
  const doc = await selectOne(env, 'design_documents', { id: `eq.${order.document_id}`, select: 'id,doc_type,decision' });
  if (!doc || doc.doc_type !== 'customer_confirmation' || doc.decision !== 'approved') return false;
  if (await bornProject(env, order.project_id)) return false;
  return true;
}

/** 그 수주를 생산 중으로 — 옮길 수주이고 되돌린 수주가 아니면. → true (옮겼다). 던지지 않는다 */
async function startOne(env, orderId, move) {
  try {
    if (!(await autoProduceOrder(env, orderId))) return false;
    if (await revertedToConfirmed(env, orderId)) return false;
    const r = await move(orderId, { status: 'in_production', expect_status: 'confirmed' });
    return !!(r && !r.pending && r.event && r.event.to_status === 'in_production');
  } catch (e) {
    console.warn('[deposit-produce] 생산 시작 못 함:', e && (e.code || e.message));
    return false;
  }
}

/**
 * 수금 저장 뒤 — 계약금이 처음 들어왔으면 그 수주와 같은 프로젝트의 다른 접수 수주를 생산으로 넘긴다 (위 조건).
 * → { started: 그 수주를 옮겼나, others: 같이 옮긴 다른 수주 수 }.
 * move(orderId, patch) = 「생산 시작」 단추와 같은 함수 (worker.js changeOrder). 무엇이 실패해도 던지지 않는다 —
 * 수금은 이미 저장됐고(따로 쓰는 표라 같이 되돌릴 수 없다) 계약금 기록이 사라지면 안 되니, 생산 시작은 예전처럼 단추로 하면 된다.
 * 두 번 저장(겹친 요청)은 수주를 「접수일 때만」 바꾸는 updateOrder 가 한 번만 옮긴다 — 나중 것은 바꿀 것 없음 · 409 stale 이라 false.
 */
export async function produceOnDeposit(env, { orderId, firstDeposit, move }) {
  const out = { started: false, others: 0 };
  if (firstDeposit !== true) return out;
  let order;
  try {
    order = await selectOne(env, 'orders', { id: `eq.${orderId}`, select: 'id,company_id,project_id' });
    if (!order || !(await projectOpen(env, order.project_id))) return out;
  } catch (e) {
    console.warn('[deposit-produce] 수주 · 프로젝트를 못 읽음:', e && (e.code || e.message));
    return out;
  }
  out.started = await startOne(env, orderId, move);
  // 같은 프로젝트 · 같은 업체의 다른 접수 수주 (프로젝트 기준 — 2026-12-10 결정 r2)
  if (!UUID_RE.test(String(order.project_id || '')) || !UUID_RE.test(String(order.company_id || ''))) return out;
  let siblings = [];
  try {
    siblings =
      (await selectMany(env, 'orders', {
        project_id: `eq.${order.project_id}`,
        company_id: `eq.${order.company_id}`,
        status: 'eq.confirmed',
        id: `neq.${orderId}`,
        select: 'id',
        order: 'ordered_at.asc,created_at.asc',
        limit: SIBLING_LIMIT,
      })) || [];
  } catch (e) {
    console.warn('[deposit-produce] 같은 프로젝트 수주를 못 읽음:', e && (e.code || e.message));
    return out;
  }
  for (const s of siblings) if (s && s.id && s.id !== orderId && (await startOne(env, s.id, move))) out.others += 1;
  return out;
}

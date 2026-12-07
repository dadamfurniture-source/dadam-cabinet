/**
 * 고객 앱 알림 (customer_update, DB 0101) — 2026-12-07 대표님 5차 리허설 D5 「고객에게도 앱 알림」
 *
 *   notifyCustomer(env, { designId | orderId | projectId, change, at?, refId?, dedupeSuffix? })
 *     그 프로젝트의 고객 줄(customers.user_id)이 앱 계정이면 그 사람에게 한 줄 — 업체 없이 넣는다(고객 기기는 업체에 묶이지 않는다).
 *     change: confirmation · install · report · as_received · as_done (push/messages.js customerUpdate)
 *     글에는 보낸 업체 이름만 — 고객 이름 · 금액 · 주소는 싣지 않는다.
 *
 * 던지지 않는다 — 고객이 앱 계정이 없거나(링크로만 보는 고객) DB 0101 전이면(종류 제약) 조용히 넘어간다.
 * 부르는 곳: 확인서 발행(documents.js) · 설치 일정 넣기 · 옮기기(worker.js) · 완료 보고(order-reports.js · 받은 팩토리 stage.js) ·
 *           A/S 받기 · 끝(as-requests.js)
 */
import { selectOne } from '../supabase.js';
import { buildMessage } from './messages.js';
import { dedupeKeyOf, enqueueNotification } from './outbox.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

/** 설계 · 수주 · 프로젝트 id → 프로젝트 { id, company_id, customer_id } | null */
async function projectOf(env, { designId, orderId, projectId }) {
  let pid = isUuid(projectId) ? projectId : null;
  if (!pid && isUuid(orderId)) {
    const o = await selectOne(env, 'orders', { id: `eq.${orderId}`, select: 'project_id' });
    pid = o && isUuid(o.project_id) ? o.project_id : null;
  }
  if (!pid && isUuid(designId)) {
    const d = await selectOne(env, 'designs', { id: `eq.${designId}`, select: 'project_id' });
    pid = d && isUuid(d.project_id) ? d.project_id : null;
  }
  if (!pid) return null;
  return selectOne(env, 'projects', { id: `eq.${pid}`, select: 'id,company_id,customer_id' });
}

/**
 * @returns {Promise<boolean>} 넣으려고 보냈으면 true
 */
export async function notifyCustomer(env, { designId = null, orderId = null, projectId = null, change, at = null, refId = null, dedupeSuffix = null }) {
  try {
    const project = await projectOf(env, { designId, orderId, projectId });
    if (!project || !isUuid(project.customer_id)) return false;
    const customer = await selectOne(env, 'customers', { id: `eq.${project.customer_id}`, select: 'user_id' });
    if (!customer || !isUuid(customer.user_id)) return false; // 앱 계정이 없는 고객 — 링크 · 문자로 본다
    const company = isUuid(project.company_id)
      ? await selectOne(env, 'companies', { id: `eq.${project.company_id}`, select: 'name' }).catch(() => null)
      : null;
    const msg = buildMessage('customer_update', { change, at, company: company && company.name });
    if (!msg) return false;
    const ref = isUuid(refId) ? refId : null;
    return await enqueueNotification(env, {
      userId: customer.user_id,
      companyId: null,
      kind: 'customer_update',
      ...msg,
      refId: ref,
      dedupeKey: ref ? dedupeKeyOf('customer_update', ref, customer.user_id, dedupeSuffix ? `${change}:${dedupeSuffix}` : change) : null,
    });
  } catch (e) {
    console.warn('[push] customer notify failed:', change, e && (e.code || e.status || e.statusCode) ? e.code || e.status || e.statusCode : 'error');
    return false;
  }
}

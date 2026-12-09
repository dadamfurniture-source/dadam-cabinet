/**
 * 상담 → 고객 · 프로젝트 잇기, 고객이 보는 「내 프로젝트」.
 *
 * POST /consultations/:id/accept — 관리자가 본사 상담의 일정을 확정한다.
 *   여기서 「본사」는 hq 회사(다담 공장)다. 다담 본사(platform)로 들어온 상담은 409 platform_consult —
 *   그 상담은 업체에 배정하고(distribution/admin.js) 받은 업체가 고객 · 프로젝트를 만든다.
 *   상담의 customer_id · project_id 는 keep_owner_links 트리거(database/migrations/0007) 때문에
 *   사용자 JWT 로는 바꾸지 못한다 — 이 워커(service_role)가 잇는다.
 *   고객: 상담에 이미 있으면 그대로 → 회원 상담이면 그 계정의 본사 고객 행(없으면 만든다)
 *         → 비회원 상담이면 이름 · 연락처로 새 본사 고객 (이름 · 연락처가 같다고 기존 고객에 잇지 않는다 — 0003).
 *   프로젝트: 상담에 이미 있으면 그대로, 없으면 본사 · 그 고객으로 새로 (제목은 상담 제목).
 *   상담: 고객 · 프로젝트 · status confirmed · confirmed_at.
 *   연출컷: 상담에 붙은 연출컷이 본사 것이고 아직 프로젝트가 없을 때만 이 프로젝트에 잇는다.
 *   두 번 불러도 고객 · 프로젝트가 또 생기지 않는다 (두 번째는 상담에 이어진 것을 그대로 쓴다).
 *
 * GET /me/projects — 로그인한 사람의 고객 행(회사 무관)에 걸린 프로젝트, 최신 50개 (data 는 배열).
 *   고객에게 보여 줄 칸만 싣는다 — 원가 · 마진 · 수금 합계 · 내부 메모 · 담당자 이름은 읽지도 않는다.
 *   취소된 수주는 단계에도 「최신 수주」에도 넣지 않는다. 회수된(revoked) 확인서는 견적 단계로 세지 않는다
 *   (대체된 superseded 는 새 문서가 있다는 뜻이라 센다).
 *   수금 일정: id · 결제할 수 있나(payable — 다담 공장 수주의 안 받은 줄, 결제창은 payments-api) ·
 *   온라인 결제(online — 가상계좌 입금 기다림이면 입금 안내, 받은 금액이 달라 확인 중이면 그 상태만. DB 0025).
 *   설치 날 install { id, scheduled_at, confirmed_at, change_requested_at } | null — 가장 이른 설치 일정 하나
 *   (2026-11-23 뒤 공정 3차). 고객이 「이 날 좋아요」(POST /me/schedules/:id/confirm) · 「바꿔 주세요」(…/change) 를 누른다
 *   (src/my-schedules.js). 확인 칸(0079) · 요청 칸(0082)이 없으면 그 값은 null. install_at 은 예전 그대로 둔다.
 *   설치 완료 보고 reports [{ created_at, note, photos(서명 주소 1시간), by }] — 프로젝트 수주의 install_done 보고, 최신 3개
 *   (제작 의뢰를 받은 팩토리가 쓴 보고면 by = 그 팩토리 이름 — 2026-12-03 대표님 답 ④, DB 0097).
 *   고객 확인서 confirmations [{ id, title, sent_at, expires_at, status, decided_at, url }] (2026-12-04 전체 워크플로우 4차)
 *   — 프로젝트 설계마다 업체가 보낸 가장 새 살아 있는 확인서(거둔 것 · 새 판에 밀린 것 뺌), 새 것부터 MY_CONFIRMATIONS_MAX 장.
 *   status: sent(답 기다림) · approved(승인) · change_requested(수정 요청) · expired(답 없이 기한 지남).
 *   url 은 지금 늘 null — 공개 확인서 링크의 토큰은 발행 때 한 번만 주고 DB 에는 해시만 남는다(share.js · documents.js).
 *   다시 만들 수 없어 고객은 문자로 받은 링크로 연다. 고객 이름 · PIN · 금액 칸은 읽지 않는다.
 */

import {
  ConflictError,
  DbError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  hqCompanyId,
  platformCompanyId,
  insertOne,
  insertOneIgnoreConflict,
  restDelete,
  selectMany,
  selectOne,
  updateBy,
} from './supabase.js';
import { isAdmin } from './reports/admin.js';
import { isMissingRelation } from './work-order-data.js';
import { liveProjects } from './project-live.js';
import { withColor } from './project-color.js';
import { signPhotos } from './order-reports.js';
import { stepOf } from './pipeline.js';
import { slowestStep } from './pipeline-items.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 확정할 수 있는 상담 상태 — 대기는 처음 확정, 확정은 일정 변경 */
export const ACCEPTABLE_STATUSES = Object.freeze(['pending', 'confirmed']);

const CONSULTATION_COLUMNS = 'id,company_id,customer_id,project_id,generation_id,user_id,name,phone,title,status';

function parseConfirmedAt(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new ValidationError('confirmed_at(확정 일시)이 필요합니다');
  const when = new Date(raw);
  if (Number.isNaN(when.getTime())) throw new ValidationError('confirmed_at 이 올바른 날짜가 아닙니다');
  return when.toISOString();
}

async function findHqCustomerOfUser(env, hq, userId) {
  return selectOne(env, 'customers', { company_id: `eq.${hq}`, user_id: `eq.${userId}`, select: 'id' });
}

/** 상담의 고객 → { id, created, owned } — owned: 이번에 만들었고 다른 요청이 찾아 쓸 수 없는 행(비회원 고객) */
async function resolveCustomer(env, consultation, hq) {
  if (consultation.customer_id) return { id: consultation.customer_id, created: false, owned: false };
  if (consultation.user_id) {
    const found = await findHqCustomerOfUser(env, hq, consultation.user_id);
    if (found) return { id: found.id, created: false, owned: false };
    const inserted = await insertOneIgnoreConflict(env, 'customers', { company_id: hq, user_id: consultation.user_id });
    if (inserted) return { id: inserted.id, created: true, owned: false };
    // 고유 색인 (company_id, user_id) — 그사이 다른 요청이 넣었다. 그 행을 쓴다
    const again = await findHqCustomerOfUser(env, hq, consultation.user_id);
    if (!again) throw new DbError('본사 고객 행을 만들지 못했습니다');
    return { id: again.id, created: false, owned: false };
  }
  const row = await insertOne(env, 'customers', { company_id: hq, name: consultation.name, phone: consultation.phone || null });
  if (!row || !row.id) throw new DbError('고객 행을 만들지 못했습니다');
  return { id: row.id, created: true, owned: true };
}

async function resolveProject(env, consultation, hq, customerId) {
  if (consultation.project_id) return { id: consultation.project_id, created: false };
  const row = await insertOne(
    env,
    'projects',
    await withColor(env, hq, { company_id: hq, customer_id: customerId, title: consultation.title, status: 'active' })
  );
  if (!row || !row.id) throw new DbError('프로젝트를 만들지 못했습니다');
  return { id: row.id, created: true };
}

/** POST /consultations/:id/accept */
export async function acceptConsultation(env, { user, consultationId, body }) {
  if (!(await isAdmin(env, user))) throw new ForbiddenError('관리자만 상담을 확정할 수 있습니다');
  const confirmedAt = parseConfirmedAt(body && body.confirmed_at);
  if (!UUID_RE.test(String(consultationId || ''))) throw new NotFoundError('상담을 찾을 수 없습니다');

  const consultation = await selectOne(env, 'consultations', { id: `eq.${consultationId}`, select: CONSULTATION_COLUMNS });
  if (!consultation) throw new NotFoundError('상담을 찾을 수 없습니다');
  const hq = await hqCompanyId(env);
  if (consultation.company_id !== hq) {
    // 다담 본사(platform)로 들어온 상담은 여기서 확정하지 않는다 — 업체에 배정(/admin/consultations/:id/assign)한다
    if (consultation.company_id === (await platformCompanyId(env))) {
      const err = new ConflictError('본사로 들어온 상담은 팩토리에 배정해 그 팩토리가 받습니다', { status: consultation.status });
      err.code = 'platform_consult';
      throw err;
    }
    throw new ForbiddenError('본사 상담만 확정할 수 있습니다');
  }
  if (!ACCEPTABLE_STATUSES.includes(consultation.status)) {
    throw new ConflictError('대기 · 확정 상담만 일정을 확정할 수 있습니다', { status: consultation.status });
  }

  const customer = await resolveCustomer(env, consultation, hq);
  const project = await resolveProject(env, consultation, hq, customer.id);

  // 읽은 그대로일 때만 고친다 — 그사이 다른 요청이 잇거나 상태를 바꿨으면 0행
  const updated = await updateBy(
    env,
    'consultations',
    {
      id: `eq.${consultation.id}`,
      status: `in.(${ACCEPTABLE_STATUSES.join(',')})`,
      customer_id: consultation.customer_id ? `eq.${consultation.customer_id}` : 'is.null',
      project_id: consultation.project_id ? `eq.${consultation.project_id}` : 'is.null',
      select: 'id',
    },
    {
      customer_id: customer.id,
      project_id: project.id,
      status: 'confirmed',
      confirmed_at: confirmedAt,
      updated_at: new Date().toISOString(),
    },
  );
  if (!updated || !updated.length) {
    // 이번에 만든 행은 아무 데도 이어지지 않았다 — 지우고 알린다 (회원 고객 행은 그 계정의 본사 고객이라 둔다)
    if (project.created) await restDelete(env, 'projects', { id: `eq.${project.id}` });
    if (customer.owned) await restDelete(env, 'customers', { id: `eq.${customer.id}` });
    throw new ConflictError('상담이 그사이 바뀌었습니다. 목록을 다시 불러온 뒤 확인하세요');
  }

  // 연출컷 — 본사 것이고 아직 프로젝트가 없을 때만 (다른 회사 연출컷 · 이미 이어진 연출컷은 그대로)
  if (consultation.generation_id) {
    await updateBy(
      env,
      'generations',
      { id: `eq.${consultation.generation_id}`, company_id: `eq.${hq}`, project_id: 'is.null', select: 'id' },
      { project_id: project.id },
    );
  }

  return {
    consultation_id: consultation.id,
    customer_id: customer.id,
    project_id: project.id,
    created: { customer: customer.created, project: project.created },
  };
}

// ===== 내 프로젝트 =====

/** 한 번에 돌려주는 프로젝트 수 (최신순) */
export const MY_PROJECTS_LIMIT = 50;
/** 프로젝트마다 싣는 고객 확인서 수 — 설계(품목)마다 한 장 (pipeline-items.js ITEMS_MAX 와 같다) */
export const MY_CONFIRMATIONS_MAX = 12;
/** 프로젝트에 붙은 표를 읽을 때 한 번에 읽는 행 수 상한 */
const LINKED_ROW_LIMIT = '500';

/**
 * 진행 단계 — 뒤로 갈수록 높다. 걸린 행 중 가장 높은 것 (orders 는 취소 수주를 뺀 것).
 * 시공 완료(installed)는 **취소 아닌 수주가 모두 완료**일 때다 (2026-11-23 — 한 프로젝트에 품목 수주가 여럿일 수 있다:
 * 싱크대가 먼저 끝나도 붙박이장이 남았으면 아직 「수주」 단계다. 수주가 하나면 예전과 같다)
 */
export const PROJECT_STAGES = Object.freeze(['consult', 'render', 'design', 'quote', 'order', 'installed']);
/** 단계 이름 — 앱 고객 화면(segan/me.js PROJECT_STAGES)과 같은 말. 고객 전용 링크(src/customer-link.js)가 싣는다 */
export const PROJECT_STAGE_LABELS = Object.freeze({
  consult: '상담',
  render: '연출컷',
  design: '설계',
  quote: '견적',
  order: '수주',
  installed: '시공 완료',
});

export function projectStage({ orders = [], hasQuote = false, hasDesign = false, hasRender = false }) {
  if (orders.length && orders.every((o) => o.status === 'completed')) return 'installed';
  if (orders.length) return 'order';
  if (hasQuote) return 'quote';
  if (hasDesign) return 'design';
  if (hasRender) return 'render';
  return 'consult';
}

/**
 * 고객 단계 띠 (2026-12-07 대표님 — 5차 리허설 D3 「업체 띠를 따라가되 고객 말로」):
 *   상담 · 실측 · 설계 · 확인서 · 계약 · 제작 · 설치 · 완료. 업체 띠(company-project-stage.js)의 생산 = 고객에게는 「제작」.
 * 예전 stage(상담 · 연출컷 · 설계 · 견적 · 수주 · 시공 완료)는 예전 화면을 위해 그대로 싣는다.
 */
export const CUSTOMER_STEPS = Object.freeze(['consult', 'measure', 'design', 'quote', 'contract', 'make', 'install', 'done']);
export const CUSTOMER_STEP_LABELS = Object.freeze({
  consult: '상담',
  measure: '실측',
  design: '설계',
  quote: '확인서',
  contract: '계약',
  make: '제작',
  install: '설치',
  done: '완료',
});

/** 간편 플래너가 보낸 앱 설계 (planner-handoff.js PLANNER_SOURCE) — 품목 하나 */
const PLANNER_SOURCE = 'planner-lite';

/**
 * 고객 단계 띠의 품목 줄 (순수) — 업체 화면(company-pipeline.js)과 같이 플래너 품목이 둘 이상인 프로젝트에서만 품목마다 본다.
 * 줄 하나 = 앱 설계 하나 ↔ 그 설계의 가장 새 취소 아닌 수주 ↔ 그 설계의 확인서가 있나. 설계를 모르는 수주는 수주가 줄 하나.
 * 플래너 품목이 하나뿐이거나 없으면 null — customerStepOf 가 수주만으로 본다.
 * @param {{ designs?: Array<{ id: string, source?: string }>, orders?: Array<{ design_id?: string, status: string }>, quoted?: Set<string> }} o
 *   orders 는 새 것부터 · quoted = 거두지 않은 확인서가 있는 설계 id
 * @returns {Array<{ order: object|null, quote: boolean }>|null}
 */
export function customerItemsOf({ designs = [], orders = [], quoted = new Set() } = {}) {
  const list = (designs || []).filter((d) => d && d.id);
  if (list.filter((d) => d.source === PLANNER_SOURCE).length < 2) return null;
  const live = (orders || []).filter((o) => o && o.status !== 'cancelled');
  const orderOf = new Map();
  for (const o of live) if (o.design_id && !orderOf.has(o.design_id)) orderOf.set(o.design_id, o);
  const known = new Set(list.map((d) => d.id));
  return [
    ...list.map((d) => ({ order: orderOf.get(d.id) || null, quote: quoted.has(d.id) })),
    ...live.filter((o) => !o.design_id || !known.has(o.design_id)).map((o) => ({ order: o, quote: false })),
  ];
}

/**
 * 지금 고객 단계 (순수) — **가장 늦은 품목** 기준 (2026-12-09 대표님 — 업체 화면의 단계 띠와 같게. 전에는 하나라도 앞선 품목을 따라갔다).
 * 줄마다 단계는 업체 화면과 같은 pipeline.js stepOf(수주 상태 → 계약 · 제작 · 설치 · 완료, 없으면 확인서 · 설계),
 * 고르기도 같은 pipeline-items.js slowestStep — 끝나지 않은 줄 가운데 가장 늦은 것, 모두 끝나야 완료.
 *   items  품목 줄(customerItemsOf) — 있으면 품목마다, 없으면 취소 뺀 수주 [{ status }] 마다 한 줄
 *   수주도 품목 줄도 없으면 확인서 · 설계 · 실측(잡았거나 끝낸 것)이 있나로.
 */
export function customerStepOf({ orders = [], hasQuote = false, hasDesign = false, hasMeasure = false, items = null }) {
  const live = (orders || []).filter((o) => o && o.status !== 'cancelled');
  const tracks = Array.isArray(items) && items.length ? items : live.map((o) => ({ order: o, quote: false }));
  const step = slowestStep(
    tracks.map((t) => stepOf({ order: t.order ? { status: t.order.status } : null, quote: t.quote ? {} : null, designs: 1 }))
  );
  if (step) return step;
  if (hasQuote) return 'quote';
  if (hasDesign) return 'design';
  if (hasMeasure) return 'measure';
  return 'consult';
}

/** 띠 칸 — 지금 단계까지 채운다 [{ key, label, done, current }] */
export function customerStepsOf(step) {
  const at = CUSTOMER_STEPS.indexOf(step);
  return CUSTOMER_STEPS.map((key, i) => ({ key, label: CUSTOMER_STEP_LABELS[key], done: i <= at, current: i === at }));
}

/** 실측을 잡았거나 끝낸 프로젝트 id — 표가 없으면(0079 전) 빈 Set */
export async function measuredProjects(env, inProjects) {
  try {
    const rows = (await selectMany(env, 'project_visits', {
      project_id: inProjects,
      kind: 'eq.measure',
      status: 'in.(scheduled,done)',
      select: 'project_id',
      limit: LINKED_ROW_LIMIT,
    })) || [];
    return new Set(rows.map((r) => r.project_id));
  } catch (e) {
    // 표가 없거나(0079 전) 못 읽으면 실측 칸만 빠진다 — 고객 화면은 그대로
    if (!isMissingRelation(e)) console.warn('[projects] 실측 읽기 실패:', e && (e.code || e.statusCode) ? e.code || e.statusCode : 'error');
    return new Set();
  }
}

function groupBy(rows, keyOf) {
  const out = new Map();
  for (const row of rows || []) {
    const key = keyOf(row);
    if (key == null) continue;
    if (!out.has(key)) out.set(key, []);
    out.get(key).push(row);
  }
  return out;
}

/** 고객에게 보여 줄 온라인 결제 상태 — 수금 줄마다 가장 최근의 입금 기다림 · 확인 중 (DB 0025 payment_transactions). 표가 없으면 비움 */
export const CUSTOMER_PAY_STATUSES = Object.freeze(['waiting_deposit', 'check_needed']);
async function onlineOf(env, paymentIds) {
  const out = new Map();
  if (!paymentIds.length) return out;
  let rows;
  try {
    rows = (await selectMany(env, 'payment_transactions', {
      payment_id: `in.(${paymentIds.join(',')})`,
      status: `in.(${CUSTOMER_PAY_STATUSES.join(',')})`,
      select: 'payment_id,status,method,virtual_account,created_at',
      order: 'created_at.desc',
      limit: LINKED_ROW_LIMIT,
    })) || [];
  } catch (e) {
    if (isMissingRelation(e)) return out;
    throw e;
  }
  for (const t of rows) {
    if (out.has(t.payment_id)) continue;
    out.set(t.payment_id, { status: t.status, method: t.method || null, virtual_account: t.status === 'waiting_deposit' ? t.virtual_account || null : null });
  }
  return out;
}

/** GET /me/projects */
export async function listMyProjects(env, { user }) {
  const customers = (await selectMany(env, 'customers', { user_id: `eq.${user.id}`, select: 'id', limit: '100' })) || [];
  if (!customers.length) return [];

  const projects =
    (await selectMany(env, 'projects', {
      customer_id: `in.(${customers.map((c) => c.id).join(',')})`,
      // 업체가 휴지통에 넣은 프로젝트는 고객에게도 보이지 않는다 (DB 0096)
      ...(await liveProjects(env)),
      select: 'id,company_id,title,status,created_at',
      order: 'created_at.desc',
      limit: String(MY_PROJECTS_LIMIT),
    })) || [];
  if (!projects.length) return [];

  const inProjects = `in.(${projects.map((p) => p.id).join(',')})`;
  const companyIds = [...new Set(projects.map((p) => p.company_id))];

  const [companies, orders, designs, quotes, installs, renders] = await Promise.all([
    selectMany(env, 'companies', { id: `in.(${companyIds.join(',')})`, select: 'id,name' }),
    selectMany(env, 'orders', {
      project_id: inProjects,
      status: 'neq.cancelled',
      select: 'id,project_id,design_id,company_id,order_no,status,contract_amount,ordered_at,completed_at',
      order: 'ordered_at.desc,created_at.desc',
      limit: LINKED_ROW_LIMIT,
    }),
    // id · source — 단계 띠가 품목(플래너가 보낸 설계)마다 본다 (customerItemsOf)
    selectMany(env, 'designs', { project_id: inProjects, select: 'id,project_id,source', limit: LINKED_ROW_LIMIT }),
    selectMany(env, 'design_documents', {
      doc_type: 'eq.customer_confirmation',
      status: 'neq.revoked',
      // 확인서 줄(confirmations)에 쓰는 칸까지 — 고객 이름 · PIN · 토큰 해시 · 금액은 읽지 않는다
      select: 'id,design_id,title,status,decision,decided_at,expires_at,superseded_by,created_at,designs!inner(project_id)',
      'designs.project_id': inProjects,
      order: 'created_at.desc',
      limit: LINKED_ROW_LIMIT,
    }),
    installsOf(env, inProjects),
    selectMany(env, 'generations', { project_id: inProjects, select: 'project_id', limit: LINKED_ROW_LIMIT }),
  ]);
  const measured = await measuredProjects(env, inProjects);

  const companyName = new Map((companies || []).map((c) => [c.id, c.name]));
  const ordersBy = groupBy(orders, (o) => o.project_id); // 최신 수주가 앞
  const designSet = new Set((designs || []).map((d) => d.project_id));
  const designsBy = groupBy(designs, (d) => d.project_id);
  const quoteSet = new Set((quotes || []).map((d) => d.designs && d.designs.project_id));
  const quotedDesigns = new Set((quotes || []).map((d) => d.design_id).filter(Boolean));
  const renderSet = new Set((renders || []).map((g) => g.project_id));
  const installAt = new Map();
  const installOf = new Map();
  for (const s of installs || []) {
    const pid = s.designs && s.designs.project_id;
    if (pid && !installAt.has(pid)) {
      installAt.set(pid, s.scheduled_at); // 이른 일정이 앞
      installOf.set(pid, {
        id: s.id,
        scheduled_at: s.scheduled_at,
        status: s.status || null,
        confirmed_at: s.customer_confirmed_at || null,
        change_requested_at: s.customer_change_requested_at || null,
      });
    }
  }

  const latestOrders = projects.map((p) => (ordersBy.get(p.id) || [])[0]).filter(Boolean);
  const payments = latestOrders.length
    ? (await selectMany(env, 'order_payments', {
        order_id: `in.(${latestOrders.map((o) => o.id).join(',')})`,
        select: 'id,order_id,stage,amount,due_on,paid_on',
        order: 'due_on.asc.nullslast,created_at.asc',
        limit: LINKED_ROW_LIMIT,
      })) || []
    : [];
  const paymentsBy = groupBy(payments, (p) => p.order_id);
  // 결제할 수 있는 줄 = 다담 공장 수주의 안 받은 줄 (협력업체 수주는 업체가 직접 받는다)
  const hq = latestOrders.length ? await hqCompanyId(env) : null;
  const payableOrder = new Set(latestOrders.filter((o) => o.company_id === hq).map((o) => o.id));
  const online = await onlineOf(env, payments.filter((p) => !p.paid_on && payableOrder.has(p.order_id)).map((p) => p.id));
  const reportsBy = await reportsOf(env, orders || [], companyName);
  const confirmationsBy = confirmationsOf(quotes || [], Date.now());

  return projects.map((p) => {
    const projectOrders = ordersBy.get(p.id) || [];
    const latest = projectOrders[0] || null;
    return {
      id: p.id,
      title: p.title,
      status: p.status,
      company_name: companyName.get(p.company_id) || null,
      created_at: p.created_at,
      stage: projectStage({
        orders: projectOrders,
        hasQuote: quoteSet.has(p.id),
        hasDesign: designSet.has(p.id),
        hasRender: renderSet.has(p.id),
      }),
      // 고객 단계 띠 (D3) — 상담 · 실측 · 설계 · 확인서 · 계약 · 제작 · 설치 · 완료. 가장 늦은 품목 기준 (2026-12-09)
      steps: customerStepsOf(customerStepOf({
        orders: projectOrders,
        hasQuote: quoteSet.has(p.id),
        hasDesign: designSet.has(p.id),
        hasMeasure: measured.has(p.id),
        items: customerItemsOf({ designs: designsBy.get(p.id) || [], orders: projectOrders, quoted: quotedDesigns }),
      })),
      order: latest
        ? {
            // id — 고객 A/S 접수가 이 수주에 건다 (POST /me/orders/:orderId/as-requests, src/as-requests.js)
            id: latest.id,
            order_no: latest.order_no,
            status: latest.status,
            contract_amount: latest.contract_amount,
            ordered_at: latest.ordered_at,
            completed_at: latest.completed_at,
          }
        : null,
      payments: latest
        ? (paymentsBy.get(latest.id) || []).map((x) => ({
            id: x.id,
            stage: x.stage,
            amount: x.amount,
            due_on: x.due_on,
            paid_on: x.paid_on,
            payable: !x.paid_on && payableOrder.has(latest.id),
            online: online.get(x.id) || null,
          }))
        : [],
      install_at: installAt.get(p.id) || null,
      install: installOf.get(p.id) || null,
      reports: reportsBy.get(p.id) || [],
      confirmations: confirmationsBy.get(p.id) || [],
    };
  });
}

/** 고객이 보는 확인서 상태 — 답(승인 · 수정 요청)이 먼저, 답 없이 기한이 지났으면 expired, 아니면 sent */
export function confirmationStatus(doc, nowMs) {
  if (doc.decision === 'approved') return 'approved';
  if (doc.decision === 'rejected') return 'change_requested';
  const expires = Date.parse(doc.expires_at || '');
  return Number.isFinite(expires) && expires <= nowMs ? 'expired' : 'sent';
}

/**
 * 고객 확인서 줄 (순수) — Map(프로젝트 id → [{ id, title, sent_at, expires_at, status, decided_at, url }]).
 * docs 는 새 것부터 (created_at.desc). 설계마다 가장 새 살아 있는 것 하나 — 새 판에 밀린 것(superseded · superseded_by)은 뺀다.
 */
export function confirmationsOf(docs, nowMs) {
  const out = new Map();
  const seen = new Set();
  for (const d of docs || []) {
    const pid = d.designs && d.designs.project_id;
    if (!pid || !d.id || d.status === 'superseded' || d.superseded_by) continue;
    if (seen.has(d.design_id || d.id)) continue;
    seen.add(d.design_id || d.id);
    if (!out.has(pid)) out.set(pid, []);
    const list = out.get(pid);
    if (list.length >= MY_CONFIRMATIONS_MAX) continue;
    list.push({
      id: d.id,
      title: d.title || null,
      sent_at: d.created_at || null,
      expires_at: d.expires_at || null,
      status: confirmationStatus(d, nowMs),
      decided_at: d.decided_at || null,
      // 링크 토큰은 해시만 남아 다시 만들 수 없다 — 고객은 문자로 받은 링크로 연다
      url: null,
    });
  }
  return out;
}

/** 프로젝트마다 고객에게 보이는 설치 완료 보고 수 (최신 것부터) */
export const MY_REPORTS_MAX = 3;

/**
 * 고객이 보는 설치 완료 보고 — Map(프로젝트 id → [{ created_at, note, photos: [서명 주소 1시간], by }]).
 * 2026-12-03 대표님 답 ④ (DB 0097): 제작 의뢰를 받은 팩토리의 완료 보고(메모 · 사진)는 영업 사원과 고객에게 보인다.
 *   by = 그 수주 업체(계약한 업체) 이름 — 팩토리가 쓴 줄도 (2026-12-07 D10). 누른 사람 · 업체 id 는 싣지 않는다.
 * 표가 없으면(0043 전) 빈 것, 쓴 팩토리 칸이 없으면(0097 전) 그 칸 없이 읽는다.
 */
export async function reportsOf(env, orders, companyName) {
  const out = new Map();
  const projectOf = new Map(orders.map((o) => [o.id, o.project_id]));
  const ids = [...projectOf.keys()];
  if (!ids.length) return out;
  const read = (cols) =>
    selectMany(env, 'order_reports', {
      order_id: `in.(${ids.join(',')})`,
      kind: 'eq.install_done',
      select: cols,
      order: 'created_at.desc',
      limit: LINKED_ROW_LIMIT,
    });
  const base = 'id,order_id,company_id,note,photos,created_at';
  let rows = [];
  try {
    try {
      rows = (await read(`${base},factory_company_id`)) || [];
    } catch (e) {
      if (!isMissingRelation(e)) throw e;
      rows = (await read(base)) || [];
    }
  } catch (e) {
    if (isMissingRelation(e)) return out;
    throw e;
  }
  const kept = [];
  const count = new Map();
  for (const r of rows) {
    const pid = projectOf.get(r.order_id);
    if (!pid || (count.get(pid) || 0) >= MY_REPORTS_MAX) continue;
    count.set(pid, (count.get(pid) || 0) + 1);
    kept.push(r);
  }
  if (!kept.length) return out;
  // 고객에게는 계약한 업체(수주 업체) 이름만 — 받은 팩토리가 쓴 보고도 (2026-12-07 대표님 — 5차 리허설 D10 「계약 업체 이름만」).
  //   팩토리 이름은 업체 화면(수주 창 · 팩토리 의뢰함)에만 보인다
  const names = new Map(companyName);
  const photosOf = await signPhotos(env, kept);
  for (const r of kept) {
    const pid = projectOf.get(r.order_id);
    if (!out.has(pid)) out.set(pid, []);
    out.get(pid).push({
      created_at: r.created_at,
      note: r.note || null,
      photos: photosOf(r),
      by: names.get(r.company_id) || null,
    });
  }
  return out;
}

/** 프로젝트들의 설치 일정 (취소 뺌, 이른 것부터) — 고객 확인(0079) · 변경 요청(0082) 칸까지, 없으면 그 칸 없이 */
async function installsOf(env, inProjects) {
  const read = (cols) =>
    selectMany(env, 'design_schedules', {
      type: 'eq.installation',
      status: 'neq.cancelled',
      select: `${cols},designs!inner(project_id)`,
      'designs.project_id': inProjects,
      order: 'scheduled_at.asc',
      limit: LINKED_ROW_LIMIT,
    });
  const base = 'id,scheduled_at,status';
  for (const cols of [`${base},customer_confirmed_at,customer_change_requested_at`, `${base},customer_confirmed_at`]) {
    try {
      return await read(cols);
    } catch (e) {
      if (!isMissingRelation(e)) throw e;
    }
  }
  return read(base);
}

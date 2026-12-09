/**
 * 고객 전용 링크 (DB 0099 project_customer_links — 2026-12-04 대표님 「고객 링크는 별도로 고객 전용으로
 * 고객 확인서와 진행 사항 알 수 있도록」, 전체 워크플로우 4차).
 *
 * 업체가 프로젝트마다 링크 하나를 고객에게 보낸다. 고객은 로그인 없이 그 링크로 진행 단계 · 실측 / 설치 날 ·
 * 확인서 · 완료 보고를 보고, 확인서에 답하고(승인 · 수정 요청), 설치 날을 확인하거나 바꿔 달라고 한다.
 *
 * 업체 쪽 (로그인)
 *   POST /company/projects/:id/customer-link         새 링크 — 대표 · 실장 · 그 프로젝트의 담당자.
 *        → { url, created_at, reshow }  살아 있는 앞 링크는 닫는다. DB 에는 해시만.
 *   GET  /company/projects/:id/customer-link         → { ready, live: { created_at, created_by_name, last_opened_at, reshow, url? } | null, can_manage }
 *        구성원 누구나 본다. url 은 만들고 닫을 수 있는 사람(can_manage)에게만, 다시 보여 줄 수 있는 링크(reshow)일 때만.
 *   주소 다시 보기 (2026-12-07 대표님 「같은 주소를 언제든 다시 복사」 — DB 변경 없음):
 *        토큰을 링크 id 에서 다시 셈한다 (share.js deriveCustomerLinkToken — HMAC, 워커 시크릿 CUSTOMER_LINK_SECRET).
 *        hash(셈한 토큰) 이 저장된 해시와 같을 때만 reshow true. 시크릿을 넣기 전에 만든 링크는 계속 열리지만 reshow false
 *        (주소를 다시 보려면 「새 링크 만들기」 한 번). 시크릿이 없으면 예전 그대로 — 무작위 토큰, 만들 때 한 번만 보인다.
 *   확인서를 낼 때 (customerLinkForIssue — worker.js 발행 응답의 customer_link): 살아 있는 링크가 있으면 그것, 없으면 만든다.
 *   POST /company/projects/:id/customer-link/close   살아 있는 링크를 닫는다 → { closed, closed_at }  (없으면 closed false)
 *   휴지통에 넣은(trashed_at) 프로젝트는 404. DB 0099 전이면 쓰기는 409 db_pending, 읽기는 ready false.
 *
 * 고객 쪽 (로그인 없음 — 토큰은 POST 본문 { token } 으로만. 링크 주소는 fragment #t= 라 서버 로그에 남지 않는다)
 *   POST /public/project                                   { token } → 진행 화면 (publicProjectView)
 *   POST /public/project/confirmations/:id                 { token, pin? } → 확인서 본문 (공개 확인서와 같은 본문 · PIN · 잠금)
 *   POST /public/project/confirmations/:id/decide          { token, decision, signer_name, memo | note, reasons, pin? }
 *   POST /public/project/confirmations/pending          { token } → 「모두 승인」 할 확인서 [{ id, title, total, expires_at }] · pin_skipped (2026-12-09)
 *   POST /public/project/confirmations/decide-all       { token, ids, signer_name } → 장마다 { id, ok, code? } (한 장씩 승인과 같은 확인 · 알림 · 일지)
 *   POST /public/project/install/:id/confirm | change      { token, note? } — my-schedules.js 와 같은 일 · 같은 알림
 *   닫은 링크 · 모르는 토큰 · 휴지통 프로젝트 · DB 0099 전은 모두 같은 404 「링크가 없습니다」 (있는지도 모르게).
 *
 * 「앱에서 보기」 (2026-12-08 대표님 「고객 단추는 고객 링크 하나만 — 그 화면에서 로그인하면 앱 계정에 이어진다」)
 *   POST /public/project/claim   { token } + 로그인 → { project_id, company_name, already }
 *        그 링크의 프로젝트 고객 줄(customers)을 로그인한 계정과 잇는다 — 그 뒤 앱 「내 프로젝트」에 그 프로젝트가 보인다.
 *        링크는 오래 살고 여러 번 복사된다 → 먼저 이은 계정만 (다른 계정은 409 linked_other · 같은 계정이 다시 누르면 already true).
 *        그 업체의 구성원 계정은 잇지 않는다 (409 member_account — 직원이 링크를 확인하다 고객 줄에 이어지지 않게).
 *        그 업체에 이 계정의 고객 줄이 따로 있으면 409 already_customer. 고객 줄이 없는 프로젝트는 409 no_customer.
 *        일지: customer_joined (고객) — 초대 링크로 이었을 때와 같다.
 *   기한이 지난 링크도 같다 — 그 프로젝트의 잔금을 모두 받은 날(여럿이면 가장 늦은 날)에서 1년이 지나면
 *   (2026-12-07 대표님 — 5차 리허설 F26 「고객 링크는 1년 뒤 만료」 · 같은 날 밤 「계약 잔금을 받은 날로 부터 1년」 — 앞서는 「수주가 모두 완료된 날」부터였다).
 *   잔금 받은 날 = 수금 일정(order_payments)의 잔금 줄(stage 'balance') 받은 날(paid_on) — linkUntilOf. 잔금을 다 받기 전에는 기한이 없다.
 *   진행 화면에 그 날(link_until)을 싣는다.
 *   A/S 접수는 이 링크에서 받지 않는다 — 고객 앱 「A/S 접수」에서만 (같은 F26).
 *   확인서 · 일정은 그 링크의 프로젝트 것이어야 한다 (아니면 404).
 *
 * 일지(project-log.js): customer_link_created · customer_link_closed (구성원). 고객의 답은 예전 종류 그대로
 *   (quote_viewed · quote_approved · quote_rejected · schedule_confirmed · install_change_requested — 고객).
 * 고객 화면에는 전화 · 주소를 싣지 않고, 고객 이름은 가린 것(maskName)만. 업체 표에 공개 연락처 칸이 없어 업체 전화도 싣지 않는다.
 */

import {
  ConflictError,
  ForbiddenError,
  MONEY_ROLES,
  NotFoundError,
  insertOne,
  selectMany,
  selectOne,
  updateBy,
} from './supabase.js';
import { projectCompanyOf } from './company-projects.js';
import { isMissingRelation } from './work-order-data.js';
import { liveProjects } from './project-live.js';
import { logProject } from './project-log.js';
import {
  buildCustomerLinkUrl,
  customerLinkReshowOn,
  deriveCustomerLinkToken,
  generateShareToken,
  hashCustomerLinkToken,
  maskName,
} from './share.js';
import {
  PROJECT_STAGES,
  PROJECT_STAGE_LABELS,
  confirmationsOf,
  customerItemsOf,
  customerStepOf,
  customerStepsOf,
  measuredProjects,
  projectStage,
  reportsOf,
} from './projects.js';
import { installOf, assertOpenInstall } from './my-schedules.js';
import { customerToLink, linkCustomerAccount } from './customer-invites.js';
import { asUntilOf } from './company-project-stage.js';

const TABLE = 'project_customer_links';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 토큰 모양 — generateShareToken 은 43자 base64url */
const TOKEN_RE = /^[A-Za-z0-9_-]{20,100}$/;
/** 고객이 연 때(last_opened_at)를 다시 적는 간격 — 10분에 한 번까지 */
export const OPEN_STAMP_MS = 10 * 60 * 1000;
/** 프로젝트에 붙은 표를 읽을 때 한 번에 읽는 행 수 상한 */
const ROW_LIMIT = '500';
const ID_CHUNK = 100;

const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

function conflict(message, code) {
  const err = new ConflictError(message);
  err.code = code;
  return err;
}
const dbPending = () =>
  conflict('DB 0099 적용 전입니다 — 고객 전용 링크는 적용 뒤에 쓸 수 있습니다', 'db_pending');
/** 고객 쪽의 한 가지 404 — 닫힘 · 모름 · 휴지통 · DB 적용 전을 가르지 않는다 */
const noLink = () => new NotFoundError('링크가 없습니다. 업체에 새 링크를 요청해 주세요.');

// ===== DB 0099 적용 판정 =====

let readyAt = 0;
let ready = false;
/** 적용 전이면 1분마다 다시 묻는다, 적용되면 그 isolate 에서는 다시 묻지 않는다 */
const READY_RECHECK_MS = 60 * 1000;

/**
 * DB 0099 가 적용됐나 (고객 전용 링크 표가 있나) — 실측 알림(measure_visit 종류도 0099 가 더한다)도 이것으로 가른다.
 * 다른 오류는 던진다.
 */
export async function customerLinkReady(env, nowMs = Date.now()) {
  if (ready) return true;
  if (nowMs - readyAt < READY_RECHECK_MS) return false;
  readyAt = nowMs;
  try {
    await selectMany(env, TABLE, { select: 'id', limit: '1' });
    ready = true;
    return true;
  } catch (e) {
    if (isMissingRelation(e)) return false;
    throw e;
  }
}

/** 시험용 — 판정 기억을 비운다 */
export function clearCustomerLinkCache() {
  ready = false;
  readyAt = 0;
}

// ===== 업체 쪽 =====

/** 링크를 만들고 닫을 수 있나 — 대표 · 실장 · 그 프로젝트의 담당자 (휴지통 · 실측과 같다) */
const canManage = (project, role, userId) =>
  MONEY_ROLES.includes(role) || (!!userId && project.assignee_id === userId);

/** 내 업체의 휴지통에 없는 프로젝트 → { company, role, project } (아니면 404) */
async function projectFor(env, user, rawId) {
  const projectId = String(rawId || '');
  if (!isUuid(projectId)) throw new NotFoundError('프로젝트를 찾을 수 없습니다');
  const { company, role } = await projectCompanyOf(env, user);
  const project = await selectOne(env, 'projects', {
    id: `eq.${projectId}`,
    company_id: `eq.${company.id}`,
    ...(await liveProjects(env)),
    select: 'id,assignee_id',
  });
  if (!project) throw new NotFoundError('이 팩토리의 프로젝트를 찾을 수 없습니다');
  return { company, role, project };
}

/** 살아 있는 링크 줄 — 표가 없으면(0099 전) undefined */
async function liveLinkOf(env, companyId, projectId) {
  try {
    return await selectOne(env, TABLE, {
      project_id: `eq.${projectId}`,
      company_id: `eq.${companyId}`,
      closed_at: 'is.null',
      select: 'id,token_hash,created_at,created_by,last_opened_at',
    });
  } catch (e) {
    if (isMissingRelation(e)) return undefined;
    throw e;
  }
}

/**
 * 링크 줄의 주소를 다시 셈한다 — 시크릿이 있고 hash(id 에서 셈한 토큰) 이 저장된 해시와 같을 때만.
 * 아니면 null (시크릿 없음 · 시크릿을 넣기 전에 만든 링크 · 시크릿이 바뀜). 토큰은 로그에 남기지 않는다.
 */
async function reshowUrlOf(env, link) {
  if (!link || !link.id || !link.token_hash) return null;
  const token = await deriveCustomerLinkToken(env, link.id);
  if (!token) return null;
  return (await hashCustomerLinkToken(env, token)) === link.token_hash ? buildCustomerLinkUrl(env, token) : null;
}

/**
 * 새 링크 줄을 넣는다 → { made, url, reshow }. 시크릿이 있으면 id 를 먼저 정해 그 id 에서 토큰을 셈하고(다시 보여 줄 수 있다),
 * 없으면 예전처럼 무작위 토큰(이 한 번만 보인다 — id 는 DB 가 정한다).
 */
async function insertLink(env, { companyId, projectId, userId, at }) {
  const id = crypto.randomUUID();
  const derived = await deriveCustomerLinkToken(env, id);
  const token = derived || generateShareToken();
  const made = await insertOne(env, TABLE, {
    ...(derived ? { id } : {}),
    company_id: companyId,
    project_id: projectId,
    token_hash: await hashCustomerLinkToken(env, token),
    created_by: userId,
    created_at: at,
  });
  return { made, url: buildCustomerLinkUrl(env, token), reshow: !!derived };
}

/** 살아 있는 링크를 닫는다 → 닫은 줄들 */
async function closeLive(env, companyId, projectId, userId, at) {
  const rows = await updateBy(
    env,
    TABLE,
    { project_id: `eq.${projectId}`, company_id: `eq.${companyId}`, closed_at: 'is.null', select: 'id,closed_at' },
    { closed_at: at, closed_by: userId }
  );
  return Array.isArray(rows) ? rows : [];
}

/** POST /company/projects/:id/customer-link */
export async function createCustomerLink(env, { user, params, ctx, nowMs = Date.now() }) {
  const { company, role, project } = await projectFor(env, user, params && params.id);
  if (!canManage(project, role, user.id))
    throw new ForbiddenError('고객 전용 링크는 대표 · 실장 · 담당자가 만듭니다', 'not_allowed');
  const at = new Date(nowMs).toISOString();
  let closed;
  let link;
  try {
    // 프로젝트마다 살아 있는 링크는 하나 — 앞 링크를 닫고 새로 넣는다
    closed = await closeLive(env, company.id, project.id, user.id, at);
    link = await insertLink(env, { companyId: company.id, projectId: project.id, userId: user.id, at });
  } catch (e) {
    if (isMissingRelation(e)) throw dbPending();
    // 그 사이 다른 사람이 새 링크를 만들었다 (살아 있는 링크는 하나 — DB 유니크)
    if (e instanceof ConflictError) throw conflict('그 사이 다른 링크가 만들어졌습니다 — 다시 해 주세요', 'stale');
    throw e;
  }
  const { made } = link;
  if (!made || !made.id) throw conflict('링크를 만들지 못했습니다', 'not_saved');
  await logProject(env, ctx, {
    companyId: company.id,
    projectId: project.id,
    actor: { id: user.id },
    type: 'customer_link_created',
    subject: { type: 'customer_link', id: made.id },
    payload: { replaced: closed.length > 0 },
  });
  // ★ 평문 토큰이 든 주소는 로그에 남기지 않는다. reshow 가 false 면(시크릿 없음) 이 응답에서만 볼 수 있다
  return { url: link.url, created_at: made.created_at || at, reshow: link.reshow };
}

/** GET /company/projects/:id/customer-link */
export async function getCustomerLink(env, { user, params }) {
  const { company, role, project } = await projectFor(env, user, params && params.id);
  const can = canManage(project, role, user.id);
  const live = await liveLinkOf(env, company.id, project.id);
  if (live === undefined) return { ready: false, live: null, can_manage: can };
  if (!live) return { ready: true, live: null, can_manage: can };
  let name = null;
  if (isUuid(live.created_by)) {
    const p = await selectOne(env, 'profiles', { id: `eq.${live.created_by}`, select: 'name' });
    name = (p && p.name && String(p.name).trim()) || null;
  }
  // 주소는 만들고 닫을 수 있는 사람에게만 — 그 밖의 구성원에게는 다시 보여 줄 수 있는지(reshow)만
  const url = await reshowUrlOf(env, live);
  return {
    ready: true,
    live: {
      created_at: live.created_at,
      created_by_name: name,
      last_opened_at: live.last_opened_at || null,
      reshow: !!url,
      ...(can && url ? { url } : {}),
    },
    can_manage: can,
  };
}

/**
 * 확인서를 낼 때 같이 알려 줄 고객 전용 링크 (2026-12-07 대표님 「확인서를 새로 내도 이 주소를 안내」 · 「없으면 자동으로 만들고
 * 발행한 직원에게도 주소를 보여 준다」). 확인서를 낼 수 있는 사람(설계 업체 구성원 — 부르는 쪽이 이미 봤다)이면 주소를 받는다.
 * → { status, url, reason? }
 *   live     살아 있는 링크가 있고 주소를 다시 보여 줄 수 있다 (url)
 *   created  살아 있는 링크가 없어 지금 만들었다 (url — 다음부터 live)
 *   legacy   살아 있는 링크가 있지만 주소를 다시 보여 줄 수 없다 (시크릿을 넣기 전에 만든 링크 — 고객이 가진 주소는 그대로 열린다. url null)
 *   pending  알려 줄 링크가 없다 (url null) — reason: no_project(설계가 프로젝트에 안 묶임 · 휴지통) · db_pending(DB 0099 전) ·
 *            no_secret(시크릿이 없어 자동으로 만들지 않는다 — 예전 그대로) · failed(읽기 · 만들기 실패)
 * 던지지 않는다 — 이 일 때문에 확인서 발행이 실패하면 안 된다. 앞 링크를 닫지 않는다 (새로 만드는 것은 살아 있는 링크가 없을 때만).
 */
export async function customerLinkForIssue(env, { user, companyId, projectId, ctx, nowMs = Date.now() }) {
  const pending = (reason) => ({ status: 'pending', url: null, reason });
  try {
    if (!isUuid(projectId) || !isUuid(companyId)) return pending('no_project');
    const project = await selectOne(env, 'projects', {
      id: `eq.${projectId}`,
      company_id: `eq.${companyId}`,
      ...(await liveProjects(env)),
      select: 'id',
    });
    if (!project) return pending('no_project');
    const fromLive = async (live) => {
      const url = await reshowUrlOf(env, live);
      return url ? { status: 'live', url } : { status: 'legacy', url: null };
    };
    const live = await liveLinkOf(env, companyId, projectId);
    if (live === undefined) return pending('db_pending');
    if (live) return fromLive(live);
    // 시크릿이 없으면 자동으로 만들지 않는다 — 한 번만 보이는 주소를 발행 때마다 새로 만들 수 없다 (예전 그대로 확인서 주소를 안내)
    if (!customerLinkReshowOn(env)) return pending('no_secret');
    const at = new Date(nowMs).toISOString();
    let link;
    try {
      link = await insertLink(env, { companyId, projectId, userId: user && user.id, at });
    } catch (e) {
      if (isMissingRelation(e)) return pending('db_pending');
      // 그 사이 다른 사람이 링크를 만들었다 (살아 있는 링크는 하나) — 그 링크를 알려 준다
      if (e instanceof ConflictError) {
        const now = await liveLinkOf(env, companyId, projectId);
        return now ? fromLive(now) : pending('failed');
      }
      throw e;
    }
    if (!link.made || !link.made.id) return pending('failed');
    await logProject(env, ctx, {
      companyId,
      projectId,
      actor: { id: user && user.id },
      type: 'customer_link_created',
      subject: { type: 'customer_link', id: link.made.id },
      payload: { replaced: false, via: 'issue' },
    });
    return { status: 'created', url: link.url };
  } catch (e) {
    // 토큰 · 주소는 적지 않는다
    console.warn('[customer-link] 발행 때 고객 링크 알려 주기 실패:', e && e.statusCode ? e.statusCode : 'error');
    return pending('failed');
  }
}

/** POST /company/projects/:id/customer-link/close */
export async function closeCustomerLink(env, { user, params, ctx, nowMs = Date.now() }) {
  const { company, role, project } = await projectFor(env, user, params && params.id);
  if (!canManage(project, role, user.id))
    throw new ForbiddenError('고객 전용 링크는 대표 · 실장 · 담당자가 닫습니다', 'not_allowed');
  const at = new Date(nowMs).toISOString();
  let closed;
  try {
    closed = await closeLive(env, company.id, project.id, user.id, at);
  } catch (e) {
    if (isMissingRelation(e)) throw dbPending();
    throw e;
  }
  if (!closed.length) return { closed: false, closed_at: null };
  for (const row of closed) {
    await logProject(env, ctx, {
      companyId: company.id,
      projectId: project.id,
      actor: { id: user.id },
      type: 'customer_link_closed',
      subject: { type: 'customer_link', id: row.id },
    });
  }
  return { closed: true, closed_at: closed[0].closed_at || at };
}

// ===== 고객 쪽 (로그인 없음) =====

/**
 * 본문의 토큰 → { link, project }. 닫힘 · 모름 · 휴지통 · DB 0099 전은 모두 같은 404.
 * 토큰은 로그에 싣지 않는다.
 */
/** 받은 날(한국 날짜 YYYY-MM-DD)의 끝 — 「그날까지」가 맞게 그날 23:59:59.999 (한국 시간) */
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const kstDayEnd = (day) => `${day}T23:59:59.999+09:00`;

/**
 * 링크가 닫히는 때 — 그 프로젝트의 잔금을 모두 받은 날 + 1년 (2026-12-07 대표님 「계약 잔금을 받은 날로 부터 1년」).
 *   취소 아닌 수주마다 잔금 줄(수금 일정 stage 'balance')이 있고 모두 받은 날(paid_on)이 적혀 있어야 한다 — 수주의 잔금 받은 날 = 그 줄들의 가장 늦은 받은 날.
 *   수주가 여럿이면(품목 여럿) 가장 늦은 날. 그날(한국 날짜)의 끝에서 1년 (1년 셈은 company-project-stage.js asUntilOf 그대로).
 *   null (기한 없음 — 업체가 닫을 때까지): 취소 아닌 수주가 없다 · 잔금 줄이 없는 수주가 있다 · 아직 안 받은 잔금 줄이 있다.
 *   수주의 상태(완료인가)는 보지 않는다. 잔금 줄 없이 받은 돈(계약금 한 번에 · 수금액 칸만 적은 옛 수주)은 잔금 받은 날을 알 수 없어 기한이 없다.
 * 순수 — orders [{ id, status }] · payments = 그 수주들의 잔금 줄 [{ order_id, paid_on }]
 */
export function linkUntilOf(orders, payments) {
  const live = (orders || []).filter((o) => o && o.status !== 'cancelled');
  if (!live.length) return null;
  const rowsOf = new Map(live.map((o) => [o.id, []]));
  for (const p of payments || []) if (p && rowsOf.has(p.order_id)) rowsOf.get(p.order_id).push(p);
  let last = '';
  for (const rows of rowsOf.values()) {
    if (!rows.length) return null;
    for (const p of rows) {
      const day = typeof p.paid_on === 'string' ? p.paid_on.slice(0, 10) : '';
      if (!DAY_RE.test(day)) return null;
      if (day > last) last = day;
    }
  }
  return last ? asUntilOf(kstDayEnd(last)) : null;
}

async function linkUntil(env, project) {
  const orders = (await selectMany(env, 'orders', {
    project_id: `eq.${project.id}`,
    company_id: `eq.${project.company_id}`,
    select: 'id,status',
    limit: ROW_LIMIT,
  })) || [];
  const ids = orders.filter((o) => o && o.status !== 'cancelled').map((o) => o.id);
  if (!ids.length) return null;
  const parts = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) parts.push(ids.slice(i, i + ID_CHUNK));
  let payments;
  try {
    payments = (await Promise.all(parts.map((part) => selectMany(env, 'order_payments', {
      order_id: `in.(${part.join(',')})`,
      stage: 'eq.balance',
      select: 'order_id,paid_on',
      limit: ROW_LIMIT,
    })))).flat();
  } catch (e) {
    // 수금 표가 아직 없는 DB — 잔금 받은 날을 모른다 (기한 없음)
    if (isMissingRelation(e)) return null;
    throw e;
  }
  return linkUntilOf(orders, payments.filter(Boolean));
}

export async function openLink(env, body, nowMs = Date.now()) {
  const token = body && typeof body === 'object' && typeof body.token === 'string' ? body.token.trim() : '';
  if (!TOKEN_RE.test(token)) throw noLink();
  let link;
  try {
    link = await selectOne(env, TABLE, {
      token_hash: `eq.${await hashCustomerLinkToken(env, token)}`,
      select: 'id,company_id,project_id,closed_at,last_opened_at',
    });
  } catch (e) {
    if (isMissingRelation(e)) throw noLink();
    throw e;
  }
  if (!link || link.closed_at) throw noLink();
  const project = await selectOne(env, 'projects', {
    id: `eq.${link.project_id}`,
    company_id: `eq.${link.company_id}`,
    ...(await liveProjects(env)),
    select: 'id,company_id,customer_id,title',
  });
  if (!project) throw noLink();
  // 기한(잔금을 모두 받은 날 + 1년)이 지났으면 닫힌 링크와 같다 (F26 · 2026-12-07 「잔금을 받은 날로 부터 1년」)
  const until = await linkUntil(env, project);
  if (until && nowMs >= Date.parse(until)) throw noLink();
  return { link, project, until };
}

/** 고객이 연 때 — 10분에 한 번까지, 실패해도 화면은 연다 */
async function stampOpened(env, link, nowMs) {
  const last = Date.parse(link.last_opened_at || '');
  if (Number.isFinite(last) && nowMs - last < OPEN_STAMP_MS) return;
  try {
    await updateBy(
      env,
      TABLE,
      { id: `eq.${link.id}`, closed_at: 'is.null' },
      { last_opened_at: new Date(nowMs).toISOString() }
    );
  } catch (e) {
    console.warn('[customer-link] 연 때 적기 실패:', e && e.statusCode ? e.statusCode : 'error');
  }
}

/** 단계 띠 — 앱 고객 화면처럼 지금 단계까지 채운다 [{ key, label, done, current }] */
export function stepsOf(stage) {
  const at = PROJECT_STAGES.indexOf(stage);
  return PROJECT_STAGES.map((key, i) => ({
    key,
    label: PROJECT_STAGE_LABELS[key],
    done: i <= at,
    current: i === at,
  }));
}

/** 설치 일정 — 취소 뺀 가장 이른 것 하나. 고객 확인(0079) · 변경 요청(0082) 칸까지, 없으면 그 칸 없이 */
async function installOfDesigns(env, designIds) {
  if (!designIds.length) return null;
  const read = (cols) =>
    selectMany(env, 'design_schedules', {
      design_id: `in.(${designIds.join(',')})`,
      type: 'eq.installation',
      status: 'neq.cancelled',
      select: cols,
      order: 'scheduled_at.asc',
      limit: '1',
    });
  const base = 'id,scheduled_at,status';
  let rows = null;
  for (const cols of [`${base},customer_confirmed_at,customer_change_requested_at`, `${base},customer_confirmed_at`, base]) {
    try {
      rows = (await read(cols)) || [];
      break;
    } catch (e) {
      if (!isMissingRelation(e) || cols === base) throw e;
    }
  }
  const s = rows && rows[0];
  return s
    ? {
        id: s.id,
        scheduled_at: s.scheduled_at,
        status: s.status || null,
        confirmed_at: s.customer_confirmed_at || null,
        change_requested_at: s.customer_change_requested_at || null,
      }
    : null;
}

/** 예정인 실측 — { scheduled_at } | null (표가 없으면 — 0079 전 — null) */
async function measureOf(env, project) {
  try {
    const row = await selectOne(env, 'project_visits', {
      project_id: `eq.${project.id}`,
      company_id: `eq.${project.company_id}`,
      kind: 'eq.measure',
      status: 'eq.scheduled',
      select: 'scheduled_at',
    });
    return row ? { scheduled_at: row.scheduled_at } : null;
  } catch (e) {
    if (isMissingRelation(e)) return null;
    throw e;
  }
}

/**
 * POST /public/project { token } — 고객 진행 화면.
 * → { company: { name }, project: { title, stage, stage_label, customer_name_masked }, steps,
 *     schedules: { measure: { scheduled_at } | null, install: { id, scheduled_at, status, confirmed_at, change_requested_at } | null },
 *     confirmations: [{ id, title, sent_at, expires_at, status, decided_at, pin_required }],
 *     reports: [{ created_at, note, photos: [서명 주소 1시간], by }] }
 * 단계 · 확인서 · 설치 · 보고는 앱 「내 프로젝트」(projects.js listMyProjects)와 같은 셈이다.
 */
export async function publicProjectView(env, { body, nowMs = Date.now() }) {
  const { link, project, until } = await openLink(env, body, nowMs);
  const companyId = project.company_id;
  const inProject = `eq.${project.id}`;

  const [company, customer, designs, orders, renders, measure] = await Promise.all([
    selectOne(env, 'companies', { id: `eq.${companyId}`, select: 'id,name' }),
    project.customer_id
      ? selectOne(env, 'customers', { id: `eq.${project.customer_id}`, company_id: `eq.${companyId}`, select: 'name' })
      : null,
    // source — 단계 띠가 품목(플래너가 보낸 설계)마다 본다 (projects.js customerItemsOf)
    selectMany(env, 'designs', { project_id: inProject, company_id: `eq.${companyId}`, select: 'id,source', limit: ROW_LIMIT }),
    selectMany(env, 'orders', {
      project_id: inProject,
      company_id: `eq.${companyId}`,
      status: 'neq.cancelled',
      select: 'id,project_id,design_id,company_id,status',
      order: 'ordered_at.desc,created_at.desc',
      limit: ROW_LIMIT,
    }),
    selectMany(env, 'generations', { project_id: inProject, select: 'project_id', limit: '1' }),
    measureOf(env, project),
  ]);
  const measured = await measuredProjects(env, inProject);
  const designIds = (designs || []).map((d) => d.id).filter(isUuid);
  const [docs, install] = await Promise.all([
    designIds.length
      ? selectMany(env, 'design_documents', {
          design_id: `in.(${designIds.join(',')})`,
          doc_type: 'eq.customer_confirmation',
          status: 'neq.revoked',
          // 고객 이름 · 토큰 해시 · 금액은 읽지 않는다 — PIN 해시는 「PIN 필요」 표시에만 쓰고 싣지 않는다
          select: 'id,design_id,title,status,decision,decided_at,expires_at,superseded_by,created_at,access_pin_hash',
          order: 'created_at.desc',
          limit: ROW_LIMIT,
        })
      : [],
    installOfDesigns(env, designIds),
  ]);
  const companyName = new Map(company ? [[company.id, company.name]] : []);
  const reports = (await reportsOf(env, orders || [], companyName)).get(project.id) || [];
  const pinOf = new Map((docs || []).map((d) => [d.id, !!d.access_pin_hash]));
  const confirmations = (
    confirmationsOf(
      (docs || []).map((d) => ({ ...d, designs: { project_id: project.id } })),
      nowMs
    ).get(project.id) || []
  ).map(({ url, ...c }) => ({ ...c, pin_required: pinOf.get(c.id) === true }));
  const stage = projectStage({
    orders: orders || [],
    hasQuote: (docs || []).length > 0,
    hasDesign: designIds.length > 0,
    hasRender: (renders || []).length > 0,
  });

  await stampOpened(env, link, nowMs);
  return {
    company: { name: (company && company.name) || null },
    project: {
      title: project.title || null,
      stage,
      stage_label: PROJECT_STAGE_LABELS[stage],
      customer_name_masked: maskName(customer && customer.name) || null,
    },
    // 고객 단계 띠 (2026-12-07 D3) — 상담 · 실측 · 설계 · 확인서 · 계약 · 제작 · 설치 · 완료. 가장 늦은 품목 기준 (2026-12-09)
    steps: customerStepsOf(customerStepOf({
      orders: orders || [],
      hasQuote: (docs || []).length > 0,
      hasDesign: designIds.length > 0,
      hasMeasure: measured.has(project.id),
      items: customerItemsOf({
        designs: (designs || []).filter((d) => isUuid(d.id)),
        orders: orders || [],
        quoted: new Set((docs || []).map((d) => d.design_id).filter(Boolean)),
      }),
    })),
    schedules: { measure, install },
    confirmations,
    reports,
    // 이 링크가 닫히는 때 (잔금을 모두 받은 날 + 1년) — 잔금을 다 받기 전이면 null. A/S 접수는 고객 앱에서만
    link_until: until || null,
  };
}

/**
 * 링크의 프로젝트 확인서 한 장 — design_documents 줄 전체 (공개 확인서 길 openDocument 에 그대로 넘긴다).
 * 고객 확인서가 아니거나 그 프로젝트의 설계 것이 아니면 404.
 */
export async function linkConfirmation(env, { body, params }) {
  const { link } = await openLink(env, body);
  const missing = () => new NotFoundError('확인서를 찾을 수 없습니다');
  const id = String((params && params.id) || '');
  if (!isUuid(id)) throw missing();
  const doc = await selectOne(env, 'design_documents', { id: `eq.${id}`, select: '*' });
  if (!doc || doc.doc_type !== 'customer_confirmation' || !isUuid(doc.design_id)) throw missing();
  const design = await selectOne(env, 'designs', { id: `eq.${doc.design_id}`, select: 'id,company_id,project_id' });
  if (!design || design.project_id !== link.project_id || design.company_id !== link.company_id) throw missing();
  return doc;
}

/**
 * 「모두 승인」 할 확인서 (2026-12-09 대표님 「설계가 여러 개면 확인서 발행시 하나의 프로젝트 기준으로 여러 설계가 같이 발행」
 *   → 질문 창 「한 번에 여러 장」 — 설계마다 한 장씩 내고 고객은 링크 하나에서 합계를 보고 한 번에 승인).
 *   링크 목록과 같은 셈(confirmationsOf — 설계마다 가장 새 한 장)에서 아직 답하지 않은 · 기한 안(sent) 것만,
 *   PIN 을 건 확인서는 빼고 수만 센다(PIN 은 확인서마다 따로라 한 번에 열 수 없다 — 한 장씩 연다).
 *   금액은 고객 금액 합계(totals.total)만 싣는다 — 그 확인서를 열면 보이는 값과 같다. 고객 이름 · 토큰은 싣지 않는다.
 * @returns {Promise<{ items: Array<{id, title, total, expires_at}>, pin_skipped: number, rows: Map<string, object> }>} rows = 줄 전체 (서버 안에서만)
 */
/** POST /public/project/claim — 「앱에서 보기」: 그 링크의 고객 줄을 로그인한 계정과 잇는다 */
export async function claimCustomerLink(env, { user, body, ctx, nowMs = Date.now() }) {
  if (!user || !isUuid(String(user.id || ''))) throw new ForbiddenError('로그인이 필요합니다');
  const { project } = await openLink(env, body, nowMs);
  if (!project.customer_id) throw conflict('이 프로젝트에는 고객 정보가 없습니다 — 업체에 알려 주세요', 'no_customer');
  // 그 업체의 구성원 계정은 잇지 않는다 (직원이 링크를 확인하다 고객 줄에 이어지지 않게)
  const member = await selectOne(env, 'company_members', {
    company_id: `eq.${project.company_id}`,
    user_id: `eq.${user.id}`,
    status: 'eq.active',
    select: 'user_id',
  });
  if (member) throw conflict('이 업체의 구성원 계정입니다 — 고객 본인의 계정으로 로그인해 주세요', 'member_account');
  const customer = await customerToLink(env, { companyId: project.company_id, customerId: project.customer_id, userId: user.id });
  if (!customer) throw conflict('이 프로젝트에는 고객 정보가 없습니다 — 업체에 알려 주세요', 'no_customer');
  const already = customer.user_id === user.id;
  if (!already) {
    await linkCustomerAccount(env, { customerId: customer.id, userId: user.id });
    await logProject(env, ctx, {
      companyId: project.company_id,
      projectId: project.id,
      actor: { kind: 'customer', id: user.id },
      type: 'customer_joined',
      subject: { type: 'project', id: project.id },
    });
  }
  const company = await selectOne(env, 'companies', { id: `eq.${project.company_id}`, select: 'name' });
  return { project_id: project.id, company_name: (company && company.name) || null, already };
}

export const DECIDE_ALL_MAX = 8;
export async function linkPendingConfirmations(env, { body, nowMs = Date.now() }) {
  const { link, project } = await openLink(env, body, nowMs);
  const designs = await selectMany(env, 'designs', {
    project_id: `eq.${project.id}`,
    company_id: `eq.${link.company_id}`,
    select: 'id',
    limit: ROW_LIMIT,
  });
  const designIds = (designs || []).map((d) => d.id).filter(isUuid);
  const docs = designIds.length
    ? await selectMany(env, 'design_documents', {
        design_id: `in.(${designIds.join(',')})`,
        doc_type: 'eq.customer_confirmation',
        status: 'neq.revoked',
        select: '*',
        order: 'created_at.desc',
        limit: ROW_LIMIT,
      })
    : [];
  const byId = new Map((docs || []).map((d) => [d.id, d]));
  const shown =
    confirmationsOf(
      (docs || []).map((d) => ({ ...d, designs: { project_id: project.id } })),
      nowMs
    ).get(project.id) || [];
  const open = shown.filter((c) => c.status === 'sent' && byId.has(c.id));
  const free = open.filter((c) => !byId.get(c.id).access_pin_hash);
  const rows = new Map(free.map((c) => [c.id, byId.get(c.id)]));
  const items = free.map((c) => {
    const t = byId.get(c.id).totals;
    const total = t && t.total !== null && t.total !== undefined && Number.isFinite(Number(t.total)) ? Number(t.total) : null;
    return { id: c.id, title: c.title || null, total, expires_at: c.expires_at || null };
  });
  return { items, pin_skipped: open.length - free.length, rows };
}

/**
 * 링크의 프로젝트 설치 일정 — { schedule, design, project } (my-schedules.js confirmInstall · requestInstallChange 에 넘긴다).
 * 그 프로젝트의 설계 일정이 아니면 404, 취소 · 끝난 일정은 409 not_open.
 */
export async function linkInstall(env, { body, params }) {
  const { link } = await openLink(env, body);
  const id = String((params && params.id) || '');
  if (!isUuid(id)) throw new NotFoundError('일정을 찾을 수 없습니다');
  const found = await installOf(env, id);
  if (found.design.project_id !== link.project_id || found.design.company_id !== link.company_id)
    throw new NotFoundError('일정을 찾을 수 없습니다');
  assertOpenInstall(found.schedule);
  return found;
}

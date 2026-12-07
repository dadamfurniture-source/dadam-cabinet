/**
 * 앱 안 알림함 · 알림 켬 상태 (2026-12-03 대표님 「앱 안 알림함 · 「알림 꺼짐」 경고」 — 전체 워크플로우 잇기 1차).
 *
 * 알림은 지금까지 기기(푸시)로만 갔다. 켠 기기가 없으면 줄이 skipped(no_subscription)로 끝나 아무도 몰랐다
 * (12-03 제작 의뢰가 다담 공장 앞에서 멈춘 일). 이제 보내지 못한 알림도 앱 위 막대의 종에 남는다.
 *
 *   GET  /me/notifications           내 알림 (최근 RETAIN_DAYS 일 · ITEM_LIMIT 줄, 새 것부터)
 *                                     → { ready, unread, items [{ id, kind, title, body, url, at, read, delivered, source? }] }
 *                                     ready = 읽음 칸(DB 0094)이 있나. 없으면 read 는 null, unread 는 0
 *                                     source 'render'(연출컷 상담) | 'sales'(영업 사원 제작 의뢰) — 새 일이 들어온 알림에만 (2026-12-07):
 *                                       consult_assigned 는 그 상담이 연출컷으로 들어왔으면 render (project-source.js),
 *                                       받는 팩토리에게 가는 제작 의뢰 알림(SALES_KINDS)은 sales. 그 밖 · 못 읽으면 칸 자체가 없다
 *   POST /me/notifications/read      { ids?: [uuid] } 없으면 모두 → { ready, read } (읽은 줄 수)
 *   GET  /push/status                이 계정이 지금 알림을 받을 기기 수 → { eligible, devices }
 *                                     eligible = 업체 구성원 · 신청 중 · 작업자라 알림을 받는 사람인가 (routes.js pushCompanyFor)
 *   GET  /admin/push/coverage        관리자 — 대표 · 실장 누구도 알림 켠 기기가 없는 업체
 *                                     → { companies [{ id, name, kind, plan, managers, devices: 0 }], total }
 *
 * 보이는 줄: 내 줄 가운데 업체가 없거나(신청 · 작업자 · 사업자등록증) 지금 active 구성원인 업체의 것.
 * 글 · 열 곳은 넣을 때 이미 지켰다(개인정보 · 금액 없음, /segan/ 안 — messages.js). 받는 주소 · 키는 싣지 않는다.
 */

import {
  ForbiddenError,
  ValidationError,
  DbError,
  selectMany,
  updateBy,
  MONEY_ROLES,
} from '../supabase.js';
import { isAdmin } from '../reports/admin.js';
import { pushCompanyFor } from './routes.js';
import { assignmentSourcesOf } from '../project-source.js';

/** 알림함에 보이는 날수 (sender.js RETAIN_DAYS 와 같다 — 읽지 않은 줄은 UNREAD_RETAIN_DAYS 까지 남지만 화면은 이만큼) */
export const INBOX_DAYS = 30;
export const ITEM_LIMIT = 50;
/** 한 번에 읽음으로 고치는 id 수 */
export const READ_IDS_MAX = 100;
const DAY_MS = 86_400_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 읽음 칸(read_at, DB 0094)이 아직 없다는 답인가 */
export const noReadColumn = (e) =>
  e instanceof DbError && /42703|PGRST204/.test(String(e.message || ''));

const BASE_COLS = 'id,company_id,kind,title,body,url,state,created_at,ref_id';
/** 받는 팩토리에게 가는 제작 의뢰 알림 — 영업 사원의 의뢰에서 온 일이다 (새 의뢰 · 제작 시작 · 답 기한 / 의뢰 거둠 / 설치 날) */
export const SALES_KINDS = Object.freeze(['production_offered', 'production_cancelled', 'production_install']);

/** 내가 지금 구성원인 업체 id */
async function myCompanies(env, userId) {
  const rows =
    (await selectMany(env, 'company_members', {
      user_id: `eq.${userId}`,
      status: 'eq.active',
      select: 'company_id',
    })) || [];
  return new Set(rows.map((r) => r.company_id));
}

/** 내 줄 — 읽음 칸까지, 없으면(0094 전) 칸 없이 */
async function myRows(env, userId, sinceIso) {
  const q = {
    user_id: `eq.${userId}`,
    created_at: `gte.${sinceIso}`,
    order: 'created_at.desc',
    limit: String(ITEM_LIMIT * 2),
  };
  try {
    return {
      ready: true,
      rows:
        (await selectMany(env, 'notification_outbox', { ...q, select: `${BASE_COLS},read_at` })) ||
        [],
    };
  } catch (e) {
    if (!noReadColumn(e)) throw e;
    return {
      ready: false,
      rows: (await selectMany(env, 'notification_outbox', { ...q, select: BASE_COLS })) || [],
    };
  }
}

/** GET /me/notifications */
export async function listMyNotifications(env, { user, nowMs = Date.now() }) {
  const since = new Date(nowMs - INBOX_DAYS * DAY_MS).toISOString();
  const [{ ready, rows }, companies] = await Promise.all([
    myRows(env, user.id, since),
    myCompanies(env, user.id),
  ]);
  const shown = rows.filter((r) => !r.company_id || companies.has(r.company_id)).slice(0, ITEM_LIMIT);
  // 새 상담 알림 — 연출컷으로 들어온 상담인가 (ref_id = 배정 id). 덧붙이는 값 — 못 읽으면 출처 없이
  const consults = shown.filter((r) => r.kind === 'consult_assigned' && r.company_id && r.ref_id);
  const assignmentOf = consults.length
    ? await assignmentSourcesOf(env, {
        companyIds: [...new Set(consults.map((r) => r.company_id))],
        assignmentIds: consults.map((r) => r.ref_id),
      })
    : new Map();
  const sourceOf = (r) => {
    if (!r.company_id) return null;
    if (SALES_KINDS.includes(r.kind)) return 'sales';
    const hit = r.kind === 'consult_assigned' ? assignmentOf.get(r.ref_id) : null;
    return hit && hit.company_id === r.company_id ? hit.source : null;
  };
  const items = shown.map((r) => {
    const source = sourceOf(r);
    return {
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      url: r.url,
      at: r.created_at,
      read: ready ? Boolean(r.read_at) : null,
      // 기기로 갔나 — 안 갔으면(켠 기기 없음 · 실패) 화면이 「기기로 못 보냄」을 작게 적는다.
      //   아직 보내는 중(queued)은 모름(null) — 보내기 전에 열면 「못 보냄」이 붙었다 (2026-12-05 리허설 F37)
      delivered: r.state === 'sent' ? true : r.state === 'skipped' || r.state === 'failed' ? false : null,
      // 출처 — 연출컷 상담 · 영업 사원 제작 의뢰 (그 밖은 칸 없음)
      ...(source ? { source } : {}),
    };
  });
  return { ready, unread: ready ? items.filter((i) => !i.read).length : 0, items };
}

/** POST /me/notifications/read { ids? } — 내 줄만, 아직 안 읽은 것만 */
export async function readMyNotifications(env, { user, body, nowMs = Date.now() }) {
  const raw = body && body.ids;
  let ids = null;
  if (raw !== undefined && raw !== null) {
    if (
      !Array.isArray(raw) ||
      raw.length > READ_IDS_MAX ||
      !raw.every((id) => typeof id === 'string' && UUID_RE.test(id))
    ) {
      throw new ValidationError(`ids 는 알림 id 목록이어야 합니다 (${READ_IDS_MAX}개까지)`, {
        field: 'ids',
      });
    }
    if (!raw.length) return { ready: true, read: 0 };
    ids = [...new Set(raw.map((id) => id.toLowerCase()))];
  }
  const filter = { user_id: `eq.${user.id}`, read_at: 'is.null', select: 'id' };
  if (ids) filter.id = `in.(${ids.join(',')})`;
  try {
    const rows =
      (await updateBy(env, 'notification_outbox', filter, {
        read_at: new Date(nowMs).toISOString(),
      })) || [];
    return { ready: true, read: rows.length };
  } catch (e) {
    if (!noReadColumn(e)) throw e;
    return { ready: false, read: 0 };
  }
}

/** GET /push/status — 알림을 받는 사람인가 · 누구로(who) · 그 묶음(업체 / 업체 없음)에 등록한 기기 수 */
export async function myPushStatus(env, { user }) {
  let companyId;
  let who;
  try {
    ({ companyId, who } = await pushCompanyFor(env, user.id));
  } catch (e) {
    if (e instanceof ForbiddenError) return { eligible: false, devices: 0 };
    throw e;
  }
  const subs =
    (await selectMany(env, 'push_subscriptions', {
      user_id: `eq.${user.id}`,
      company_id: companyId ? `eq.${companyId}` : 'is.null',
      select: 'id',
    })) || [];
  return { eligible: true, devices: subs.length, who: who || null };
}

/** 알림이 일을 넘기는 업체 — 활동 중인 다담 공장 · Manager · Expert · Agent 업체 (본사 platform 은 Slack · 관리자 화면) */
const COVERAGE_PLANS = Object.freeze(['manager', 'expert', 'agent']);
const inCoverage = (c) =>
  c.status === 'active' &&
  (c.kind === 'hq' || (c.kind === 'partner' && COVERAGE_PLANS.includes(c.plan)));

/** GET /admin/push/coverage — 대표 · 실장 누구도 기기를 등록하지 않은 업체 */
export async function pushCoverage(env, { user }) {
  if (!(await isAdmin(env, user))) throw new ForbiddenError('관리자만 볼 수 있습니다');
  const companies = (
    (await selectMany(env, 'companies', {
      status: 'eq.active',
      select: 'id,name,kind,plan,status',
      limit: '1000',
    })) || []
  ).filter(inCoverage);
  if (!companies.length) return { companies: [], total: 0 };
  const ids = companies.map((c) => c.id);
  const members = [];
  const subs = [];
  for (let i = 0; i < ids.length; i += 100) {
    const part = `in.(${ids.slice(i, i + 100).join(',')})`;
    const [m, s] = await Promise.all([
      selectMany(env, 'company_members', {
        company_id: part,
        status: 'eq.active',
        role: `in.(${MONEY_ROLES.join(',')})`,
        select: 'company_id,user_id',
      }),
      selectMany(env, 'push_subscriptions', { company_id: part, select: 'company_id,user_id' }),
    ]);
    members.push(...(m || []));
    subs.push(...(s || []));
  }
  const managersOf = new Map();
  for (const m of members)
    managersOf.set(m.company_id, (managersOf.get(m.company_id) || new Set()).add(m.user_id));
  const covered = new Set(
    subs
      .filter((s) => (managersOf.get(s.company_id) || new Set()).has(s.user_id))
      .map((s) => s.company_id)
  );
  const out = companies
    .filter((c) => managersOf.has(c.id) && !covered.has(c.id))
    .map((c) => ({
      id: c.id,
      name: c.name || null,
      kind: c.kind,
      plan: c.plan || null,
      managers: managersOf.get(c.id).size,
      devices: 0,
    }))
    .sort((a, b) =>
      a.kind === 'hq'
        ? -1
        : b.kind === 'hq'
          ? 1
          : String(a.name || '').localeCompare(String(b.name || ''), 'ko')
    );
  return { companies: out, total: out.length };
}

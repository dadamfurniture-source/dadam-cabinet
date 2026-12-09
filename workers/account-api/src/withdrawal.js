/**
 * 탈퇴 정리 — auth 사용자를 지우기 **전에** 하는 일 (2026-10-27).
 *
 * 지운다 (사람을 알아볼 수 있는 것):
 *   - Storage: generations 전부(방 사진 · 참고 이미지 · 결과 · 중간 산출물), design-images 전부,
 *     collection 에서 공개 AI 연출컷 복사본을 뺀 나머지(직접 올린 시공사례 사진 등)        — storage-purge.js
 *   - 직접 올린 시공사례 행 (collection_posts.source = 'upload')
 *   - 사업자등록증 사진 (Storage business-certs — 줄은 FK CASCADE)                              — storage-purge.js
 *   - 학습 표본 (dataset_samples) — 이 회원의 연출컷과 위에서 지운 시공사례로 만든 줄 (2026-12-09).
 *     표본은 원본 행과 FK 로 이어져 있지 않다(src_table · src_id 만). 계정을 지우면 연출컷 행은 CASCADE 로 사라지고
 *     표본(방 사진 주소 · 요청 글)만 남아 찾을 길이 없어진다 — 그래서 계정을 지우기 전에 지운다.
 *     남기는 공개 AI 연출컷 게시물(ai_render)로 만든 표본은 여기서 건드리지 않는다 (게시물 행이 남는다)
 *   - 계약 기록이 없는 설계 — 행(딸린 품목 · 도면 스냅샷 · 렌더 기록 · 현장 정보 등은 FK CASCADE)과
 *     그 설계의 renders · cad 파일
 *   - 가입 고객 줄 (customers, 이 계정) — 다담 공장(hq) · 다담 본사(platform) 줄 중 프로젝트가 딸리지 않은 것만
 *     (가입하면 본사 줄이 생긴다 — database/migrations/0017. 본사가 없는 DB 는 공장 줄만)
 *   - 계정 · 프로필 · 회사 구성원 행 등은 auth 사용자를 지울 때 FK CASCADE 로
 * 남긴다 (회원과 떼어):
 *   - 본사가 아닌 회사의 설계 — 회사 자료다. 계약 기록이 없어도 남긴다 (withdrawal_designs 가 남길 것으로 돌려준다)
 *   - 협력업체의 고객 장부 줄, 프로젝트가 딸린 공장 · 본사 고객 줄 — auth 사용자를 지울 때 user_id 만 NULL 이 된다
 *   - 시공사례에 공개된 AI 연출컷 (source = 'ai_render' 행과 그 collection 복사본)
 *   - 결제 · 구독 기록 (결제 키는 지운다)                                        — database/withdrawal-retention.sql
 *   - 계약 기록이 있는 설계 — 고객 확인서 · 계약 시점 설계 · 시공 일정 · 시공 주소 · 수주가 딸린 설계 행 그대로,
 *     그 설계의 renders · cad 파일도. 크레딧 원장도 남긴다.                       — database/withdrawal-contract-records.sql
 *   auth 사용자를 지울 때 남은 행의 user_id 는 FK 가 NULL 로 바꾼다.
 *
 * 어느 설계를 남길지는 DB 함수 withdrawal_designs(회원) 가 정한다 (withdrawal-contract-records.sql, 회사 설계는 0008).
 * 회사의 하나뿐인 대표(active owner)는 withdrawalGate 가 먼저 본다 (worker.js, 2026-12-09 대표님):
 *   다른 구성원이 있는 팩토리 → 대표를 넘긴 뒤 (409) · 혼자이거나 정지 · 해지된 팩토리 → 팩토리를 닫고(closeCompanies) 탈퇴.
 *   팩토리의 프로젝트 · 수주 · 장부 같은 거래 기록은 지우지 않는다 — 회사 자료다.
 * 남은 유료 충전 크레딧은 paidCredits 가 센다 — 환불 금액은 DB topup_refund_quote 그대로 (새 셈법 없음).
 * 그 함수를 못 부르면 어느 설계도 지우지 않는다 — 계약 기록을 잃는 것보다 더 남기는 쪽이 안전하다.
 * 남길 AI 연출컷 복사본은 collection_posts 행으로 정한다. 그 행을 못 읽으면 collection 버킷은 건드리지 않는다.
 * collection 새 경로('p/…' · 'ai/…', DB 0052)에는 회원 폴더가 없다 — 이 회원이 주인(storage.objects.owner_id)인 파일을
 * DB 함수 collection_owned_objects 로 찾아 회원 폴더와 함께 지운다 (남길 복사본은 그대로 뺀다). 게시물 행의
 * storage_path 로 찾지 않는다 — 직접 올린 행의 경로는 회원이 적은 값이라 남의 파일을 가리킬 수 있다.
 * 그 함수를 못 부르면 새 경로 파일은 남고 기록에 남긴다 (회원 폴더는 그대로 지운다).
 * 던지지 않는다. 결과에는 수만 담는다 (경로 · 개인 정보 없음).
 */
import { UUID_RE, makePurgeContext, purgeDesignFiles, purgeSummary, purgeUserFiles } from './storage-purge.js';

/** 설계 행을 한 번에 지우는 수 (URL 길이) */
export const DESIGN_DELETE_CHUNK = 100;
/** 학습 표본을 지울 때 원본 id 를 한 번에 묶는 수 (URL 길이) */
export const SAMPLE_DELETE_CHUNK = 100;
/** 연출컷 id 를 한 번에 읽는 수 */
export const GENERATION_ID_PAGE = 1000;

function serviceHeaders(env) {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };
}

async function rest(env, path, method, body) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: serviceHeaders(env),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw new Error(`${method} ${res.status}`);
  const rows = await res.json().catch(() => null);
  return Array.isArray(rows) ? rows : [];
}

/**
 * 회원의 설계를 계약 기록이 있는 것 · 없는 것으로 나눈다.
 * @returns {Promise<{contract: string[], other: string[]}>}
 */
async function splitDesigns(env, userId) {
  const rows = await rest(env, 'rpc/withdrawal_designs', 'POST', { p_user_id: userId });
  const contract = [];
  const other = [];
  for (const r of rows) {
    if (!r || typeof r.design_id !== 'string' || !UUID_RE.test(r.design_id)) continue;
    (r.contract === true ? contract : other).push(r.design_id);
  }
  return { contract, other };
}

/** 계약 기록이 없는 설계 행을 지운다 — 이 회원의 것만. 실제로 지운 id 를 돌려준다. */
/**
 * 회원이 active owner 인 회사 중 다른 active owner 가 없는 곳.
 * 하나라도 있으면 탈퇴하지 않는다 — 대표를 넘긴 뒤 탈퇴한다. 읽지 못하면 던진다(부른 쪽이 탈퇴를 멈춘다).
 * @returns {Promise<string[]>} 그런 회사 id 들
 */
export async function soleOwnerCompanies(env, userId) {
  if (typeof userId !== 'string' || !UUID_RE.test(userId)) throw new Error('bad_user_id');
  const mine = await rest(env, `company_members?user_id=eq.${userId}&role=eq.owner&status=eq.active&select=company_id`, 'GET');
  const out = [];
  for (const r of mine) {
    if (!r || typeof r.company_id !== 'string' || !UUID_RE.test(r.company_id)) throw new Error('bad_company_id');
    const others = await rest(
      env,
      `company_members?company_id=eq.${r.company_id}&role=eq.owner&status=eq.active&user_id=neq.${userId}&select=user_id&limit=1`,
      'GET'
    );
    if (!others.length) out.push(r.company_id);
  }
  return out;
}

/** 살아 있는 구독 상태 (payments-api LIVE_SUB_STATUSES 와 같다) */
const LIVE_SUBSCRIPTION = ['active', 'past_due', 'trialing'];
/** 정지 · 해지된 팩토리 (companies.status — payments-api endCompany 가 넣는 값) */
const ENDED_COMPANY = ['suspended', 'closed'];

/**
 * 탈퇴 판정 — 이 회원이 하나뿐인 대표인 회사마다 (2026-12-09 대표님 「구성원이 있으면 대표 넘기기,
 * 혼자면(또는 해지 · 정지면) 팩토리를 닫고 탈퇴」). 아무것도 바꾸지 않는다. 읽지 못하면 던진다(부른 쪽이 탈퇴를 멈춘다).
 *
 *   협력업체가 아닌 회사(다담 공장 · 다담 본사)         → block sole_owner_hq (지금처럼 막는다)
 *   다른 active 구성원이 있고 팩토리가 정지 · 해지가 아님 → block sole_owner (plan · members — 대표 넘기기로)
 *   그 밖(혼자 · 정지 · 해지)                           → close 에 싣는다
 *     다만 다른 사람이 결제한 살아 있는 구독이 있으면      → block subscription_live
 *     (이 회원이 결제한 구독은 계정을 지울 때 DB 트리거가 해지한다 — database/withdrawal-retention.sql.
 *      남이 결제한 구독은 그 길이 없어 닫힌 팩토리로 계속 결제된다 — 구독을 먼저 해지하게 한다)
 *
 * 그리고 이 회원 카드로 결제하는, 아직 끝나지 않은 팩토리 구독이 닫히지 않는 팩토리에 남아 있으면 → block subscription_holder
 *   (대표를 넘긴 옛 대표. 계정을 지우면 트리거가 그 구독에 ended_at 을 찍어, 팩토리가 구독 없이 등급을 그대로 쓰게 된다 —
 *    payments-api 의 만료 단계는 ended_at 이 빈 구독만 본다. 그래서 막는다.
 *    새 대표가 구독을 이어받으면(payments-api POST /subscription/takeover, 2026-12-10 r1) 그 구독의 user_id 가 새 대표로
 *    바뀌어 여기에 걸리지 않는다 — 옛 대표는 그때 탈퇴할 수 있다)
 *
 * @returns {Promise<{block: null|{code: string, plan?: string|null, members?: number},
 *   close: Array<{id: string, name: string, status: string, members: number, subscription: boolean}>}>}
 */
export async function withdrawalGate(env, userId) {
  const out = { block: null, close: [] };
  for (const id of await soleOwnerCompanies(env, userId)) {
    const c = (await rest(env, `companies?id=eq.${id}&select=id,kind,name,plan,status`, 'GET'))[0];
    if (!c || c.id !== id) throw new Error('company');
    if (c.kind !== 'partner') {
      out.block = out.block || { code: 'sole_owner_hq' };
      continue;
    }
    const others = await rest(
      env,
      `company_members?company_id=eq.${id}&status=eq.active&user_id=neq.${userId}&select=id`,
      'GET'
    );
    if (others.length && !ENDED_COMPANY.includes(c.status)) {
      out.block = out.block || { code: 'sole_owner', plan: c.plan ?? null, members: others.length };
      continue;
    }
    const subs = await rest(
      env,
      `subscriptions?company_id=eq.${id}&status=in.(${LIVE_SUBSCRIPTION.join(',')})&select=id,user_id`,
      'GET'
    );
    if (subs.some((s) => !s || s.user_id !== userId)) {
      out.block = out.block || { code: 'subscription_live' };
      continue;
    }
    out.close.push({
      id,
      name: typeof c.name === 'string' ? c.name : '',
      status: c.status,
      members: others.length,
      subscription: subs.length > 0, // 이 회원이 결제한 살아 있는 구독 — 계정을 지울 때 함께 끝난다
    });
  }
  const held = await rest(
    env,
    `subscriptions?user_id=eq.${userId}&company_id=not.is.null&ended_at=is.null&select=id,company_id`,
    'GET'
  );
  const closing = new Set(out.close.map((c) => c.id));
  if (held.some((s) => !s || !closing.has(s.company_id))) out.block = out.block || { code: 'subscription_holder' };
  return out;
}

/** 닫으면 바뀌는 것이 있는 팩토리인가 — 이미 해지됐고 혼자면 바뀌는 것이 없다 (확인을 받지 않는다) */
export const closeChanges = (c) => !!c && (c.status !== 'closed' || c.members > 0);

/**
 * 팩토리를 닫는다 — 계정을 지우기 **전에** (실패하면 탈퇴를 멈추고, 같은 요청을 다시 보낼 수 있다).
 *   남은 구성원은 내보냄(removed)으로 — 대표 없는 닫힌 팩토리에 묶여 다른 팩토리에 들어가거나 새로 시작하지 못하는 일이 없게.
 *   업체는 해지(closed — 새 상태 값을 만들지 않는다). 프로젝트 · 수주 · 장부 · 충전 줄은 건드리지 않는다.
 *   이력(company_events)은 마지막에, 실패해도 던지지 않는다. 개인정보를 싣지 않는다.
 * @param {{kind?: 'member'|'admin', id?: string}} [actor] 이력에 적을 사람 — 기본은 탈퇴하는 본인
 * @returns {Promise<{closed: number, members_removed: number}>}
 */
export async function closeCompanies(env, userId, list, actor = {}) {
  const out = { closed: 0, members_removed: 0 };
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || typeof c.id !== 'string' || !UUID_RE.test(c.id)) throw new Error('bad_company_id');
    if (c.members > 0) {
      const gone = await rest(
        env,
        `company_members?company_id=eq.${c.id}&status=eq.active&user_id=neq.${userId}&select=id`,
        'PATCH',
        { status: 'removed' }
      );
      out.members_removed += gone.length;
    }
    if (c.status !== 'closed') {
      const rows = await rest(
        env,
        `companies?id=eq.${c.id}&kind=eq.partner&status=neq.closed&select=id`,
        'PATCH',
        { status: 'closed' }
      );
      out.closed += rows.length;
    }
    if (!closeChanges(c)) continue;
    try {
      await rest(env, 'company_events', 'POST', {
        company_id: c.id,
        actor_user_id: actor.id || userId,
        actor_kind: actor.kind || 'member',
        type: 'company_closed',
        subject_type: 'company',
        subject_id: c.id,
        from_status: c.status,
        to_status: 'closed',
        payload: { by: 'withdrawal', members_removed: c.members },
      });
    } catch {
      console.warn('[account] company_events: company_closed');
    }
  }
  return out;
}

const TOPUP_COLS = 'id,company_id,remaining,expires_at,refund_requested_at';

/**
 * 탈퇴하면 못 쓰게 되는 유료 충전 크레딧 (2026-12-09 대표님 「탈퇴 창에 남은 크레딧을 보이고, 환불 규칙대로 환불 신청 뒤 탈퇴」).
 *   개인 충전분(company_id 없음 · 이 회원)과, 이 탈퇴로 닫히는 팩토리의 충전분 가운데 쓸 수 있는 것(paid · 남음 · 기간 안).
 *   매달 지급 크레딧 · 구독으로 받은 크레딧은 세지 않는다 (돈 주고 충전한 것만).
 *   환불 금액은 DB 함수 topup_refund_quote 가 센다 (0093 — 7일 안 · 미사용이면 결제 금액 전부, 그 밖은 남은 크레딧 ×
 *   결제 금액 ÷ 받은 크레딧 × 산 때의 비율, 원 아래 버림). 여기서 새로 세지 않는다. 읽지 못하면 던진다.
 * @returns {Promise<{credits: number, refund_krw: number, items: Array<{id: string, scope: 'personal'|'company',
 *   remaining: number, refund_krw: number, full_cancel: boolean, requested: boolean}>}>}
 */
export async function paidCredits(env, userId, companyIds = [], nowMs = Date.now()) {
  if (typeof userId !== 'string' || !UUID_RE.test(userId)) throw new Error('bad_user_id');
  const usable = 'status=eq.paid&remaining=gt.0';
  const rows = await rest(
    env,
    `credit_topups?company_id=is.null&user_id=eq.${userId}&${usable}&select=${TOPUP_COLS}&order=paid_at.asc`,
    'GET'
  );
  for (const id of companyIds) {
    if (typeof id !== 'string' || !UUID_RE.test(id)) throw new Error('bad_company_id');
    rows.push(
      ...(await rest(env, `credit_topups?company_id=eq.${id}&${usable}&select=${TOPUP_COLS}&order=paid_at.asc`, 'GET'))
    );
  }
  const out = { credits: 0, refund_krw: 0, items: [] };
  for (const r of rows) {
    if (!r || typeof r.id !== 'string' || !UUID_RE.test(r.id)) throw new Error('bad_topup_id');
    // 기간이 끝난 충전분은 이미 쓸 수 없다 (하루 한 번 서버가 닫는다 — topup_expire)
    if (!(Date.parse(r.expires_at) > nowMs)) continue;
    const q = (await rest(env, 'rpc/topup_refund_quote', 'POST', { p_topup: r.id }))[0];
    if (!q) throw new Error('quote');
    const remaining = Number(q.remaining) || 0;
    if (!(remaining > 0)) continue;
    const refund = Number(q.amount_krw) || 0;
    out.credits += remaining;
    out.refund_krw += refund;
    out.items.push({
      id: r.id,
      scope: r.company_id ? 'company' : 'personal',
      remaining,
      refund_krw: refund,
      full_cancel: q.full_cancel === true,
      requested: !!r.refund_requested_at,
    });
  }
  return out;
}

/**
 * 가입 고객 줄 — 다담 공장(hq) · 다담 본사(platform)의 이 계정 고객 줄 중 프로젝트가 딸리지 않은 것만 지운다.
 * 프로젝트가 있으면 남긴다 (projects 가 고객을 RESTRICT 로 잡는다). 협력업체의 고객 장부 줄은 건드리지 않는다.
 * 공장을 못 찾으면 던진다. 본사는 없을 수 있다 (0017 전 DB) — 그때는 공장 줄만.
 * @returns {Promise<{deleted: number, kept: number}>}
 */
async function deleteHqCustomers(env, userId) {
  const hq = await rest(env, 'companies?kind=eq.hq&select=id', 'GET');
  const hqId = hq.length === 1 && hq[0] ? hq[0].id : null;
  if (typeof hqId !== 'string' || !UUID_RE.test(hqId)) throw new Error('hq');
  const platform = await rest(env, 'companies?kind=eq.platform&select=id', 'GET');
  if (platform.length > 1) throw new Error('platform');
  const platformId = platform.length === 1 && platform[0] ? platform[0].id : null;
  if (platformId !== null && (typeof platformId !== 'string' || !UUID_RE.test(platformId))) throw new Error('platform');
  const out = { deleted: 0, kept: 0 };
  for (const companyId of platformId ? [hqId, platformId] : [hqId]) {
    const rows = await rest(env, `customers?company_id=eq.${companyId}&user_id=eq.${userId}&select=id`, 'GET');
    for (const c of rows) {
      if (!c || typeof c.id !== 'string' || !UUID_RE.test(c.id)) continue;
      const projects = await rest(env, `projects?customer_id=eq.${c.id}&select=id&limit=1`, 'GET');
      if (projects.length) {
        out.kept += 1;
        continue;
      }
      const gone = await rest(env, `customers?id=eq.${c.id}&user_id=eq.${userId}&select=id`, 'DELETE');
      out.deleted += gone.length;
    }
  }
  return out;
}

async function deleteDesigns(env, userId, ids) {
  const deleted = [];
  let failed = 0;
  for (let i = 0; i < ids.length; i += DESIGN_DELETE_CHUNK) {
    const chunk = ids.slice(i, i + DESIGN_DELETE_CHUNK);
    try {
      const rows = await rest(env, `designs?id=in.(${chunk.join(',')})&user_id=eq.${userId}&select=id`, 'DELETE');
      const got = new Set(rows.map((r) => r && r.id));
      for (const id of chunk) if (got.has(id)) deleted.push(id);
      failed += chunk.length - got.size;
    } catch {
      failed += chunk.length;
    }
  }
  return { deleted, failed };
}

/** 이 회원의 연출컷 id 전부 — id 차례로 이어 읽는다. 읽지 못하면 던진다. */
async function generationIds(env, userId) {
  const ids = [];
  for (let after = ''; ; ) {
    const rows = await rest(
      env,
      `generations?user_id=eq.${userId}${after ? `&id=gt.${after}` : ''}&select=id&order=id.asc&limit=${GENERATION_ID_PAGE}`,
      'GET'
    );
    const page = rows.map((r) => r && r.id).filter((id) => typeof id === 'string' && UUID_RE.test(id));
    ids.push(...page);
    if (rows.length < GENERATION_ID_PAGE || !page.length) break;
    after = page[page.length - 1];
  }
  return ids;
}

/**
 * 원본 행(srcTable 의 ids)으로 만든 학습 표본을 지운다. 지운 표본 수를 돌려준다. 못 지우면 던진다.
 * 사람이 검수한 표본도 지운다 (수집이 동의를 내린 행의 표본을 지울 때와 같다 — workers/dataset-api/src/ingest.js).
 */
async function deleteSamples(env, srcTable, ids) {
  let deleted = 0;
  for (let i = 0; i < ids.length; i += SAMPLE_DELETE_CHUNK) {
    const chunk = ids.slice(i, i + SAMPLE_DELETE_CHUNK);
    const rows = await rest(env, `dataset_samples?src_table=eq.${srcTable}&src_id=in.(${chunk.join(',')})&select=sample_id`, 'DELETE');
    deleted += rows.length;
  }
  return deleted;
}

/**
 * @returns {Promise<{complete: boolean, errors: string[],
 *   posts: {upload_deleted: number, ai_render_kept: number},
 *   designs: {deleted: number, kept: number, failed: number},
 *   customers: {deleted: number, kept: number},
 *   samples: {deleted: number},
 *   files: object|null, designFiles: object|null}>}
 */
export async function prepareWithdrawal(env, userId) {
  const out = {
    complete: false,
    errors: [],
    posts: { upload_deleted: 0, ai_render_kept: 0 },
    designs: { deleted: 0, kept: 0, failed: 0 },
    customers: { deleted: 0, kept: 0 },
    samples: { deleted: 0 },
    files: null,
    designFiles: null,
  };
  if (typeof userId !== 'string' || !UUID_RE.test(userId)) {
    out.errors.push('bad_user_id');
    return out;
  }

  // 1) 남길 것 — 공개된 AI 연출컷과 그 파일
  let keep = null;
  try {
    const rows = await rest(env, `collection_posts?user_id=eq.${userId}&source=eq.ai_render&select=id,storage_path`, 'GET');
    keep = new Set(rows.map((r) => r && r.storage_path).filter(Boolean));
    out.posts.ai_render_kept = rows.length;
  } catch {
    out.errors.push('ai_render_read');
  }

  // 2) 직접 올린 시공사례 행 — 행을 먼저 지운다 (파일을 먼저 지우면 행만 남아 이미지가 깨진다)
  let gonePosts = [];
  try {
    const rows = await rest(env, `collection_posts?user_id=eq.${userId}&source=eq.upload&select=id`, 'DELETE');
    out.posts.upload_deleted = rows.length;
    gonePosts = rows.map((r) => r && r.id).filter((id) => typeof id === 'string' && UUID_RE.test(id));
  } catch {
    out.errors.push('upload_delete');
  }

  // 2-1) 학습 표본 — 이 회원의 연출컷과 방금 지운 시공사례로 만든 줄. 연출컷 행은 계정을 지울 때 사라지니 그 전에 id 를 읽는다.
  //   못 하면 표본이 남고 기록에 남긴다 (탈퇴는 한다).
  try {
    out.samples.deleted += await deleteSamples(env, 'generations', await generationIds(env, userId));
    out.samples.deleted += await deleteSamples(env, 'collection_posts', gonePosts);
  } catch {
    out.errors.push('samples');
  }

  // 3) 설계 — 계약 기록이 없는 것만 지운다. 나누지 못하면 하나도 지우지 않는다.
  let goneDesigns = [];
  try {
    const { contract, other } = await splitDesigns(env, userId);
    out.designs.kept = contract.length;
    const r = await deleteDesigns(env, userId, other);
    goneDesigns = r.deleted;
    out.designs.deleted = r.deleted.length;
    out.designs.failed = r.failed;
    if (r.failed) out.errors.push('designs_delete');
  } catch {
    out.errors.push('designs_read');
  }

  // 4) 가입 고객 줄(공장 · 본사) — 프로젝트가 없는 것만. 못 하면 줄이 남고(계정 연결만 끊김) 기록에 남긴다.
  try {
    out.customers = await deleteHqCustomers(env, userId);
  } catch {
    out.errors.push('customers');
  }

  // 5) 파일 — collection 새 경로('p/…' · 'ai/…')는 주인(owner_id)으로 찾는다 (DB 0052). 하위 요청 상한은 둘이 나눠 쓴다
  let owned = [];
  if (keep) {
    try {
      const rows = await rest(env, 'rpc/collection_owned_objects', 'POST', { p_user_id: userId });
      owned = rows.map((r) => r && r.path).filter(Boolean);
    } catch {
      out.errors.push('collection_owned_read');
    }
  }
  const ctx = makePurgeContext();
  out.files = await purgeUserFiles(
    env,
    userId,
    keep
      ? { ctx, keep: { collection: keep }, owned: { collection: owned } }
      : { ctx, skip: { collection: 'keep_unknown' } }
  );
  // 지운 설계의 renders · cad 만. 남긴(계약) 설계와 못 지운 설계의 파일은 그대로 둔다.
  out.designFiles = await purgeDesignFiles(env, goneDesigns, { ctx });

  out.complete = out.errors.length === 0 && !!out.files.ok && !!out.designFiles.ok;
  return out;
}

function bucketCounts(purge) {
  const files = {};
  for (const [name, b] of Object.entries((purge && purge.buckets) || {})) {
    files[name] = { deleted: b.deleted, failed: b.failed, ...(b.kept ? { kept: b.kept } : {}), ...(b.error ? { error: b.error } : {}) };
  }
  return files;
}

/** admin_logs.new_value 에 싣는 결과 — 지운 수 · 남긴 수 · 실패 수만 */
export function withdrawalDetail(w) {
  const files = { ...bucketCounts(w && w.files), ...bucketCounts(w && w.designFiles) };
  const fileErr = (w && w.files && w.files.error) || (w && w.designFiles && w.designFiles.error);
  return {
    complete: !!(w && w.complete),
    posts: { ...((w && w.posts) || {}) },
    designs: { ...((w && w.designs) || {}) },
    customers: { ...((w && w.customers) || {}) },
    samples: { ...((w && w.samples) || {}) },
    files,
    ...(w && w.companies ? { companies: { ...w.companies } } : {}),
    ...(w && w.paid_credits ? { paid_credits: { ...w.paid_credits } } : {}),
    ...(w && w.errors && w.errors.length ? { errors: w.errors.slice() } : {}),
    ...(fileErr ? { files_error: fileErr } : {}),
    ...((w && w.files && w.files.truncated) || (w && w.designFiles && w.designFiles.truncated) ? { truncated: true } : {}),
  };
}

/** 로그 한 줄 (경로 · 회원 id 없음) */
export function withdrawalSummary(w) {
  if (!w) return 'withdrawal: -';
  const p = w.posts || {};
  const d = w.designs || {};
  const c = w.customers || {};
  const s = w.samples || {};
  return (
    `posts: upload_deleted=${p.upload_deleted || 0} ai_render_kept=${p.ai_render_kept || 0}` +
    ` designs: deleted=${d.deleted || 0} kept=${d.kept || 0}${d.failed ? ` failed=${d.failed}` : ''}` +
    ` customers: deleted=${c.deleted || 0} kept=${c.kept || 0}` +
    ` samples: deleted=${s.deleted || 0}` +
    `${w.errors && w.errors.length ? ` errors=${w.errors.join(',')}` : ''} ${purgeSummary(w.files)}` +
    ` design-${purgeSummary(w.designFiles)} complete=${!!w.complete}`
  );
}

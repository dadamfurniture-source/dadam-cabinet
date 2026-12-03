/**
 * 앱 알림 넣기 — 업체 구독 결제 실패 · 업체 정지 (payments-api).
 *
 * 업체 대표(active owner)에게 한 사람 한 줄씩 notification_outbox 에 넣는다
 * (database/migrations/0016_app_notifications.sql). 보내기는 workflow-api 의 1분 cron 이 한다.
 *   billing_failed     정기 결제가 처음 실패해 재시도가 시작될 때
 *   company_suspended  결제가 끝내 안 돼 업체가 정지됐을 때 (그 실행에서는 결제 실패를 따로 보내지 않는다)
 *   trial_ending       첫 달 무료가 곧 끝날 때 — 7일 전 · 1일 전 (DB 0077, dedupe_key 끝에 d7 · d1)
 * 크레딧 충전 (DB 0095) — 업체 없이 그 사람 한 명에게 (notifyPerson):
 *   topup_charged       자동충전했다 (이번 달 몇 번째)
 *   topup_auto_stopped  자동충전을 멈췄다 (한 달 상한 · 결제 실패 · 대표가 아님)
 *   topup_expiring      충전 크레딧이 30일 뒤 끝난다
 * dedupe_key: kind:구독 id:대표 id[:덧붙임] — 같은 일은 한 번만 들어간다.
 * 글은 workers/workflow-api/src/push/messages.js 와 같다 (시험이 본다) — 금액 · 카드 · 업체 이름을 넣지 않는다.
 * 넣기가 실패해도 결제 처리는 그대로다 — 던지지 않고 종류 · 상태 코드만 로그에 남긴다.
 */

import { selectMany } from './supabase.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PUSH_URL = '/segan/me.html#partner';

/** 결제 실패 알림 글 (재시도 시작) */
export function billingFailedMessage() {
  return {
    title: '결제 실패',
    body: '팩토리 구독 결제가 되지 않았습니다. 결제 관리에서 결제 수단을 확인해 주세요.',
    url: PUSH_URL,
  };
}

/** 업체 정지 알림 글 */
export function companySuspendedMessage() {
  return {
    title: '팩토리 정지',
    body: '결제가 되지 않아 팩토리가 정지되었습니다. 결제 관리에서 확인해 주세요.',
    url: PUSH_URL,
  };
}

/** 무료가 곧 끝난다는 알림 글 — days 7 = 「7일 뒤」, 1 = 「내일」 (금액 · 결제일은 싣지 않는다 — 결제 관리 화면이 보여 준다) */
export function trialEndingMessage(days) {
  const when = days <= 1 ? '내일' : `${days}일 뒤`;
  return {
    title: '무료 이용 종료 예정',
    body: `무료 이용이 ${when} 끝나고 첫 결제가 진행됩니다. 결제 관리에서 결제일과 금액을 확인해 주세요.`,
    url: PUSH_URL,
  };
}

export const TOPUP_URL = '/segan/plans.html#topup';
export const TOPUP_AUTO_LIMIT = 3;

/** 자동충전했다 — threshold = 기준 크레딧, count = 이번 달 몇 번째 */
export function topupChargedMessage(threshold, count) {
  return {
    title: '크레딧 자동충전',
    body: `크레딧이 ${threshold} 아래로 내려가 자동충전했습니다. 이번 달 ${count} / ${TOPUP_AUTO_LIMIT}번.`,
    url: TOPUP_URL,
  };
}

/** 한국 날짜 「2031. 12. 2.」 */
export function kstDay(iso) {
  const d = new Date(Date.parse(iso) + 9 * 3600 * 1000);
  return `${d.getUTCFullYear()}. ${d.getUTCMonth() + 1}. ${d.getUTCDate()}.`;
}

/** 자동충전을 멈췄다 — reason limit · failed · not_owner */
export function topupAutoStoppedMessage(reason) {
  const body = {
    limit: `이번 달 자동충전 ${TOPUP_AUTO_LIMIT}번을 다 써서 더 충전하지 않습니다.`,
    failed: '자동충전 결제에 실패해 자동충전을 껐습니다. 카드를 확인해 주세요.',
    not_owner: '팩토리 대표가 아니어서 팩토리 자동충전을 껐습니다.',
  }[reason];
  return body ? { title: '크레딧 자동충전 멈춤', body, url: TOPUP_URL } : null;
}

/** 충전 크레딧이 30일 뒤 끝난다 — credits 남은 크레딧, endsOn 「2031. 12. 2.」 */
export function topupExpiringMessage(credits, endsOn) {
  return {
    title: '충전 크레딧 기간 안내',
    body: `충전 크레딧 ${Number(credits).toLocaleString('ko-KR')} 이 30일 뒤(${endsOn}) 쓸 수 있는 기간이 끝납니다.`,
    url: TOPUP_URL,
  };
}

/**
 * 한 사람에게 알림 한 줄 (업체 없이 — DB 0095 의 충전 알림 셋). 던지지 않는다.
 * @param {{ userId: string, kind: string, refId: string, dedupe: string, message: {title:string, body:string, url:string} }} n
 * @returns {Promise<number>} 넣으려고 보낸 줄 수 (0 · 1)
 */
export async function notifyPerson(env, { userId, kind, refId, dedupe, message }) {
  try {
    if (!UUID_RE.test(String(userId)) || !message) return 0;
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/notification_outbox?on_conflict=dedupe_key`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=ignore-duplicates,return=minimal',
      },
      body: JSON.stringify([
        {
          user_id: userId,
          company_id: null,
          kind,
          title: message.title,
          body: message.body,
          url: message.url,
          ref_id: UUID_RE.test(String(refId)) ? refId : null,
          dedupe_key: `${kind}:${dedupe}:${userId}`.slice(0, 200),
        },
      ]),
    });
    if (!res.ok) {
      console.warn('[payments] notification_outbox:', kind, res.status);
      return 0;
    }
    return 1;
  } catch (e) {
    console.warn('[payments] notification_outbox:', kind, e && e.statusCode ? e.statusCode : 'error');
    return 0;
  }
}

/**
 * 업체 대표들에게 알림 한 줄씩. 던지지 않는다.
 * @param {{ companyId: string, kind: 'billing_failed'|'company_suspended'|'trial_ending', refId: string,
 *           suffix?: string|null, message: {title:string, body:string, url:string} }} n
 * @returns {Promise<number>} 넣으려고 보낸 줄 수
 */
export async function notifyCompanyOwners(env, { companyId, kind, refId, suffix = null, message }) {
  try {
    if (!UUID_RE.test(String(companyId)) || !UUID_RE.test(String(refId)) || !message) return 0;
    const owners =
      (await selectMany(env, 'company_members', {
        company_id: `eq.${companyId}`,
        role: 'eq.owner',
        status: 'eq.active',
        select: 'user_id',
      })) || [];
    const ids = [...new Set(owners.map((m) => m.user_id))].filter((id) => UUID_RE.test(String(id)));
    if (!ids.length) return 0;
    const rows = ids.map((userId) => ({
      user_id: userId,
      company_id: companyId,
      kind,
      title: message.title,
      body: message.body,
      url: message.url,
      ref_id: refId,
      dedupe_key: `${kind}:${refId}:${userId}${suffix ? `:${suffix}` : ''}`,
    }));
    const res = await fetch(
      `${env.SUPABASE_URL}/rest/v1/notification_outbox?on_conflict=dedupe_key`,
      {
        method: 'POST',
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=ignore-duplicates,return=minimal',
        },
        body: JSON.stringify(rows),
      }
    );
    if (!res.ok) {
      console.warn('[payments] notification_outbox:', kind, res.status);
      return 0;
    }
    return rows.length;
  } catch (e) {
    console.warn(
      '[payments] notification_outbox:',
      kind,
      e && e.statusCode ? e.statusCode : 'error'
    );
    return 0;
  }
}

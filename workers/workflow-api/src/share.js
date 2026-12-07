/**
 * 고객 공유 링크 — 토큰 발급 / 검증 / PIN.
 *
 * 위협 모델: 링크는 카카오톡·문자로 전달되므로 "링크를 가진 사람"이
 * 곧 접근 권한이다. 토큰 강도로는 단톡방 재공유를 막을 수 없다.
 * 그래서 토큰은 추측 불가에만 쓰고, 실제 방어는 PIN + 만료 + 열람 흔적이다.
 */

import { pepperedHash } from './util/hash.js';

const TOKEN_BYTES = 32;
const PIN_MAX_FAIL = 5;
const PIN_LOCK_MINUTES = 30;

/** base64url (패딩 없음). */
function toBase64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * 공유 토큰 생성. 32바이트 랜덤 → 43자 base64url.
 * 평문은 발급 응답에서 1회만 반환하고 DB 에는 해시만 저장한다.
 */
export function generateShareToken() {
  const bytes = new Uint8Array(TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export function hashShareToken(env, token) {
  return pepperedHash(env.SHARE_TOKEN_PEPPER, 'share', token);
}

/** PIN 은 문서별로 다른 해시가 되도록 documentId 를 함께 섞는다. */
export function hashAccessPin(env, documentId, pin) {
  return pepperedHash(env.SHARE_TOKEN_PEPPER, 'pin', documentId, String(pin));
}

/** 접근 로그용 IP 해시. 원본 IP 는 저장하지 않는다. */
export async function hashIp(env, request) {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For') ||
    '';
  if (!ip) return null;
  return pepperedHash(env.IP_HASH_SALT, 'ip', ip.split(',')[0].trim());
}

/**
 * 공유 링크 URL.
 *
 * ★ 토큰을 쿼리스트링이 아니라 **fragment** 에 싣는다.
 *   쿼리스트링이면 (a) 카카오톡/문자의 링크 미리보기 크롤러가 토큰이 담긴 URL 을
 *   요청해 그 로그에 남고, (b) 고객이 페이지를 열 때 Referer 헤더로 새어 나가고,
 *   (c) Cloudflare/Pages 액세스 로그에 영구 기록된다.
 *   fragment 는 서버로 전송되지 않는다. confirm.html 의 JS 가 location.hash 를
 *   읽어 X-Share-Token 헤더로 실어 보낸다.
 */
export function buildShareUrl(env, token) {
  const base = (env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  return `${base}/confirm.html#t=${token}`;
}

/**
 * 고객 전용 링크 (프로젝트마다 하나 — src/customer-link.js, DB 0099) 토큰 해시.
 * 확인서 공유 토큰과 같은 pepper 를 쓰되 'customer-link' 로 갈라, 한쪽 토큰으로 다른 쪽을 열 수 없게 한다.
 */
export function hashCustomerLinkToken(env, token) {
  return pepperedHash(env.SHARE_TOKEN_PEPPER, 'customer-link', token);
}

/** 고객 전용 링크 시크릿(env.CUSTOMER_LINK_SECRET)의 가장 짧은 길이 — 이보다 짧으면 없는 것으로 본다 (짧은 값은 맞혀 볼 수 있다) */
export const CUSTOMER_LINK_SECRET_MIN = 32;
const LINK_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 고객 전용 링크 주소를 다시 보여 줄 수 있나 — 시크릿이 있고 충분히 길다 */
export function customerLinkReshowOn(env) {
  const secret = env && typeof env.CUSTOMER_LINK_SECRET === 'string' ? env.CUSTOMER_LINK_SECRET : '';
  return secret.length >= CUSTOMER_LINK_SECRET_MIN;
}

/**
 * 고객 전용 링크 토큰을 링크 id 에서 다시 셈한다 (2026-12-07 대표님 「같은 주소를 언제든 다시 복사」 — DB 변경 없이).
 *   토큰 = HMAC-SHA256(key = env.CUSTOMER_LINK_SECRET, 메시지 = 'customer-link/v1:' + 링크 id) → 43자 base64url (무작위 토큰과 같은 모양).
 *   DB 에는 지금처럼 해시(hashCustomerLinkToken)만 남는다 — 주소는 시크릿을 가진 서버만 다시 만들 수 있다.
 *   새 링크를 만들면 id 가 달라져 토큰도 달라진다 (앞 링크는 닫힌다).
 * 시크릿이 없거나 짧으면 · id 가 UUID 가 아니면 null — 그때는 예전처럼 무작위 토큰(한 번만 보임)을 쓴다.
 * 시크릿 값 · 토큰은 로그에 남기지 않는다.
 */
export async function deriveCustomerLinkToken(env, linkId) {
  const id = String(linkId || '').toLowerCase();
  if (!customerLinkReshowOn(env) || !LINK_ID_RE.test(id)) return null;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(env.CUSTOMER_LINK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(`customer-link/v1:${id}`));
  return toBase64Url(new Uint8Array(mac));
}

/**
 * 고객 전용 링크 URL — 앱의 고객 화면 segan/customer.html. buildShareUrl 과 같은 까닭으로 토큰은 fragment(#t=) 에 싣는다.
 * 화면은 location.hash 를 읽어 POST 본문 { token } 으로 보낸다 (주소 · 로그에 남지 않게).
 */
export function buildCustomerLinkUrl(env, token) {
  const base = (env.PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  return `${base}/segan/customer.html#t=${token}`;
}

export function shareExpiryIso(env, validDays) {
  const days =
    Number(validDays) > 0
      ? Number(validDays)
      : parseInt(env.SHARE_LINK_TTL_DAYS || '14', 10) || 14;
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

/** 열람 가능 여부. 사유를 함께 돌려주어 호출부가 상태코드를 정한다. */
export function checkAccessible(doc, now = new Date()) {
  if (!doc) return { ok: false, reason: 'not_found', status: 404 };
  if (doc.status === 'revoked') return { ok: false, reason: 'revoked', status: 410 };
  if (doc.status === 'superseded') return { ok: false, reason: 'superseded', status: 410 };
  if (doc.expires_at && new Date(doc.expires_at) < now) {
    return { ok: false, reason: 'expired', status: 410 };
  }
  return { ok: true };
}

/** PIN 잠금 상태인지. */
export function isPinLocked(doc, now = new Date()) {
  if (!doc.pin_locked_at) return false;
  const until = new Date(doc.pin_locked_at).getTime() + PIN_LOCK_MINUTES * 60 * 1000;
  return now.getTime() < until;
}

/**
 * PIN 검증 결과를 계산한다 (DB 쓰기는 호출부가 한다).
 *
 * @returns {{ok:boolean, reason?:string, status?:number, patch?:Object}}
 *   patch 는 문서에 적용할 실패 카운트/잠금 갱신.
 */
export async function verifyPin(env, doc, suppliedPin, now = new Date()) {
  // PIN 이 설정되지 않은 문서는 열람에 PIN 을 요구하지 않는다
  if (!doc.access_pin_hash) return { ok: true };

  if (isPinLocked(doc, now)) {
    return { ok: false, reason: 'pin_locked', status: 429 };
  }

  if (!suppliedPin) {
    return { ok: false, reason: 'pin_required', status: 401 };
  }

  const supplied = await hashAccessPin(env, doc.id, suppliedPin);
  if (supplied === doc.access_pin_hash) {
    // 성공하면 실패 카운트를 초기화한다
    return {
      ok: true,
      patch: doc.pin_fail_count > 0 ? { pin_fail_count: 0, pin_locked_at: null } : null,
    };
  }

  const fails = (doc.pin_fail_count || 0) + 1;
  const patch = { pin_fail_count: fails };
  if (fails >= PIN_MAX_FAIL) patch.pin_locked_at = now.toISOString();

  return {
    ok: false,
    reason: fails >= PIN_MAX_FAIL ? 'pin_locked' : 'pin_invalid',
    status: fails >= PIN_MAX_FAIL ? 429 : 401,
    patch,
  };
}

/** 고객명 마스킹 — 공유 문서에는 마스킹본만 싣는다. */
export function maskName(name) {
  const s = String(name || '').trim();
  if (!s) return '';
  if (s.length === 1) return s;
  if (s.length === 2) return `${s[0]}*`;
  return `${s[0]}${'*'.repeat(s.length - 2)}${s[s.length - 1]}`;
}

export const PIN_POLICY = { maxFail: PIN_MAX_FAIL, lockMinutes: PIN_LOCK_MINUTES };

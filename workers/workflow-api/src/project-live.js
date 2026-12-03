/**
 * 프로젝트 목록에서 휴지통 줄 빼기 (2026-12-03 휴지통, DB 0096 — src/company-trash.js).
 * 목록 · 할 일 · 달력 · 고객 화면이 프로젝트를 읽을 때 조건에 얹는다: { ...(await liveProjects(env)) }.
 */

import { selectMany } from './supabase.js';
import { isMissingRelation } from './work-order-data.js';

let liveReadyAt = 0;
let liveReady = false;
/** 휴지통 칸(DB 0096)을 다시 묻는 간격 — 적용 전이면 1분마다 다시 본다, 적용되면 그대로 */
const LIVE_RECHECK_MS = 60 * 1000;

/**
 * 프로젝트 목록이 휴지통 줄을 빼는 조건 — DB 0096 뒤에는 { trashed_at: 'is.null' }, 전에는 {} (예전 목록 그대로).
 * 한 번 「있다」고 보면 그 isolate 에서는 다시 묻지 않는다. 다른 오류는 던진다.
 */
export async function liveProjects(env, nowMs = Date.now()) {
  if (liveReady) return { trashed_at: 'is.null' };
  if (nowMs - liveReadyAt < LIVE_RECHECK_MS) return {};
  liveReadyAt = nowMs;
  try {
    await selectMany(env, 'projects', { select: 'id,trashed_at', limit: '1' });
    liveReady = true;
    return { trashed_at: 'is.null' };
  } catch (e) {
    if (isMissingRelation(e)) return {};
    throw e;
  }
}

/** 시험용 — 판정 기억을 비운다 */
export function clearLiveCache() {
  liveReady = false;
  liveReadyAt = 0;
}

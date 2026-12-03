/**
 * 상판 조사 참고가 읽기 (2026-12-03 대표님 「PT, PB, MDF, 인조대리석, 엔지니어 스톤, 세라믹 … 각 색상정보 및 가격 서칭 조사해서 DB에 저장」 ·
 *   질문 창 「견적 산출 시 사용」) — 앱 materials 상판 줄(category countertop, 쓰는 것만)의 코드 · 재질 · 참고가.
 *   표 모양 · 고르는 차례는 price-resolve.js topCatalogOf · resolveTopPrice.
 *   DB 0091(top_material · ref_price_per_m) 적용 전이면 칸이 없어 읽기가 실패한다 → null (예전 셈 — 생산 설정 인조대리석만). 다른 실패도 null.
 */

import { selectMany, DbError } from './supabase.js';
import { topCatalogOf } from './price-resolve.js';

/** @returns {Promise<ReturnType<typeof topCatalogOf>|null>} */
export async function topCatalogFor(env) {
  try {
    const rows = await selectMany(env, 'materials', {
      category: 'eq.countertop',
      is_active: 'eq.true',
      select: 'code,top_material,ref_price_per_m',
      limit: '1000',
    });
    return topCatalogOf(rows || []);
  } catch (e) {
    // 표를 못 읽어도 견적 · BOM 요약을 막지 않는다 — 예전 셈으로
    if (!(e instanceof DbError)) console.error('top catalog unavailable:', e && e.message);
    return null;
  }
}

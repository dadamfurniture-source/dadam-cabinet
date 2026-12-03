/**
 * 단가 고르기 — 간편 플래너 BOM 요약(planner-prices.js POST /planner/prices)과 고객 견적(snapshots.js → quote-sheet.js)이 같이 쓴다
 *   (2026-12-03 대표님 「고객 견적 자재 = BOM 요약과 같게」 — 견적 정확도 2단계).
 *
 *   차례 — 색까지 맞는 가격표 값이 있으면 그것, 없으면 재고 단가, 없으면 생산 설정 단가, 다 없으면 단가 없음:
 *     0) 자재 가격표 (price-lists.js listBoardPrice) — 판재만. 용도(kind) · 색이 맞고 값이 하나로 정해질 때 (source 'list')
 *     1) 재고 — 자재 잇기로 이어진 품목의 단가 (판재 `B|재질|두께` · 철물 `H|분류|이름`, stock-needs.js 키) (source 'stock')
 *     2) 생산 설정 quote — 판재 boardPriceKeyOf · 철물 HARDWARE_PRICE_KEYS · 엣지 0.6T · 상판 인조대리석 (source 'settings')
 *     3) 단가 없음 — { unit_price: null, unit: null, source: null } (값을 지어내지 않는다)
 *
 * 순수 함수 — DB 를 읽지 않는다. 재고 Map · 가격표 줄 · 생산 설정 quote 는 부르는 쪽이 읽어 넘긴다.
 * 부자재(철물 · 부속 카탈로그 — 3단계)는 resolveHardwarePrice 의 재고 다음 자리에 들어갈 몫이다 (지금은 없다).
 */

import { boardAskOf, boardGroupsOf, boardPriceKeyOf, edgeLinesOf, hardwareLinesOf, HARDWARE_PRICE_KEYS } from './quote-sheet.js';
import { boardKey, hardwareKey } from './stock-needs.js';
import { listBoardPrice } from './price-lists.js';

/** 생산 설정의 엣지 단가가 가리키는 엣지 두께 (standards.js DEFAULT_QUOTE.edgeRoll — 0.6T PVC) */
export const SETTINGS_EDGE_T = 0.6;
/** 생산 설정의 상판 단가가 가리키는 재질 (standards.js DEFAULT_QUOTE.countertopPerMeter — 인조대리석 매입 + 시공) */
export const SETTINGS_TOP_MATERIAL = '인조대리석';

export const priceOf = (v) => {
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : null;
};

/** 줄 하나의 단가 — 재고가 먼저, 없으면 생산 설정, 둘 다 없으면 단가 없음 */
export function pick(stock, settings) {
  if (stock) return { unit_price: stock.unit_price, unit: stock.unit, source: 'stock' };
  if (settings && settings.unit_price !== null) return { unit_price: settings.unit_price, unit: settings.unit, source: 'settings' };
  return { unit_price: null, unit: null, source: null };
}

/** 생산 설정 quote 의 한 칸 → { unit_price, unit } (값이 없으면 null) */
function settingOf(Q, key, unit) {
  const p = key ? priceOf((Q || {})[key]) : null;
  return p === null ? null : { unit_price: p, unit };
}

/**
 * 판재 한 줄 (원장 1장) — { unit_price, unit, source }.
 * @param {{stock: Map, quote: object, listItems?: object[]}} ctx
 * @param {{material:string, thickness:number, kind?:string, color?:string}} r  kind = body · back · door, color = 몸통 · 우라는 색 이름 · 도어는 공급사 코드
 */
export function resolveBoardPrice(ctx, { material, thickness, kind, color }) {
  const listed = listBoardPrice(ctx.listItems || [], { kind, thickness, color });
  if (listed) return { unit_price: listed.unit_price, unit: listed.unit, source: 'list' };
  const key = boardKey(material, thickness);
  return pick(key ? ctx.stock.get(key.key) : null, settingOf(ctx.quote, boardPriceKeyOf(material, thickness), '장'));
}

/** 철물 한 줄 (개당) — 재고 → 생산 설정 다섯 분류 */
export function resolveHardwarePrice(ctx, { category, item }) {
  const key = hardwareKey(category, item);
  return pick(key ? ctx.stock.get(key.key) : null, settingOf(ctx.quote, HARDWARE_PRICE_KEYS[category], '개'));
}

/** 엣지 한 줄 (m당) — 생산 설정 0.6T 만 (1롤 값 ÷ 롤 길이, 1전 단위) */
export function resolveEdgePrice(ctx, { t }) {
  const Q = ctx.quote || {};
  const rollMeters = priceOf(Q.edgeRollMeters);
  const rollPrice = priceOf(Q.edgeRoll);
  const perMeter = rollMeters && rollPrice !== null ? { unit_price: Math.round((rollPrice / rollMeters) * 100) / 100, unit: 'm' } : null;
  return pick(null, Number(t) === SETTINGS_EDGE_T ? perMeter : null);
}

/** 석재 상판 한 줄 (m당) — 생산 설정 인조대리석만 */
export function resolveTopPrice(ctx, { material }) {
  return pick(null, material === SETTINGS_TOP_MATERIAL ? settingOf(ctx.quote, 'countertopPerMeter', 'm') : null);
}

/** 동결 단가 모양 판 — quote_payload.prices_used.v */
export const QUOTE_PRICES_VERSION = 1;

/**
 * 고객 견적에 박을 단가 (순수) — 재단 배치 원장 묶음 · 철물 줄 · 엣지 두께마다 위 차례로 고른 값.
 *   스냅샷을 만들 때 한 번 고르고 quote_payload.prices_used 로 박는다 — 다시 계산(미리보기)해도 그 값이라 가격표가 바뀌어도 금액이 그대로다.
 *   견적은 quote-sheet.js calculateSheetQuote({ prices }) 가 수량 × 이 단가로 셈한다.
 * @param {{stock: Map, quote: object, listItems?: object[]}} ctx
 * @param {{bom: object, cutPlan: object|null, vendorCodeOf?: (code:string)=>string}} input  vendorCodeOf = 설계 도어 색 코드 → 공급사 코드 (앱 materials.vendor_code)
 */
export function quotePricesOf(ctx, { bom, cutPlan, vendorCodeOf }) {
  const groups = boardGroupsOf(cutPlan) || [];
  return {
    v: QUOTE_PRICES_VERSION,
    boards: groups.map((g) => {
      const ask = boardAskOf(g, vendorCodeOf);
      return { key: g.key, material: g.material, thickness: g.thickness, kind: g.kind, color: g.color || null,
        ask_kind: ask.kind, ask_color: ask.color || null, ...resolveBoardPrice(ctx, ask) };
    }),
    hardware: hardwareLinesOf(bom).map((h) => ({ category: h.category, item: h.item, ...resolveHardwarePrice(ctx, h) })),
    edge: edgeLinesOf(bom).map((e) => ({ t: e.t, ...resolveEdgePrice(ctx, e) })),
  };
}

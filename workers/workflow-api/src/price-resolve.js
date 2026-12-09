/**
 * 단가 고르기 — 간편 플래너 BOM 요약(planner-prices.js POST /planner/prices)과 고객 견적(snapshots.js → quote-sheet.js)이 같이 쓴다
 *   (2026-12-03 대표님 「고객 견적 자재 = BOM 요약과 같게」 — 견적 정확도 2단계).
 *
 *   차례 — 색까지 맞는 가격표 값이 있으면 그것, 없으면 재고 단가, 없으면 생산 설정 단가, 다 없으면 단가 없음:
 *     0) 자재 가격표 (price-lists.js listBoardPrice) — 판재만. 용도(kind) · 색이 맞고 값이 하나로 정해질 때 (source 'list')
 *     1) 재고 — 자재 잇기로 이어진 품목의 단가 (판재 `B|재질|두께` · 철물 `H|분류|이름`, stock-needs.js 키) (source 'stock')
 *     1½) 철물만 — 철물 · 부속 카탈로그에서 그 분류에 「견적에 사용」으로 고른 상품 (매입가 → 참고가, catalog-prices.js) (source 'catalog')
 *         (2026-12-03 대표님 「부자재 값은 철물 · 부속 카탈로그에서」 — 견적 정확도 3단계, DB 0091)
 *     2) 생산 설정 quote — 판재 boardPriceKeyOf · 철물 hardwarePriceKeyOf (12 분류 + C찬넬 막대 색 넷 · 꺽쇠 · 마감캡, 새 칸은 0 = 단가 없음 — C찬넬 조각 줄은 값 없음) · 엣지 0.6T · 1T (1T 는 0 = 단가 없음) · 상판 인조대리석 (source 'settings')
 *     상판은 따로 — 생산 설정(재질마다 — 세라믹은 원장 1장) → 고른 상판 색의 조사 참고가 → 그 재질 조사 참고가의 가운데 값 (source 'catalog', resolveTopPrice)
 *     철물 가운데 공장에서 직접 만드는 줄(SELF_MADE_HARDWARE — 손잡이 목찬넬)은 차례를 타지 않는다 — 값 0 · source 'self' (2026-12-08 대표님)
 *     손잡이 C찬넬 줄(C_CHANNEL_HANDLE)도 차례를 타지 않는다 — 값 0 · source 'included' (값은 C찬넬 막대 · 꺽쇠 · 마감캡 줄, 2026-12-09 대표님)
 *     3) 단가 없음 — { unit_price: null, unit: null, source: null } (값을 지어내지 않는다)
 *
 * 순수 함수 — DB 를 읽지 않는다. 재고 Map · 가격표 줄 · 생산 설정 quote 는 부르는 쪽이 읽어 넘긴다.
 * 카탈로그 「견적에 사용」 Map(분류 → { part_id, part_name, unit_price }) 도 부르는 쪽이 읽어 ctx.catalog 로 넘긴다 (없으면 빈 것).
 */

import { boardAskOf, boardGroupsOf, boardPriceKeyOf, bomTopGroups, edgeLinesOf, hardwarePriceKeyOf, isCChannelBar, pricedHardwareLinesOf, ZERO_IS_EMPTY_HW_KEYS } from './quote-sheet.js';
import { boardKey, hardwareKey } from './stock-needs.js';
import { listBoardPrice } from './price-lists.js';
import { topSheetsOf } from './top-sheets.js';

/** 생산 설정의 엣지 단가가 가리키는 엣지 두께 (standards.js DEFAULT_QUOTE.edgeRoll — 0.6T PVC) */
export const SETTINGS_EDGE_T = 0.6;
/**
 * 엣지 두께 → 생산 설정 칸 (1롤 값 · 1롤 길이). 여기 없는 두께는 단가 없음.
 *   1T (2026-12-07 대표님 「1T 단가 칸 생산설정에 만들어」) 는 0 이면 아직 안 적은 것 — 0.6T 는 예전처럼 칸 값 그대로.
 */
export const EDGE_SETTING_KEYS = Object.freeze([
  Object.freeze({ t: SETTINGS_EDGE_T, roll: 'edgeRoll', meters: 'edgeRollMeters', zeroIsEmpty: false }),
  Object.freeze({ t: 1, roll: 'edgeRoll1T', meters: 'edgeRoll1TMeters', zeroIsEmpty: true }),
]);
/** 생산 설정의 상판 단가가 가리키는 재질 (standards.js DEFAULT_QUOTE.countertopPerMeter — 인조대리석 매입 + 시공) */
export const SETTINGS_TOP_MATERIAL = '인조대리석';
/**
 * 상판 재질 → 생산 설정 칸 · 단위 (2026-12-03 대표님 「세라믹은 1장당 가격으로 책정하고 나머지 상판은 m당 책정」).
 *   인조대리석 밖의 칸은 0 이면 아직 안 적은 것 (조사 참고가로 넘어간다). 세라믹은 원장 1장 값 — 장수는 top-sheets.js 로 센다.
 */
export const TOP_SETTING_KEYS = Object.freeze({
  '인조대리석': 'countertopPerMeter',
  '엔지니어드 스톤': 'stoneTopPerMeter',
  '세라믹': 'ceramicSlab',
  'PT': 'ptTopPerMeter',
  'MDF': 'mdfTopPerMeter',
  'PB': 'pbTopPerMeter',
});
/** 장 단위로 셈하는 상판 재질 */
export const TOP_SLAB_MATERIAL = '세라믹';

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

/**
 * 공장에서 직접 만드는 철물 줄 — 사 오는 값이 없다 (2026-12-08 대표님 「목찬넬은 단가가 없음. 공장자체 제작임」).
 *   엔진은 목찬넬을 손잡이 철물 줄(도어 수만큼)로도 내지만, 판재는 BOM 자재 줄(목찬넬 EP)로 따로 나가 원장 값에 이미 들어 있다.
 *   그래서 값 0 · source 'self' — 「단가 없음」으로 세지 않고, 손잡이 분류의 카탈로그 「견적에 사용」 상품 · 생산 설정 손잡이 칸도 타지 않는다.
 */
export const SELF_MADE_HARDWARE = Object.freeze([Object.freeze({ category: '손잡이', item: '목찬넬' })]);
export function isSelfMadeHardware(category, item) {
  const c = String(category || '').trim();
  const i = String(item || '').trim();
  return SELF_MADE_HARDWARE.some((h) => h.category === c && h.item === i);
}

/**
 * 손잡이 C찬넬 줄 — 엔진이 C찬넬 품목의 손잡이 수(도어 수)로 내는 줄. 값은 C찬넬 막대 · 꺽쇠 · 마감캡 줄로 받는다 (2026-12-09 대표님) —
 *   값 0 · source 'included', 「단가 없음」으로 세지 않고 손잡이 카탈로그 상품 · 생산 설정 손잡이 칸 · 재고 단가도 타지 않는다 (목찬넬 SELF_MADE_HARDWARE 와 같은 길).
 */
export const C_CHANNEL_HANDLE = Object.freeze({ category: '손잡이', item: 'C찬넬' });
export function isCChannelHandle(category, item) {
  return String(category || '').trim() === C_CHANNEL_HANDLE.category && String(item || '').trim() === C_CHANNEL_HANDLE.item;
}

/**
 * 철물 한 줄 (개당) — 재고 → 카탈로그 「견적에 사용」 → 생산 설정 (엔진 철물 분류 모두, 새 분류는 0 이면 건너뜀) → 단가 없음.
 *   카탈로그에서 고른 상품이면 part_id · part_name 을 같이 준다 (값이 없는 상품이면 그 다음 차례로 넘어간다).
 *   color = C찬넬 막대의 색 (pricedHardwareLinesOf · 또는 spec — 그 색 칸, 모르는 색 · 없음은 실버 칸)
 */
export function resolveHardwarePrice(ctx, { category, item, color, spec }) {
  if (isSelfMadeHardware(category, item)) return { unit_price: 0, unit: '개', source: 'self' };
  if (isCChannelHandle(category, item)) return { unit_price: 0, unit: '개', source: 'included' };
  const key = hardwareKey(category, item);
  const stock = key ? ctx.stock.get(key.key) : null;
  const cat = !stock && ctx.catalog instanceof Map ? ctx.catalog.get(String(category || '').trim()) : null;
  if (cat && cat.unit_price !== null && cat.unit_price !== undefined) {
    return { unit_price: cat.unit_price, unit: '개', source: 'catalog', part_id: cat.part_id, part_name: cat.part_name };
  }
  const hk = hardwarePriceKeyOf(category, item, color || spec);
  const setting = hk && ZERO_IS_EMPTY_HW_KEYS.includes(hk) && priceOf((ctx.quote || {})[hk]) === 0 ? null : settingOf(ctx.quote, hk, '개');
  return pick(stock, setting);
}

/** 엣지 한 줄 (m당) — 생산 설정에 칸이 있는 두께만 (EDGE_SETTING_KEYS — 0.6T · 1T. 1롤 값 ÷ 그 롤 길이, 1전 단위) */
export function resolveEdgePrice(ctx, { t }) {
  const Q = ctx.quote || {};
  const k = EDGE_SETTING_KEYS.find((e) => e.t === Number(t));
  if (!k) return pick(null, null);
  const rollMeters = priceOf(Q[k.meters]);
  const rollPrice = priceOf(Q[k.roll]);
  const entered = rollPrice !== null && !(k.zeroIsEmpty && rollPrice === 0);
  return pick(null, rollMeters && entered ? { unit_price: Math.round((rollPrice / rollMeters) * 100) / 100, unit: 'm' } : null);
}

/**
 * 상판 조사 참고가 표 (2026-12-03 대표님 「각 색상정보 및 가격 서칭 조사해서 DB에 저장」 · 질문 창 「견적 산출 시 사용」) —
 *   앱 materials 상판 줄(category countertop)의 재질 top_material · 참고가 ref_price_per_m (원/m, 깊이 600 · 가공 포함 — DB 0091).
 *   참고가가 없는 줄은 건너뛴다. 재질마다 가운데 값(짝수면 두 가운데의 평균, 원 단위)은 색을 안 골랐거나 그 색에 값이 없을 때 쓴다.
 * @param {Array<{code:string, top_material?:string|null, ref_price_per_m?:number|null}>} rows
 * @returns {{byCode: Map<string, {material:string|null, price:number}>, byMaterial: Map<string, number>}}
 */
export function topCatalogOf(rows) {
  const byCode = new Map();
  const lists = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    const price = priceOf(r && r.ref_price_per_m);
    if (!r || typeof r.code !== 'string' || price === null || price <= 0) continue;
    const material = typeof r.top_material === 'string' && r.top_material.trim() ? r.top_material.trim() : null;
    byCode.set(r.code, { material, price });
    if (material) lists.set(material, [...(lists.get(material) || []), price]);
  }
  const byMaterial = new Map([...lists].map(([m, list]) => {
    const s = [...list].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return [m, s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2)];
  }));
  return { byCode, byMaterial };
}

/**
 * 상판 한 줄 — 생산 설정(그 재질 칸 — 팩토리가 공급처에서 받은 값) → 고른 색의 조사 참고가 → 그 재질 조사 참고가의 가운데 값 → 단가 없음.
 *   조사 참고가는 시중 값(m당)이라 팩토리가 적은 값이 먼저다. 인조대리석은 예전처럼 칸 값 그대로(0 도), 다른 재질은 0 이면 안 적은 것.
 *   세라믹 (원장 1장 값): pieces(상판 조각 [길이, 깊이] mm)를 생산 설정 원장(ceramicSlabLength × ceramicSlabWidth)에 놓아 장수를 센다 →
 *     { unit_price, unit: '장', qty: 장수, slab }. 조각이 없거나 셀 수 없으면 생산 설정 값을 쓰지 않고 조사 참고가(m당)로 넘어간다.
 *   조사 표(ctx.topCatalog)가 없으면 생산 설정만. 색의 재질이 설계 재질과 다르면 그 색 값은 쓰지 않는다.
 */
export function resolveTopPrice(ctx, { material, color, pieces }) {
  const key = TOP_SETTING_KEYS[material];
  const Q = ctx.quote || {};
  if (material === TOP_SLAB_MATERIAL) {
    const p = priceOf(Q[key]);
    const slab = { length: Number(Q.ceramicSlabLength), width: Number(Q.ceramicSlabWidth) };
    const qty = p !== null && p > 0 ? topSheetsOf(pieces, slab) : null;
    if (qty) return { unit_price: p, unit: '장', qty, slab, source: 'settings' };
  } else if (key) {
    const set = settingOf(Q, key, 'm');
    if (set && (material === SETTINGS_TOP_MATERIAL || set.unit_price > 0)) return { ...set, source: 'settings' };
  }
  const cat = ctx.topCatalog || null;
  const row = cat && color ? cat.byCode.get(color) : null;
  if (row && (!row.material || row.material === material)) return { unit_price: row.price, unit: 'm', source: 'catalog' };
  const mid = cat ? cat.byMaterial.get(material) : undefined;
  if (mid !== undefined) return { unit_price: mid, unit: 'm', source: 'catalog' };
  return { unit_price: null, unit: null, source: null };
}

/**
 * 동결 단가 모양 판 — quote_payload.prices_used.v
 *   1 (12-03 2단계) 판재 · 철물 · 엣지. 2 (12-03 3단계) + 철물 카탈로그 출처 · fixtures (설비 상품 단가 — 이 칸이 있어야 설비를 상품 값으로 센다)
 *   3 (12-03 상판 재질마다 원가) tops 에 단가가 없는 품목은 「단가 없음」 줄 (2 까지는 예전처럼 인조대리석 단가) · 세라믹은 장 단위(qty)
 */
export const QUOTE_PRICES_VERSION = 3;

/**
 * 고객 견적에 박을 단가 (순수) — 재단 배치 원장 묶음 · 철물 줄 · 엣지 두께마다 위 차례로 고른 값.
 *   스냅샷을 만들 때 한 번 고르고 quote_payload.prices_used 로 박는다 — 다시 계산(미리보기)해도 그 값이라 가격표가 바뀌어도 금액이 그대로다.
 *   견적은 quote-sheet.js calculateSheetQuote({ prices }) 가 수량 × 이 단가로 셈한다.
 * @param {{stock: Map, quote: object, listItems?: object[], catalog?: Map}} ctx
 * @param {{bom: object, cutPlan: object|null, vendorCodeOf?: (code:string)=>string, design?: object, fixtures?: object[]}} input  vendorCodeOf = 설계 도어 색 코드 → 공급사 코드 (앱 materials.vendor_code)
 *   tops = BOM 상판 줄이 있는 품목마다 { index, material, color, 단가 } (2026-12-03 — 색은 품목 사양 topColor). 이 칸이 없는 동결본은 예전 셈.
 *   fixtures = 설비 상품 단가 (catalog-prices.js fixturePriceOf 목록 — 설계에서 고른 상품마다) — 그대로 박는다
 */
export function quotePricesOf(ctx, { bom, cutPlan, vendorCodeOf, design, fixtures = [] }) {
  const groups = boardGroupsOf(cutPlan) || [];
  return {
    v: QUOTE_PRICES_VERSION,
    boards: groups.map((g) => {
      const ask = boardAskOf(g, vendorCodeOf);
      return { key: g.key, material: g.material, thickness: g.thickness, kind: g.kind, color: g.color || null,
        ask_kind: ask.kind, ask_color: ask.color || null, ...resolveBoardPrice(ctx, ask) };
    }),
    hardware: pricedHardwareLinesOf(bom).map((h) => ({ category: h.category, item: h.item, ...(h.color ? { color: h.color } : {}), ...resolveHardwarePrice(ctx, h) })),
    edge: edgeLinesOf(bom).map((e) => ({ t: e.t, ...resolveEdgePrice(ctx, e) })),
    // 품목마다 재질마다 한 칸 (2026-12-09 모듈마다 상판 — 한 재질뿐인 품목은 예전처럼 한 칸). 색은 품목 사양의 상판 색 — 그 색의 재질과 다른 재질에는 쓰이지 않는다 (resolveTopPrice)
    tops: [...bomTopGroups(bom)].flatMap(([index, groups]) => {
      const item = design && Array.isArray(design.items) ? design.items[index] : null;
      const c = item && item.specs && typeof item.specs.topColor === 'string' ? item.specs.topColor : null;
      // 세라믹 장수를 셀 상판 조각 (그 재질 줄만)
      return groups.filter((g) => g.material).map((g) => ({ index, material: g.material, color: c, ...resolveTopPrice(ctx, { material: g.material, color: c, pieces: g.pieces.length ? g.pieces : undefined }) }));
    }),
    fixtures: Array.isArray(fixtures) ? fixtures : [],
  };
}

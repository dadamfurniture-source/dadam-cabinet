/**
 * 부자재 단가 = 철물 · 부속 카탈로그 (DB 0091 — 2026-12-03 대표님 「견적 정확도 높이기」 3단계, 질문 창 「철물 · 부속 카탈로그」).
 *   「매입가를 쓰고, 없으면 참고가를 쓴다. 둘 다 없으면 「단가 없음」으로 알린다.」
 *
 *   철물 (엔진 BOM 철물 분류) — 팩토리가 카탈로그에서 「견적에 사용」으로 고른 상품 (part_items.engine_kind · quote_default, 분류마다 하나).
 *     단가 고르기 차례는 price-resolve.js resolveHardwarePrice: 재고 → 카탈로그 → 생산 설정 (다섯 분류만) → 단가 없음.
 *   설비 (싱크볼 · 수전 · 쿡탑 · 후드) — 설계에서 고른 상품 (간편 플래너 specs.fixtureParts 의 id · qty · 옵션 글).
 *     그 상품의 값 + 고른 옵션 금액. 상품 id 가 없는 옛 설계는 예전처럼 생산 설정 정액 (quote-sheet.js extraCostLines).
 *
 *   매입가는 그 팩토리 자기 상품의 것만 쓴다 — 공용 목록(다담 공장 카탈로그)에서 고른 상품은 참고가만 (본사 매입가는 그 팩토리의 값이 아니다).
 *   값은 견적 동결본 quote_payload.prices_used 에 박힌다 (part_id · 이름과 같이) — 카탈로그 값을 고쳐도 이미 나간 견적은 그대로다.
 *
 * DB 0091 적용 전(칸 없음) · 0071 적용 전(표 없음) · 못 읽음: 빈 목록 — 예전 셈 그대로 (견적을 막지 않는다).
 */

import { DbError, hqCompanyId, selectMany } from './supabase.js';

/** 엔진 BOM 철물 분류 (엔진 HardwareExtractor · bom-*-rules.js 의 category 그대로) — DB 0091 part_items_engine_kind_check 와 같은 목록 */
export const ENGINE_HW_KINDS = Object.freeze(['경첩', '레일', '다리발', '브라켓', '옷봉', '손잡이', '양념망', '리프트업', '가스쇼바', '걸레받이카바', '슬라이딩', '벤치 받침']);

/** 설비 자리 (fixture-parts.js FIXTURE_PART_LABELS 와 같다) */
export const FIXTURE_SLOTS = Object.freeze(['sink', 'faucet', 'cooktop', 'hood']);
/** 설비 한 자리 수량 상한 */
export const FIXTURE_QTY_MAX = 20;
/** 한 견적에서 읽는 설비 상품 수 */
const FIXTURE_IDS_MAX = 60;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isMissing = (e) => e instanceof DbError && /PGRST20[245]|42P01|42703|42883/.test(String(e.message || ''));
const money = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/**
 * 카탈로그 상품 한 줄의 단가 — 자기 팩토리 상품이면 매입가 → 참고가, 남의 상품(공용)이면 참고가만.
 * @returns {{unit_price:number, price_kind:'buy'|'ref'}|null}
 */
export function partUnitPrice(row, own) {
  const buy = own ? money(row && row.buy_price) : null;
  if (buy !== null) return { unit_price: buy, price_kind: 'buy' };
  const ref = money(row && row.ref_price);
  return ref !== null ? { unit_price: ref, price_kind: 'ref' } : null;
}

/** 상품 이름 한 줄 — 「브랜드 이름」 */
export const partNameOf = (row) => {
  const name = text(row && row.name, 120);
  const brand = text(row && row.brand, 40);
  return brand && name.indexOf(brand) < 0 ? `${brand} ${name}` : name;
};

/**
 * 「견적에 사용」 상품 → 분류마다 { part_id, part_name, unit_price, price_kind } (순수).
 *   값이 없는 상품도 넣는다 (unit_price null) — 그 분류는 카탈로그를 골랐지만 값이 없다 (생산 설정으로 넘어간다).
 */
export function catalogDefaultsFromRows(rows) {
  const out = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || !ENGINE_HW_KINDS.includes(r.engine_kind) || out.has(r.engine_kind)) continue;
    const p = partUnitPrice(r, true);
    out.set(r.engine_kind, { part_id: r.id, part_name: partNameOf(r), unit_price: p ? p.unit_price : null, price_kind: p ? p.price_kind : null });
  }
  return out;
}

/**
 * 팩토리의 「견적에 사용」 철물 — Map(분류 → 위 모양). DB 0091 전 · 못 읽으면 빈 Map (예전 셈).
 * @returns {Promise<{map: Map, pending: boolean, readError: boolean}>}
 */
export async function catalogDefaultsOf(env, companyId) {
  if (!UUID_RE.test(String(companyId || ''))) return { map: new Map(), pending: false, readError: false };
  try {
    const rows = await selectMany(env, 'part_items', {
      company_id: `eq.${companyId}`, quote_default: 'eq.true', active: 'eq.true',
      select: 'id,engine_kind,name,brand,buy_price,ref_price', limit: String(ENGINE_HW_KINDS.length * 2),
    });
    return { map: catalogDefaultsFromRows(rows), pending: false, readError: false };
  } catch (e) {
    if (isMissing(e)) return { map: new Map(), pending: true, readError: false };
    console.error('catalog quote defaults unavailable:', e && e.message);
    return { map: new Map(), pending: false, readError: true };
  }
}

/**
 * 설계 품목들의 설비 상품 (id 가 있는 것만) — [{ index, slot, id, qty, option }] (순수).
 *   fixtureParts 는 간편 플래너가 보낸 [{ slot, id?, qty?, name, option }] — id 없는 옛 설계 · 상판 발주 모델에서 채운 줄은 빠진다.
 */
export function fixturePicksOf(design) {
  const items = design && Array.isArray(design.items) ? design.items : [];
  const out = [];
  items.forEach((it, index) => {
    const list = it && it.specs && Array.isArray(it.specs.fixtureParts) ? it.specs.fixtureParts : [];
    for (const p of list.slice(0, 40)) {
      if (!p || !FIXTURE_SLOTS.includes(p.slot) || !UUID_RE.test(String(p.id || ''))) continue;
      out.push({ index, slot: p.slot, id: String(p.id).toLowerCase(), qty: fixtureQtyOf(p), option: text(p.option, 80) });
    }
  });
  return out.slice(0, FIXTURE_IDS_MAX);
}

/** 설비 상품 수량 — 1 ~ FIXTURE_QTY_MAX 정수, 없거나 깨지면 1 */
export function fixtureQtyOf(p) {
  const q = p && p.qty;
  return Number.isInteger(q) && q >= 1 && q <= FIXTURE_QTY_MAX ? q : 1;
}

/**
 * 설비 상품 단가 (순수) — 상품 값 + 고른 옵션 금액 (옵션 글이 상품 옵션 목록의 이름과 같을 때). 값이 없으면 unit_price null.
 * @param {{index,slot,id,qty,option}} pick
 * @param {Map<string, object>} parts  id → part_items 줄 (company_id · options 포함)
 * @param {string} companyId 견적 팩토리 — 그 팩토리 상품만 매입가를 쓴다
 */
export function fixturePriceOf(pick, parts, companyId) {
  const row = parts.get(pick.id) || null;
  const base = { index: pick.index, slot: pick.slot, part_id: pick.id, qty: pick.qty };
  if (!row) return { ...base, part_name: null, unit_price: null, price_kind: null, source: null };
  const p = partUnitPrice(row, row.company_id === companyId);
  const opt = pick.option && Array.isArray(row.options) ? row.options.find((o) => o && text(o.l, 80) === pick.option) : null;
  const delta = opt && Number.isInteger(opt.d) ? opt.d : 0;
  return {
    ...base,
    part_name: partNameOf(row),
    ...(pick.option ? { option: pick.option } : {}),
    unit_price: p ? Math.max(0, p.unit_price + delta) : null,
    price_kind: p ? p.price_kind : null,
    source: p ? 'catalog' : null,
  };
}

/**
 * 설비 상품 줄 읽기 — Map(id → 줄). 견적 팩토리 자기 상품 · 다담 공장(공용 목록) 상품만. 못 읽으면 빈 Map.
 */
export async function fixturePartsByIds(env, companyId, ids) {
  const list = [...new Set((ids || []).filter((id) => UUID_RE.test(String(id))))].slice(0, FIXTURE_IDS_MAX);
  if (!list.length) return { map: new Map(), readError: false };
  try {
    let hq = null;
    try {
      hq = await hqCompanyId(env);
    } catch (e) {
      if (!(e instanceof DbError)) throw e;
    }
    const rows = (await selectMany(env, 'part_items', {
      id: `in.(${list.join(',')})`, select: 'id,company_id,name,brand,buy_price,ref_price,options', limit: String(list.length),
    })) || [];
    const ok = rows.filter((r) => r && (r.company_id === companyId || (hq && r.company_id === hq)));
    return { map: new Map(ok.map((r) => [String(r.id).toLowerCase(), r])), readError: false };
  } catch (e) {
    if (!isMissing(e)) console.error('fixture parts unavailable:', e && e.message);
    return { map: new Map(), readError: !isMissing(e) };
  }
}

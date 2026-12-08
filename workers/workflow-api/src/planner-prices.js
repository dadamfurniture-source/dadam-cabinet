/**
 * 간편 플래너 BOM 요약 — 품목 단가 · 몸통 / 우라 색 목록
 *   (2026-11-17 사장님 「각 품목마다 얼마인지 최종 계산」 · 「재고 단가 먼저, 없으면 생산 설정 단가」 · 「팩토리마다 자기 목록」).
 *
 *   POST /planner/prices   내 팩토리의 단가를 보낸 줄마다 붙여 돌려준다 (값을 저장하지 않는다 — 읽기)
 *     본문 { boards [{ material, thickness, kind?, color? }], hardware [{ category, item }], edge [{ t }], tops [{ material, thickness, color?, pieces? }] } — 묶음마다 PRICE_LINES_MAX 줄까지
 *       boards 의 kind (body 몸통 · back 우라 · door 도어) · color (몸통 · 우라는 색 이름, 도어는 색 코드) 는 자재 가격표와 맞춰 볼 때만 쓴다 — 없어도 된다
 *     → 대표 · 실장(· 관리자): { money: true, company { id, name }, settings_missing,
 *          boards   [{ material, thickness, unit_price, unit, source }],     보낸 차례 그대로
 *          hardware [{ category, item, color?, unit_price, unit, source, part_id?, part_name? }],   part_* = 카탈로그에서 고른 상품 (source 'catalog')
 *            C찬넬 막대 줄은 보낸 spec 끝의 색으로 그 색 칸 (color — 모르는 색 · spec 없음은 실버) · 손잡이 C찬넬은 0원 source 'included'
 *          edge     [{ t, unit_price, unit: 'm', source }],
 *          tops     [{ material, thickness, unit_price, unit: 'm' | '장', qty?, slab?, source }] }
 *            세라믹에 생산 설정 원장 값이 있으면 unit '장' · qty = pieces(상판 조각 [길이, 깊이] mm)를 원장에 놓은 장수 (top-sheets.js)
 *        source = 'list' (자재 가격표 — 색까지 맞은 값) | 'stock' (구매 · 재고에 적은 단가) | 'catalog' (철물 · 부속 카탈로그 「견적에 사용」 상품 — 3단계)
 *               | 'settings' (생산 설정 단가) | null (단가 없음 — unit_price 도 null)
 *     → 직원: { money: false, company } — 금액은 대표 · 실장에게만 (재고 단가 · 생산 설정과 같은 규칙)
 *
 *   단가를 고르는 차례 — 색까지 맞는 가격표 값이 있으면 그것, 없으면 재고 단가가 먼저다:
 *     0) 자재 가격표 (price-lists.js — 2026-11-18 사장님 「도어용 보드까지 색마다」)  판재만. 보낸 kind · color 가 팩토리가 올린 가격표의
 *              용도 · 색(몸통 · 우라는 「색상명 코드」 이름, 도어는 코드)과 맞고 값이 하나로 정해질 때. 색을 안 정한 줄 · 가격표에 없는 색은 다음으로.
 *     1) 재고  자재 잇기(stock_links — 판재 `B|재질|두께` · 철물 `H|분류|이름`, stock-needs.js 의 키 그대로)로 이어진 품목의 unit_price.
 *              이어진 품목이 없거나 단가를 안 적었으면 다음으로. 색은 키에 없다 — 같은 재질 · 두께면 색이 달라도 같은 단가다.
 *     1½) 철물 · 부속 카탈로그 (철물만 — 2026-12-03 대표님 「부자재 값은 철물 · 부속 카탈로그에서」, DB 0091) 그 분류에 「견적에 사용」으로 고른 상품의
 *              매입가 → 참고가 (catalog-prices.js). 0091 전이면 건너뛴다.
 *     2) 생산 설정 (company_settings.settings.quote — 견적이 쓰는 원가 기준, 값이 없으면 기본값)
 *              판재: 견적이 원판을 가르는 조건 그대로 (quote-sheet.js boardPriceKeyOf — PB · MDF 뒷판 · MDF 도어)
 *              철물: 엔진 철물 분류 모두 (hardwarePriceKeyOf — 경첩 · 레일 · 다리발 · 브라켓 · 옷봉 + 손잡이 ~ 벤치 받침, 새 분류는 0 = 단가 없음)
 *              엣지: 0.6T (edgeRoll ÷ edgeRollMeters) · 1T (edgeRoll1T ÷ edgeRoll1TMeters, 0 = 단가 없음) — m당, 다른 두께는 단가 없음 · 상판: 재질마다 (price-resolve.js TOP_SETTING_KEYS — m당, 세라믹은 원장 1장)
 *     3) 둘 다 없으면 단가 없음 — 값을 지어내지 않는다 (플래너는 그 줄을 합계에서 뺀다)
 *
 *   GET /planner/colors   내 팩토리의 몸통 색 · 우라 색 이름 목록 — 플래너 구성원 누구나 (설계할 때 고른다)
 *     → { company { id, name }, body [이름…], back [이름…], updated_at }
 *     목록은 팩토리 대표 · 실장이 「생산 설정」에 적는다 (production/service.js settings.colors). 없으면 빈 목록.
 *
 * 누가: 플래너를 쓰는 팩토리의 구성원 (planner-drafts.js plannerCompanyOf — 다담 공장 · Manager 이상 협력업체).
 * 고객 정보: 없다. 다른 팩토리: 모든 읽기를 내 팩토리 id 로 거른다.
 */

import { DbError, ValidationError, selectMany } from './supabase.js';
import { assertPlannerBom, plannerCompanyOf } from './planner-drafts.js';
import { companySettings } from './production/service.js';
import { hardwareKey } from './stock-needs.js';
import { canonicalMatchKey, hardwareSuppliersOf, noMaker } from './hardware-names.js';
import { canHoldStock } from './stock.js';
import { currentPriceItems, priceColorsOf } from './price-lists.js';
import { catalogDefaultsOf } from './catalog-prices.js';
import { cChannelColorOf, isCChannelBar } from './quote-sheet.js';
import { priceOf, resolveBoardPrice, resolveEdgePrice, resolveHardwarePrice, resolveTopPrice } from './price-resolve.js';
import { topCatalogFor } from './top-catalog.js';

/** 한 묶음에 받는 줄 수 */
export const PRICE_LINES_MAX = 200;
/** 엣지 · 상판 단가가 가리키는 두께 · 재질 — 단가 고르기는 price-resolve.js 한 곳 (고객 견적과 같이 쓴다) */
export { EDGE_SETTING_KEYS, SETTINGS_EDGE_T, SETTINGS_TOP_MATERIAL } from './price-resolve.js';

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isMissing = (e) => e instanceof DbError && /PGRST20[245]|42P01|42703|42883/.test(String(e.message || ''));
const text = (v, max = 80) => String(v == null ? '' : v).trim().slice(0, max);

/** 본문 묶음 하나 — 배열 · 줄마다 객체 · PRICE_LINES_MAX 까지 */
function linesOf(body, key) {
  const list = body && body[key];
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > PRICE_LINES_MAX || !list.every(isPlainObject)) {
    throw new ValidationError(`${key} 는 ${PRICE_LINES_MAX}줄까지의 목록이어야 합니다`, { field: key });
  }
  return list;
}

/**
 * 재고 단가 — 자재 잇기로 이어진 품목 가운데 단가를 적은 것. Map(match_key → { unit_price, unit }).
 *   재고를 쓰지 않는 팩토리(Manager · 다담 본사)는 빈 Map. 표 · 칸이 아직 없어도(0059 · 0061 · 0063 전) 빈 Map — 생산 설정 단가로 간다.
 */
export async function stockPricesOf(env, company) {
  const out = new Map();
  if (!canHoldStock(company)) return out;
  let links;
  let items;
  try {
    [links, items] = await Promise.all([
      // 품목이 이어진 줄만 — 「재고에서 다루지 않음」(ignored) 줄은 품목이 없다 (0063 stock_links_target_check)
      selectMany(env, 'stock_links', { company_id: `eq.${company.id}`, item_id: 'not.is.null', select: 'match_key,item_id', limit: '2000' }),
      selectMany(env, 'stock_items', { company_id: `eq.${company.id}`, unit_price: 'not.is.null', select: 'id,unit,unit_price', limit: '2000' }),
    ]);
  } catch (e) {
    if (isMissing(e)) return out;
    throw e;
  }
  const byId = new Map((items || []).map((it) => [it.id, it]));
  for (const l of links || []) {
    const it = byId.get(l.item_id);
    const price = it ? priceOf(it.unit_price) : null;
    // 예전 품명으로 이은 짝도 지금 품명 키로 (2026-11-21 — 이미 지금 키 줄이 있으면 그 줄)
    const key = canonicalMatchKey(l.match_key);
    if (price !== null && (!out.has(key) || key === l.match_key)) out.set(key, { unit_price: price, unit: text(it.unit, 8) || null });
  }
  return out;
}

/** 상판 한 줄에 받는 조각 수 */
const TOP_PIECES_MAX = 40;

/**
 * 보낸 줄마다 단가를 붙인다 (순수) — stock: stockPricesOf 의 Map, quote: 합친 생산 설정 quote, listItems: 지금 자재 가격표의 줄 (없으면 빈 목록).
 *   단가 고르기는 price-resolve.js (고객 견적 snapshots.js 와 같은 함수 — 2026-12-03 「고객 견적 자재 = BOM 요약과 같게」).
 * @returns {{boards:object[], hardware:object[], edge:object[], tops:object[]}}
 */
export function priceLines(body, stock, quote, listItems = [], topCatalog = null, catalog = new Map()) {
  const ctx = { stock, quote: quote || {}, listItems, topCatalog, catalog };
  const boards = linesOf(body, 'boards').map((r) => {
    const material = text(r.material);
    const thickness = Number(r.thickness);
    // 자재 가격표 — 용도 · 색까지 맞는 값이 하나일 때만 (색이 없는 줄은 예전 그대로 재고 → 생산 설정)
    return { material, thickness, ...resolveBoardPrice(ctx, { material, thickness, kind: text(r.kind, 8), color: text(r.color) }) };
  });
  const hardware = linesOf(body, 'hardware').map((r) => {
    const category = text(r.category);
    const item = text(r.item, 200);
    // C찬넬 막대는 색마다 단가 칸이 다르다 (2026-12-09) — 보낸 spec('3000mm · 흑니켈') 끝의 색, 없거나 모르는 색은 실버 칸
    const color = isCChannelBar(category, item) ? cChannelColorOf(text(r.spec)) : null;
    return { category, item, ...(color ? { color } : {}), ...resolveHardwarePrice(ctx, { category, item, color }) };
  });
  const edge = linesOf(body, 'edge').map((r) => {
    const t = Number(r.t);
    return { t, ...resolveEdgePrice(ctx, { t }) };
  });
  const tops = linesOf(body, 'tops').map((r) => {
    const material = text(r.material);
    const thickness = Number(r.thickness);
    // 상판 색 (2026-12-03 — 고른 색의 조사 참고가 먼저, price-resolve.js resolveTopPrice). 색 코드 모양이 아니면 없는 것으로
    const color = /^TOP-[A-Z0-9-]{1,20}$/.test(text(r.color)) ? text(r.color) : null;
    // 상판 조각 [길이, 깊이] (mm) — 세라믹 원장 장수를 센다 (2026-12-03 「세라믹은 1장당 가격」). 모양이 틀린 조각은 버린다
    const pieces = Array.isArray(r.pieces) ? r.pieces.slice(0, TOP_PIECES_MAX)
      .filter((x) => Array.isArray(x) && x.length === 2 && x.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 20000))
      .map((x) => [x[0], x[1]]) : undefined;
    return { material, thickness, ...(color ? { color } : {}), ...resolveTopPrice(ctx, { material, color, pieces }) };
  });
  return { boards, hardware, edge, tops };
}

/** POST /planner/prices */
export async function plannerPrices(env, { user, body }) {
  const { company, canManage } = await plannerCompanyOf(env, user);
  assertPlannerBom(company); // BOM 요약 금액 — Manager 팩토리는 BOM 이 없다 (2026-11-20)
  const who = { id: company.id, name: company.name };
  // 줄 모양은 권한과 상관없이 본다 — 직원이 보내도 틀린 본문은 422
  if (!isPlainObject(body || {})) throw new ValidationError('본문은 객체여야 합니다');
  ['boards', 'hardware', 'edge', 'tops'].forEach((k) => linesOf(body, k));
  // 주문 거래처 (2026-11-21 사장님 「조절 다리발 · 선반 브라켓 · 걸레받이카바 · 손잡이는 주문 거래처 회사로」) — 회사를 모르는 철물 줄마다,
  //   재고 짝표로 이은 품목의 공급처 이름 (없으면 null) — 재고를 읽는 대표 · 실장에게만 (직원 계정은 재고를 읽지 않는다). 보낸 철물 줄 차례 그대로
  if (!canManage) return { money: false, company: who };
  const sup = canHoldStock(company) ? await hardwareSuppliersOf(env, company.id) : new Map();
  const suppliers = linesOf(body, 'hardware').map((h) => {
    const k = noMaker(h) ? hardwareKey(text(h.category), text(h.item, 200)) : null;
    return (k && sup.get(k.key)) || null;
  });
  const [stock, settings, listItems, topCatalog, catalog] = await Promise.all([stockPricesOf(env, company), companySettings(env, company.id), currentPriceItems(env, company.id), topCatalogFor(env), catalogDefaultsOf(env, company.id)]);
  return { money: true, company: who, settings_missing: settings.missing, suppliers, ...priceLines(body, stock, settings.settings.quote, listItems, topCatalog, catalog.map) };
}

/**
 * GET /planner/colors — 몸통 색 · 우라 색 이름 목록 + 도어 색 목록.
 *   body · back: 「생산 설정」에 적은 이름이 먼저, 그 뒤에 자재 가격표의 색(「색상명 코드」) — 같은 이름은 한 번.
 *   door: 자재 가격표의 도어 색 [{ code, name, group }] (가격표가 없으면 빈 목록 — 플래너는 엔진의 기본 도어 색만 보인다).
 *   단가는 싣지 않는다 (이름 · 코드뿐 — 플래너 구성원 누구나 읽는다).
 */
export async function plannerColors(env, { user }) {
  const { company } = await plannerCompanyOf(env, user);
  const [s, listItems] = await Promise.all([companySettings(env, company.id), currentPriceItems(env, company.id)]);
  const colors = s.settings.colors;
  const listed = priceColorsOf(listItems);
  const merge = (a, b) => a.concat(b.filter((name) => !a.includes(name)));
  // defaults = 생산 설정에서 고른 기본 이름 { body?, back? } (2026-12-02) — 플래너가 몸통 · 우라 색이 빈 설계에만 채운다. 고르지 않았으면 칸째 없다
  return { company: { id: company.id, name: company.name }, body: merge(colors.body, listed.body), back: merge(colors.back, listed.back), door: listed.door,
    ...(colors.defaults ? { defaults: colors.defaults } : {}), updated_at: s.updated_at };
}

/**
 * GET /planner/cut — 내 팩토리의 재단기 설정 (톱날 두께 · 원장 가장자리 여백 mm). 플래너 구성원 누구나 — 재단 배치를 셈할 때 쓴다.
 *   팩토리 대표 · 실장이 「생산 설정」에 적는다 (production/service.js settings.cut). 적지 않았으면 재단 엔진 기본값.
 */
export async function plannerCut(env, { user }) {
  const { company } = await plannerCompanyOf(env, user);
  const s = await companySettings(env, company.id);
  const cut = s.settings.cut;
  // 소부품 더하기 · 빼기 (2026-11-20 — settings.band). 플래너는 재단 엔진 옵션 small · bandStock 으로 그대로 넘긴다
  const band = s.settings.band;
  const small = band && (band.mode === 'place' || band.mode === 'stock') ? band.mode : null;
  return {
    company: { id: company.id, name: company.name },
    kerf: cut.kerf,
    trim: cut.trim,
    ...(small ? { small } : {}),
    // 재고 밴드 모양은 늘 준다 — 설계마다 더하기 · 빼기를 고를 수 있다 (2026-11-20 사장님 「BOM에도, 소부품 더하기, 빼기 정할 수 있게」 · 「이 설계에만」). small 은 팩토리 기본
    ...(band ? { bandStock: { width: band.width, length: band.length, material: band.material, thickness: band.thickness } } : {}),
    updated_at: s.updated_at,
  };
}

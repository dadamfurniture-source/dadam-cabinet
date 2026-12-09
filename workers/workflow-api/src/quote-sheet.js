/**
 * 장당 견적 — BOM 수량 × 실제 원가 × (1 + 마진율).
 *
 * 2026-10-13 대표 결정: 상세설계 후 고객에게 보이는 견적은 m당 단가가 아니라
 * BOM 추출에서 나온 원판 장수로 계산하고, 실제 들어가는 비용에 마진 20% 를 더한다.
 *
 * 원가 = 자재(원판·엣지·철물) + 도어 외주 + 인건비(사람별 작업 초 × 초당 비용) + 간접비(공장 작업 시간 비례) + 시공 외주
 * 고객 줄:
 *   몸통 제작 (PB 15T)       n장 × 장당 단가   ← 몸통 원판·엣지·철물·재단·엣지·조립·포장·간접비
 *   뒷판 (MDF 2.7T)          n장 × 장당 단가   ← 뒷판 원판·재단·간접비
 *   도어 (MDF 18T 외주 마감)  n장 × 장당 단가   ← 도어 외주·도어 검수·달기·간접비
 *   서랍 박스                 n개 × 개당 단가   ← 서랍 1개(레일 수)마다 drawerBox. 서랍 자재·레일·조립 노무는 몸통 줄에 그대로
 *   시공 (설치 길이 기준)     n m × m당 단가    ← 시공 외주 (싱크 하부+상부, 키큰·붙박이 1m = 2m)
 * 상판·설비(싱크볼·수전·후드)·철거도 매입·시공 원가 × (1 + 마진율) 로 낸다 —
 * 원가·제작·설치·기타 비용을 다 넣은 최종 지출비용에 마진 20% (2026-10-13 대표).
 * 공장 기타 비용(차량·소모품·폐기물·광고·카드 수수료)은 간접비(공장 작업 시간당)로 캐비닛 원가에 들어 있다.
 *
 * 원가 내역(cost)은 대표용이다. 고객 문서(확인서)는 items·합계만 그린다.
 *
 * 가격은 두 벌을 같은 원가 줄에서 낸다 (2026-10-13 대표):
 *   고객 금액   = 최종 지출비용 × (1 + marginRate, 기본 0.2)          → items · subtotal · vat · total
 *   거래처 금액 = 최종 지출비용 × (1 + partnerMarginRate, 기본 0.08 — 소비자 × 0.9) → partner.{items, subtotal, vat, total}
 * 거래처 금액은 본사가 거래처에 파는 값이라 본사 견적에만 낸다 — partnerPrice: false 면 partner · partner_margin_amount 가 null.
 * 간접비는 매출 전체에서 충당하므로 기본은 품목 원가에 넣지 않는다 (overheadPerHour 0).
 */

import { countWork, workloadFromCounts } from './production/workload.js';
import { buildQuoteInputs } from './adapters.js';
import { topOrderLengthOf } from './countertop.js';
import { DEFAULT_STANDARDS, DEFAULT_CREW, DEFAULT_COSTS, DEFAULT_QUOTE } from './production/standards.js';

const SHEET_AREA_M2 = 1.22 * 2.44;
const FALLBACK_YIELD = 0.75;
/** 키큰장·붙박이장처럼 이 높이 이상인 통은 시공 길이를 2배로 센다 (1m = 2m) */
const TALL_MM = 1500;

function num(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}
const r100 = (x) => Math.round(x / 100) * 100;

/** 도어 외주 원장 장수 — 재단 배치의 MDF 15T 이상, 없으면 면적 ÷ 원판 ÷ 수율. */
export function doorSheets(bom, cutPlan) {
  const by = cutPlan && cutPlan.summary && cutPlan.summary.sheetsByMaterial;
  if (by && typeof by === 'object') {
    let n = 0;
    for (const [key, v] of Object.entries(by)) {
      const [mat, t] = String(key).split('_');
      if (String(mat).toUpperCase() === 'MDF' && num(t) >= 15) n += num(v);
    }
    return n;
  }
  const area = ((bom && bom.materials) || [])
    .filter((m) => String(m.material || '').toUpperCase() === 'MDF' && num(m.thickness) >= 15)
    .reduce((s, m) => s + (num(m.w) * num(m.h) * num(m.qty)) / 1e6, 0);
  return area > 0 ? Math.ceil(area / (SHEET_AREA_M2 * FALLBACK_YIELD)) : 0;
}

/**
 * 판재 한 줄이 어느 원판 단가(생산 설정 quote 의 키)에 드는가 — 견적이 원판을 가르는 조건 그대로.
 *   PB → pbSheet · MDF 5T 미만(뒷판) → backSheet · MDF 15T 이상(도어) → doorSheet · 그 밖 → null (단가 없음)
 * areaSheets 와 간편 플래너 BOM 요약 단가(planner-prices.js)가 같이 쓴다 — 두 곳의 조건이 어긋나지 않게.
 */
export function boardPriceKeyOf(material, thickness) {
  const mat = String(material || '').toUpperCase();
  const t = num(thickness);
  if (mat.startsWith('PB')) return 'pbSheet';
  if (mat === 'MDF' && t > 0 && t < 5) return 'backSheet';
  if (mat === 'MDF' && t >= 15) return 'doorSheet';
  return null;
}

/** 철물 분류(HardwareExtractor) → 생산 설정 단가 키. hardwareCounts(옛 셈 — 앞 다섯만 곱한다)와 플래너 BOM 요약 · 견적 단가가 같이 쓴다.
 *   손잡이 ~ 벤치 받침은 2026-12-03 대표님 「생산 설정에 기본값 입력」 — 0 이면 단가 없음 (ZERO_IS_EMPTY_HW_KEYS).
 *   슬라이딩은 줄(item)마다 키가 다르다 — hardwarePriceKeyOf */
export const HARDWARE_PRICE_KEYS = Object.freeze({
  경첩: 'hinge', 레일: 'rail', 다리발: 'leg', 브라켓: 'shelfPin', 옷봉: 'rod',
  손잡이: 'handle', 양념망: 'spiceBasket', 리프트업: 'liftUp', 가스쇼바: 'gasStay', 걸레받이카바: 'kickCover', '벤치 받침': 'benchPipe',
});
/** 0 을 「아직 안 적음」으로 읽는 철물 키 (예전 다섯은 0 도 값이다 — 이미 나간 셈이 바뀌지 않게) */
export const ZERO_IS_EMPTY_HW_KEYS = Object.freeze(['handle', 'spiceBasket', 'liftUp', 'gasStay', 'kickCover', 'slidingRail', 'slidingFitting', 'benchPipe',
  'cChannelBar', 'cChannelBarBlackNickel', 'cChannelBarGold', 'cChannelBarWhite', 'cChannelBracket', 'cChannelCap']);

/**
 * C찬넬 (2026-12-08 대표님 「막대 1개 단가 칸을 생산 설정에 만들어 붙임」 · 2026-12-09 대표님 「3000mm 당 실버색상 29000원, 흑니켈, 골드, 화이트 33000원,
 *   꺽쇠 1개 200원, 마감캡 2개 500원」 — 값은 팩토리가 생산 설정에 적는다, 기본 0 = 단가 없음). 엔진 철물 분류 'C찬넬' 의 줄:
 *   조각  「C찬넬 | C찬넬」 · 「C찬넬 | C찬넬(중간)」     규격 '<길이>mm · <색>' — 값을 매기지 않는다 (막대로 한 번만 센다)
 *   막대  「C찬넬 | C찬넬 막대」 · 「C찬넬 | C찬넬(중간) 막대」 규격 '3000mm · <색>' (옛 줄 '2420mm' — 색 없음) → 그 색 칸 × 수량
 *   꺽쇠  「C찬넬 | C찬넬 꺽쇠」 규격 '<색>' → cChannelBracket × 수량 · 마감캡 「C찬넬 | C찬넬 마감캡」 → cChannelCap × 수량 (색과 상관없이 한 칸)
 *   색은 규격의 맨 끝 「· <색>」 — C_CHANNEL_COLORS 밖의 색 · 색 없음은 실버 칸.
 *   품목 손잡이 수 줄 「손잡이 | C찬넬」 은 0원 (price-resolve.js C_CHANNEL_HANDLE — 값은 막대 · 꺽쇠 · 마감캡으로 받는다, 2026-12-09 대표님).
 */
export const C_CHANNEL_CATEGORY = 'C찬넬';
/** C찬넬 색 (엔진 기본 실버) → 막대 단가 칸 */
export const C_CHANNEL_COLORS = Object.freeze(['실버', '흑니켈', '골드', '화이트']);
export const C_CHANNEL_DEFAULT_COLOR = '실버';
export const C_CHANNEL_BAR_KEYS = Object.freeze({ 실버: 'cChannelBar', 흑니켈: 'cChannelBarBlackNickel', 골드: 'cChannelBarGold', 화이트: 'cChannelBarWhite' });
/** C찬넬 부속 줄 → 단가 칸 (색과 상관없이 한 칸) */
export const C_CHANNEL_PART_KEYS = Object.freeze({ 'C찬넬 꺽쇠': 'cChannelBracket', 'C찬넬 마감캡': 'cChannelCap' });
const C_CHANNEL_BAR_RE = /막대$/;
const isCChannelCat = (category) => String(category || '').trim() === C_CHANNEL_CATEGORY;
/** C찬넬 막대 줄인가 */
export function isCChannelBar(category, item) {
  return isCChannelCat(category) && C_CHANNEL_BAR_RE.test(String(item || '').trim());
}
/** C찬넬 부속 줄 (꺽쇠 · 마감캡) 인가 */
export function isCChannelPart(category, item) {
  return isCChannelCat(category) && Object.prototype.hasOwnProperty.call(C_CHANNEL_PART_KEYS, String(item || '').trim());
}
/** C찬넬 조각 줄인가 (막대 · 부속이 아닌 C찬넬 줄) */
export function isCChannelPiece(category, item) {
  return isCChannelCat(category) && !isCChannelBar(category, item) && !isCChannelPart(category, item);
}
/** 규격(또는 색 이름) → C찬넬 색 — 맨 끝 「· 」 뒤 글. 모르는 색 · 색 없음은 실버 */
export function cChannelColorOf(spec) {
  const last = String(spec || '').split('·').pop().trim();
  return C_CHANNEL_COLORS.includes(last) ? last : C_CHANNEL_DEFAULT_COLOR;
}

/** 철물 한 줄 → 생산 설정 단가 키 (없으면 null). 슬라이딩: 엔진 「SDR-2 상·하레일」(조) → slidingRail, 상부속 · 하부속(EA) → slidingFitting.
 *   C찬넬: 막대 줄은 색(spec 끝 — cChannelColorOf)마다 C_CHANNEL_BAR_KEYS, 꺽쇠 · 마감캡은 C_CHANNEL_PART_KEYS, 조각 줄은 null (값을 매기지 않는다) */
export function hardwarePriceKeyOf(category, item, spec) {
  const cat = String(category || '').trim();
  if (cat === '슬라이딩') return /레일/.test(String(item || '')) ? 'slidingRail' : 'slidingFitting';
  if (cat === C_CHANNEL_CATEGORY) {
    if (isCChannelBar(cat, item)) return C_CHANNEL_BAR_KEYS[cChannelColorOf(spec)];
    return C_CHANNEL_PART_KEYS[String(item || '').trim()] || null;
  }
  return HARDWARE_PRICE_KEYS[cat] || null;
}

/** 올림 (step 단위). 부동소수 오차로 1.0000001 이 1.1 이 되지 않게 살짝 깎는다. */
const ceilTo = (x, step) => (x > 0 ? Math.ceil(x / step - 1e-9) * step : 0);

/**
 * 면적 기준 원판 장수 (자투리 재사용 · 도어 반 장 청구, 2026-10-13 대표).
 *   PB·뒷판 = 면적 ÷ (원판 × pbYield), 0.1장 올림 · 도어 = 면적 ÷ (원판 × doorYield), 0.5장 올림
 */
export function areaSheets(bom, Q) {
  const mats = (bom && bom.materials) || [];
  const area = (pred) => mats.filter(pred).reduce((t, m) => t + (num(m.w) * num(m.h) * num(m.qty)) / 1e6, 0);
  const of = (key) => area((m) => boardPriceKeyOf(m.material, m.thickness) === key);
  const pbA = of('pbSheet');
  const backA = of('backSheet');
  const doorA = of('doorSheet');
  const r1 = (x) => Math.round(x * 10) / 10;
  return {
    pb: r1(ceilTo(pbA / (SHEET_AREA_M2 * Q.pbYield), 0.1)),
    back: r1(ceilTo(backA / (SHEET_AREA_M2 * Q.pbYield), 0.1)),
    door: ceilTo(doorA / (SHEET_AREA_M2 * Q.doorYield), 0.5),
    areaM2: { pb: Math.round(pbA * 100) / 100, back: Math.round(backA * 100) / 100, door: Math.round(doorA * 100) / 100 },
  };
}

/** 몸통 엣지 길이 (m) — PB 행의 edgeLen × 수량. */
export function edgeMeters(bom) {
  return ((bom && bom.materials) || [])
    .filter((m) => String(m.material || '').toUpperCase().startsWith('PB'))
    .reduce((s, m) => s + num(m.edgeLen) * num(m.qty), 0) / 1000;
}

/** 철물 수량 — HardwareExtractor 분류 그대로. */
export function hardwareCounts(bom) {
  const hw = (bom && bom.hardware) || [];
  const q = (cat) => hw.filter((h) => h && h.category === cat).reduce((s, h) => s + num(h.qty), 0);
  return Object.fromEntries(Object.entries(HARDWARE_PRICE_KEYS).map(([cat, key]) => [key, q(cat)]));
}

/**
 * 재단 배치 부재 구분 → 견적 줄 (간편 플래너 bom-summary.js BOARD_KINDS 와 같다 — 도어 = 도어재 · 본체 = 몸통 · 뒷판 = 우라).
 *   엔진 partClassOf 는 MDF 18T 이상 몸통 판(오픈장 · 밥솥장 · 홈카페장 상자 · MDF 상판 · 두꺼운 뒷판)을 도어재로 묶는다 (2026-11-20 사장님).
 */
const CLASS_KIND = Object.freeze({ 도어: 'door', 본체: 'body', 뒷판: 'back' });
const PRICE_KEY_KIND = Object.freeze({ pbSheet: 'body', backSheet: 'back', doorSheet: 'door' });
export const BOARD_KIND_LABEL = Object.freeze({ body: '몸통', back: '우라', door: '도어재' });

/** 부재 구분 → body · back · door (모르는 구분은 몸통 — 플래너 kindOfClass 와 같다) */
export function kindOfPartClass(partClass) {
  return CLASS_KIND[partClass] || 'body';
}

/** 원장 묶음 키 — 재질 | 두께 | 줄 종류 | 색 */
export const boardGroupKeyOf = (g) => `${g.material}|${g.thickness}|${g.kind}|${g.color || ''}`;

/**
 * 동결된 재단 배치의 원장 → 묶음 (재질 · 두께 · 부재 구분 · 색)마다 장수 — 플래너 BOM 요약의 원장 줄과 같은 수.
 *   원장(sheets[])을 하나씩 센다 (겹침 재단도 낱장 — validateCutPlan 의 sheet_count 와 같다).
 *   부재 구분이 없는 옛 원판은 견적이 원판을 가르던 조건(boardPriceKeyOf)으로 줄을 정한다.
 * @returns {null | {key, material, thickness, kind, color, sheets}[]}  재단 배치가 없으면 null
 */
export function boardGroupsOf(cutPlan) {
  const sheets = cutPlan && Array.isArray(cutPlan.sheets) ? cutPlan.sheets : null;
  if (!sheets) return null;
  const by = new Map();
  for (const s of sheets) {
    if (!s || typeof s !== 'object') continue;
    const material = String(s.material || '');
    const thickness = num(s.thickness);
    const kind = s.partClass ? kindOfPartClass(String(s.partClass)) : PRICE_KEY_KIND[boardPriceKeyOf(material, thickness)] || 'body';
    const color = s.color == null ? '' : String(s.color).trim();
    const g = { material, thickness, kind, color };
    const key = boardGroupKeyOf(g);
    if (!by.has(key)) by.set(key, { key, ...g, sheets: 0 });
    by.get(key).sheets += 1;
  }
  return [...by.values()];
}

/**
 * 원장 묶음을 단가로 물을 때의 모양 — 플래너 bom-summary.js boardAskOf 와 같다:
 *   도어재 줄, 그리고 색을 정한 MDF 몸통 판(pricedAsDoor)은 도어재(kind door)로 · 색 = 공급사 코드 (vendorCodeOf — 공급사 색이 아니면 설계 코드 그대로).
 *   몸통 · 우라의 색 = 고른 색 이름 그대로. 색을 안 정한 묶음은 색 없이.
 */
export function boardAskOf(g, vendorCodeOf) {
  const door = g.kind === 'door' || (g.kind === 'body' && !!g.color && /^MDF/.test(String(g.material || '')));
  const color = g.color && door && typeof vendorCodeOf === 'function' ? vendorCodeOf(g.color) || g.color : g.color;
  return { material: g.material, thickness: g.thickness, kind: door ? 'door' : g.kind, ...(color ? { color } : {}) };
}

/** 철물 줄 — 분류 · 품목마다 수량 합 (플래너 요약 · 단가 묻기와 같은 묶음) */
export function hardwareLinesOf(bom) {
  const by = new Map();
  for (const h of (bom && bom.hardware) || []) {
    if (!h || !h.category) continue;
    const category = String(h.category).trim();
    const item = String(h.item || '').trim();
    const key = `${category}|${item}`;
    if (!by.has(key)) by.set(key, { category, item, qty: 0 });
    by.get(key).qty += num(h.qty);
  }
  return [...by.values()].filter((h) => h.qty > 0);
}

/**
 * 값을 매기는 철물 줄 — hardwareLinesOf 와 같은 묶음(C찬넬 막대만 색마다 — color), C찬넬 막대 줄이 있으면 C찬넬 조각 줄을 뺀다 (막대로 한 번만 센다, 2026-12-08).
 *   막대 줄이 없는 BOM(조각만 실린 BOM)은 그대로 — 조각 줄은 예전처럼 「단가 없음」에 남아 막대로 바꾸지 않은 것이 보인다.
 *   견적 단가 박기(price-resolve.js quotePricesOf)와 셈(pricedCabinet)이 같이 쓴다. 제작의뢰서 등 수량 목록은 hardwareLinesOf 그대로.
 */
export function pricedHardwareLinesOf(bom) {
  // C찬넬 막대 줄은 색마다 따로 (2026-12-09 — 색마다 단가 칸이 다르다, 색 = spec 끝 · 모르면 실버). 그 밖의 줄은 hardwareLinesOf 와 같은 묶음
  const by = new Map();
  for (const h of (bom && bom.hardware) || []) {
    if (!h || !h.category) continue;
    const category = String(h.category).trim();
    const item = String(h.item || '').trim();
    const color = isCChannelBar(category, item) ? cChannelColorOf(h.spec) : null;
    const key = `${category}|${item}|${color || ''}`;
    if (!by.has(key)) by.set(key, { category, item, ...(color ? { color } : {}), qty: 0 });
    by.get(key).qty += num(h.qty);
  }
  const lines = [...by.values()].filter((h) => h.qty > 0);
  if (!lines.some((h) => isCChannelBar(h.category, h.item))) return lines;
  return lines.filter((h) => !isCChannelPiece(h.category, h.item));
}

/**
 * 엣지 줄 — 엣지 두께마다 길이(m, 0.1 단위) — 플래너 요약과 같다 (모든 판재 행의 edgeT · edgeLen × 수량).
 *   엣지 두께가 적힌 행이 하나도 없으면(옛 BOM) 빈 목록 — 견적은 예전처럼 PB 행 길이를 0.6T 로 센다.
 */
export function edgeLinesOf(bom) {
  const by = new Map();
  for (const r of (bom && bom.materials) || []) {
    if (!r || r.edgeT === null || r.edgeT === undefined || r.edgeT === '' || !num(r.edgeLen)) continue;
    const t = Number(r.edgeT);
    if (!Number.isFinite(t)) continue;
    by.set(t, (by.get(t) || 0) + num(r.edgeLen) * num(r.qty));
  }
  return [...by.entries()].sort((a, b) => b[0] - a[0]).map(([t, mm]) => ({ t, m: Math.round(mm / 100) / 10 }));
}

/**
 * 시공 길이 (m) — 통마다 폭 × (높이 1500 이상이면 2, 아니면 1).
 * 싱크대 3m 상·하부 = 6m, 키큰장·붙박이장 1m = 2m (대표 확정 규칙).
 * 냉장고 자리(type fridge)는 가구가 아니라 빼고, 높이가 없으면 붙박이장만 2배로 본다.
 */
export function installMeters(design) {
  let m = 0;
  for (const item of (design && design.items) || []) {
    const cat = item.categoryId || item.category || '';
    for (const mod of item.modules || []) {
      if (!mod || mod.type === 'fridge') continue;
      const w = num(mod.w);
      if (w <= 0) continue;
      const h = num(mod.h);
      const tall = h > 0 ? h >= TALL_MM : cat === 'wardrobe';
      m += (w / 1000) * (tall ? 2 : 1);
    }
  }
  return Math.round(m * 100) / 100;
}

/**
 * BOM 상판 줄의 길이 — 품목마다 (mm). 상판 발주서(countertop.js countertopRequests)와 같은 묶음 · 같은 올림:
 *   품목 순번 = partId 맨 앞 숫자 (간편 플래너 줄 부재 `line|0-…` 는 앞머리를 뗀다), 길이 = 그 품목 상판 줄 w 합 → 석재면 10 단위 올림.
 * 2026-12-02 대표님 「고객확인서 상판 길이 견적내용 다르고」 — 견적이 하부장 폭 합만 세어 마감재 폭 · 올림이 빠졌다.
 * @returns {Map<number, number>} 상판 줄이 없는 품목은 없다 (그 품목은 예전 길이)
 */
export function bomTopLengths(bom) {
  const rows = ((bom && bom.materials) || []).filter((m) => m && (m.slot === 'top' || m.part === '상판'));
  const by = new Map();
  for (const row of rows) {
    const idx = parseInt(String(row.partId || '').replace(/^line\|/, ''), 10);
    if (!Number.isInteger(idx)) continue;
    const cur = by.get(idx) || { w: 0, material: row.material };
    cur.w += num(row.w);
    by.set(idx, cur);
  }
  return new Map([...by].filter(([, v]) => v.w > 0).map(([k, v]) => [k, topOrderLengthOf(Math.round(v.w), v.material)]));
}

/** BOM 상판 줄의 재질 — 품목마다 (bomTopLengths 와 같은 묶음 · 그 품목 첫 상판 줄의 재질). 길이가 0 인 품목은 없다 */
export function bomTopMaterials(bom) {
  const rows = ((bom && bom.materials) || []).filter((m) => m && (m.slot === 'top' || m.part === '상판'));
  const by = new Map();
  for (const row of rows) {
    const idx = parseInt(String(row.partId || '').replace(/^line\|/, ''), 10);
    if (!Number.isInteger(idx)) continue;
    const cur = by.get(idx) || { w: 0, material: String(row.material || '').trim() };
    cur.w += num(row.w);
    by.set(idx, cur);
  }
  return new Map([...by].filter(([, v]) => v.w > 0 && v.material).map(([k, v]) => [k, v.material]));
}

/**
 * BOM 상판 줄 묶음 — 품목마다 재질마다 (2026-12-09 대표님 「모든 하부장 모듈이 상판을 선택」 → 「있음 · 없음 + 재질 · 두께도 모듈마다」).
 *   재질이 다른 장은 값도 업체도 다르다 → [{ material, length: 그 재질 줄 w 합(석재면 10 단위 올림), pieces: [[w, h], …] }] 를 줄 차례대로.
 *   한 재질뿐인 품목은 한 묶음 — bomTopLengths · bomTopMaterials · bomTopPieces 와 같은 값 (예전 설계의 금액이 그대로다).
 * @returns {Map<number, Array<{material:string, length:number, pieces:Array<[number, number]>}>>}
 */
export function bomTopGroups(bom) {
  const rows = ((bom && bom.materials) || []).filter((m) => m && (m.slot === 'top' || m.part === '상판'));
  const by = new Map();
  for (const row of rows) {
    const idx = parseInt(String(row.partId || '').replace(/^line\|/, ''), 10);
    if (!Number.isInteger(idx)) continue;
    const material = String(row.material || '').trim();
    const list = by.get(idx) || [];
    let g = list.find((x) => x.material === material);
    if (!g) { g = { material, w: 0, pieces: [] }; list.push(g); }
    const w = num(row.w);
    const h = num(row.h);
    g.w += w;
    if (w > 0 && h > 0) g.pieces.push([w, h]);
    by.set(idx, list);
  }
  return new Map([...by]
    .map(([k, list]) => [k, list.filter((g) => g.w > 0).map((g) => ({ material: g.material, length: topOrderLengthOf(Math.round(g.w), g.material), pieces: g.pieces }))])
    .filter(([, list]) => list.length));
}

/**
 * BOM 상판 줄의 조각 — 품목마다 [[길이 w, 깊이 h], …] (mm, bomTopLengths 와 같은 묶음 · 줄 하나 = 조각 하나). 세라믹 원장 장수를 셀 때 쓴다 (top-sheets.js)
 * @returns {Map<number, Array<[number, number]>>}
 */
export function bomTopPieces(bom) {
  const rows = ((bom && bom.materials) || []).filter((m) => m && (m.slot === 'top' || m.part === '상판'));
  const by = new Map();
  for (const row of rows) {
    const idx = parseInt(String(row.partId || '').replace(/^line\|/, ''), 10);
    const w = num(row.w);
    const h = num(row.h);
    if (!Number.isInteger(idx) || !(w > 0) || !(h > 0)) continue;
    by.set(idx, [...(by.get(idx) || []), [w, h]]);
  }
  return by;
}

/**
 * 설비를 골랐나 — 앱으로 보낸 품목 사양에 그 자리의 상품이 있을 때만 (2026-12-02 대표님 「싱크볼, 수전, 선택 되지 않았는데 견적에 들어가 있음」).
 *   상판 발주에서 고른 모델(sinkModelId · faucetModelId) 또는 설비장에서 고른 상품(fixtureParts 의 그 자리).
 */
function pickedFixture(specs, slot) {
  const s = specs || {};
  const modelKey = { sink: 'sinkModelId', faucet: 'faucetModelId', cooktop: 'cooktopModelId' }[slot];
  if (modelKey && s[modelKey]) return true;
  return Array.isArray(s.fixtureParts) && s.fixtureParts.some((p) => p && p.slot === slot && p.name);
}

/** 설비 자리 → 견적 줄 이름 · 생산 설정 정액 키 (쿡탑은 정액이 없다 — 상품 값이 없으면 「단가 없음」) */
const FIXTURE_LINES = Object.freeze([
  { slot: 'sink', flag: 'has_sink', label: '싱크볼', key: 'sinkBowl' },
  { slot: 'faucet', flag: 'has_sink', label: '수전', key: 'faucet' },
  { slot: 'cooktop', flag: 'has_cooktop', label: '쿡탑', key: 'cooktop' },
  { slot: 'hood', flag: 'has_hood', label: '후드', key: 'hood' },
]);

/**
 * 설비 줄 하나 (견적 정확도 3단계 — 동결 단가에 fixtures 가 있을 때) —
 *   설계에서 고른 상품의 값(카탈로그, 동결 때 박음) × 수량 → 그 상품에 값이 없으면 「단가 없음」 →
 *   상품 id 없이 고른 것(옛 설계 · 상판 발주 모델만)이면 생산 설정 정액 (price_source 'flat') → 쿡탑은 정액이 없어 「단가 없음」.
 */
function fixtureLineOf(f, input, specs, Q, fixturePrices) {
  const label = input.label;
  const pinned = fixturePrices.filter((x) => x && x.index === input.index && x.slot === f.slot);
  if (pinned.length) {
    return pinned.map((x) => {
      const qty = Number.isInteger(x.qty) && x.qty > 0 ? x.qty : 1;
      const name = `${label} ${f.label}${x.part_name ? ` · ${x.part_name}${x.option ? ` (${x.option})` : ''}` : ''}`;
      if (typeof x.unit_price === 'number' && Number.isFinite(x.unit_price) && x.unit_price >= 0) {
        return { name, qty, unit: '개', cost: qty * x.unit_price, key: f.key, source: 'catalog' };
      }
      return { name, qty, unit: '개', key: f.key, missing: true };
    });
  }
  if (!pickedFixture(specs, f.slot)) return [];
  const flat = Number(Q[f.key]);
  if (f.key !== 'cooktop' && Number.isFinite(flat) && flat > 0) return [{ name: `${label} ${f.label}`, qty: 1, unit: '개', cost: flat, key: f.key, source: 'flat' }];
  return [{ name: `${label} ${f.label}`, qty: 1, unit: '개', key: f.key, missing: true }];
}

/** 철거를 아직 확정하지 않은 견적의 줄 이름 — 금액 없이 적는다 (합계에 들지 않는다) */
export const DEMOLITION_PENDING_NAME = '기존 철거 — 실측 전 미확정';
/** 철거 길이를 적는 부위 (mm) — 실측 칸 · 철거 지시서와 같은 차례 */
export const DEMOLITION_PARTS = Object.freeze([
  ['upper_mm', '상부장'],
  ['lower_mm', '하부장'],
  ['tall_mm', '키큰장'],
  ['wardrobe_mm', '붙박이장'],
]);

/** 확정한 철거 길이 합 (mm) — state yes 일 때만, 그 밖은 0 */
export function demolitionMmOf(demolition) {
  if (!demolition || demolition.state !== 'yes') return 0;
  return DEMOLITION_PARTS.reduce((s, [k]) => s + Math.max(0, num(demolition[k])), 0);
}

/**
 * 상판·설비·철거 원가 줄 — 설계 품목마다 (adapters.buildQuoteInputs 의 분석을 그대로 쓴다).
 * 철거는 견적당 한 줄 (2026-12-03 대표 「철거는 실측 때 확정」 — demolition 인자):
 *   undefined          예전 그대로 — 새 장 상·하부 길이 합 (실측 표가 없는 DB · 실측을 박기 전 동결본의 다시 계산)
 *   null               실측 전 미확정 — 금액 없는 줄 { pending: true } 하나 (합계에 들지 않는다)
 *   { state: 'none' }  철거 없음 — 줄 없음
 *   { state: 'yes', upper_mm, lower_mm, tall_mm, wardrobe_mm }  실측에서 적은 길이 합 × m당 단가
 *   도어교체만인 설계는 어느 경우든 철거 줄이 없다 (몸통을 그대로 둔다).
 * 상판 길이는 BOM 상판 줄이 있으면 그것(상판 발주서와 같은 길이), 없으면 하부장 폭 합(+ 멍장 띄움).
 * 싱크볼 · 수전 · 후드는 그 설비장이 있고 상품을 골랐을 때만 (생산 설정 단가).
 * fixturePrices (동결 단가 prices_used.fixtures — 견적 정확도 3단계): 있으면 설비 줄을 상품 값으로 (fixtureLineOf) — 쿡탑 줄도 생긴다.
 *   값이 없는 설비는 { missing: true } 줄 (금액 없음 — 부르는 쪽이 「단가 없음」으로 알린다). 없으면(옛 동결본) 예전 셈 그대로.
 */
export function extraCostLines(design, Q, bom = null, demolition = undefined, tops = null, fixturePrices = undefined, topsStrict = false) {
  const items = (design && Array.isArray(design.items)) ? design.items : [];
  const topLen = bomTopLengths(bom);
  // 동결 때 고른 상판 단가 (price-resolve.js quotePricesOf tops — 2026-12-03 생산 설정 재질마다 · 조사 참고가).
  //   topsStrict (동결 판 3 부터): 단가가 없는 품목은 「단가 없음」 줄 — 예전(판 2 까지)은 생산 설정 인조대리석 단가로 셈했다
  //   재질이 여럿인 품목(모듈마다 상판 — 2026-12-09)은 재질마다 한 칸이라 첫 칸이 품목의 칸, 나머지는 재질로 찾는다
  const topList = (Array.isArray(tops) ? tops : []).filter((t) => t && Number.isInteger(t.index));
  const topEntry = new Map();
  topList.forEach((t) => { if (!topEntry.has(t.index)) topEntry.set(t.index, t); });
  const topGroups = bomTopGroups(bom);
  const lines = [];
  let demolitionMm = 0;
  let cabinets = false;
  for (const input of buildQuoteInputs(design)) {
    const a = input.analysis;
    const label = input.label;
    // 도어교체는 몸통을 그대로 두므로 철거할 캐비닛이 없다 (2026-10-20 사장님 카드 「철거 빼기」). 시공 줄은 그대로.
    if (input.category !== 'door') cabinets = true;
    if (input.category !== 'door' && demolition === undefined) demolitionMm += a.lower_cabinets.reduce((s, c) => s + c.width_mm, 0) + a.upper_cabinets.reduce((s, c) => s + c.width_mm, 0);
    const specs = (items[input.index] && items[input.index].specs) || {};
    const ct = (a.countertop_length_mm > 0 && topLen.has(input.index) ? topLen.get(input.index) : num(a.countertop_length_mm)) / 1000;
    const pushTop = (ct, te) => {
      const tp = te && Number(te.unit_price) > 0 ? te : null;
      // 세라믹 — 원장 1장 값 × 장수 (2026-12-03 대표님 「세라믹은 1장당 가격」)
      if (ct > 0 && tp && tp.unit === '장' && Number.isInteger(tp.qty) && tp.qty > 0) lines.push({ name: `${label} 상판 (${tp.material})`, qty: tp.qty, unit: '장', cost: tp.qty * Number(tp.unit_price), key: 'countertop', source: tp.source });
      else if (ct > 0 && tp && tp.unit !== '장') lines.push({ name: `${label} 상판 (${tp.material})`, qty: Math.round(ct * 100) / 100, unit: 'm', cost: ct * Number(tp.unit_price), key: 'countertop', source: tp.source });
      else if (ct > 0 && te && topsStrict) lines.push({ name: `${label} 상판 (${te.material})`, qty: Math.round(ct * 100) / 100, unit: 'm', key: 'countertop', missing: true, missingKind: 'top' });
      else if (ct > 0) lines.push({ name: `${label} 상판 (인조대리석)`, qty: Math.round(ct * 100) / 100, unit: 'm', cost: ct * Q.countertopPerMeter, key: 'countertop' });
    };
    // 재질이 여럿인 품목 (모듈마다 상판 — 2026-12-09): 재질마다 한 줄 — 그 재질 길이 × 그 재질 단가. 단가 칸이 없는 재질은 「단가 없음」 줄
    const groups = a.countertop_length_mm > 0 ? (topGroups.get(input.index) || []) : [];
    if (groups.length > 1) {
      for (const g of groups) pushTop(g.length / 1000, topList.find((t) => t.index === input.index && t.material === g.material) || (topsStrict ? { material: g.material } : null));
    } else pushTop(ct, topEntry.get(input.index));
    if (Array.isArray(fixturePrices)) {
      for (const f of FIXTURE_LINES) if (a[f.flag]) lines.push(...fixtureLineOf(f, input, specs, Q, fixturePrices));
      continue;
    }
    if (a.has_sink && pickedFixture(specs, 'sink')) lines.push({ name: `${label} 싱크볼`, qty: 1, unit: '개', cost: Q.sinkBowl, key: 'sinkBowl' });
    if (a.has_sink && pickedFixture(specs, 'faucet')) lines.push({ name: `${label} 수전`, qty: 1, unit: '개', cost: Q.faucet, key: 'faucet' });
    if (a.has_hood && pickedFixture(specs, 'hood')) lines.push({ name: `${label} 후드`, qty: 1, unit: '개', cost: Q.hood, key: 'hood' });
  }
  if (demolition !== undefined) demolitionMm = cabinets ? demolitionMmOf(demolition) : 0;
  if (cabinets && demolition === null) lines.push({ name: DEMOLITION_PENDING_NAME, qty: 0, unit: 'm', cost: 0, key: 'demolition', pending: true });
  const dm = demolitionMm / 1000;
  if (dm > 0 && Q.demolitionPerMeter > 0) lines.push({ name: '기존 철거', qty: Math.round(dm * 100) / 100, unit: 'm', cost: dm * Q.demolitionPerMeter, key: 'demolition' });
  return lines;
}

/**
 * @param {Object} input
 * @param {Object} input.design   스냅샷 design_payload
 * @param {Object} input.bom      스냅샷 bom_payload ({materials, hardware})
 * @param {Object|null} input.cutPlan  재단 배치 (없으면 면적으로 원판 추정)
 * @param {Object} [input.settings]  production settings ({standards, crew, costs, quote})
 * @param {Array}  [input.extraItems]  금액이 이미 정해진 줄 (마진을 다시 붙이지 않는다). 기본은 없음
 * @param {Object} [input.range]  {min,max} 배수 — 확인서의 "최종 금액 범위" 문구
 * @param {boolean} [input.partnerPrice]  거래처 금액(본사 → 거래처)도 낼지. 본사 견적만 true
 * @param {Object|null} [input.demolition]  실측에서 확정한 철거 (extraCostLines 의 demolition — undefined 면 예전 셈)
 * @param {Object|null} [input.prices]  동결 때 고른 단가 (price-resolve.js quotePricesOf — quote_payload.prices_used).
 *   있으면 「BOM 요약과 같게」 셈 (2026-12-03 대표님 — 견적 정확도 2단계):
 *     원판 장수 = 재단 배치의 원장 수 (묶음마다 — 재질 · 두께 · 부재 구분 · 색). 재단 배치가 없을 때만 면적 ÷ 수율 (sheets_source 'area')
 *     원판 · 철물 · 엣지 단가 = 동결 때 고른 값 (가격표 → 재고 → 생산 설정). 단가가 없는 줄은 missing_prices 로 남기고 합계에 넣지 않는다
 *     줄마다 price_source (price_list · stock · settings · flat · 묶음마다 다르면 mixed)
 *   없으면(이 값을 박기 전 동결본) 예전 셈 그대로 — 이미 나간 견적 금액이 바뀌지 않는다.
 */
export function calculateSheetQuote({ design, bom, cutPlan, settings = {}, extraItems = [], range = null, partnerPrice = true, demolition = undefined, prices = null }) {
  const S = { ...DEFAULT_STANDARDS, ...(settings.standards || {}) };
  const crew = { ...DEFAULT_CREW, ...(settings.crew || {}) };
  const costs = { ...DEFAULT_COSTS, ...(settings.costs || {}) };
  const Q = { ...DEFAULT_QUOTE, ...(settings.quote || {}) };

  const c = countWork(bom, cutPlan);
  let doors = doorSheets(bom, cutPlan);
  let areaInfo = null;
  const P = prices && typeof prices === 'object' && Array.isArray(prices.boards) ? pricedCabinet(bom, cutPlan, prices) : null;
  if (P && P.sheetsSource === 'cut_plan') {
    c.sheetsPB = P.sheets.body;
    c.sheetsBack = P.sheets.back;
    c.sheetSource = 'cutPlan';
    doors = P.sheets.door;
  } else if (P || Q.sheetBasis !== 'nested') {
    // 면적 기준 — 재료비와 재단·엣지 시간 모두 이 장수로 (자투리를 다음 현장에 쓰므로)
    areaInfo = areaSheets(bom, Q);
    c.sheetsPB = areaInfo.pb;
    c.sheetsBack = areaInfo.back;
    c.sheetSource = 'area';
    doors = areaInfo.door;
  }
  const w = workloadFromCounts(c, S);
  const edgeM = P && P.edgeM !== null ? P.edgeM : edgeMeters(bom);
  const hw = hardwareCounts(bom);
  const installM = installMeters(design);

  // 초당 비용
  const secPerDay = crew.hoursPerDay * 3600 * crew.util;
  const rateCut = Q.cutterMonthly / (Q.workDays * secPerDay);
  const rateAsm = costs.assemblerDay / secPerDay;
  const ratePart = costs.partTimeHourly / (3600 * crew.util);
  const ohSec = Q.overheadPerHour / 3600;

  // 공정 초를 줄별로 나눈다
  const backCutSec = c.sheetsBack * S.cutPerSheet;
  const bodyCutSec = Math.max(0, w.cutter - backCutSec);
  const doorHangSec = c.doors * S.asmPerDoor;
  const bodyAsmSec = w.asmMain + c.boxes * S.packPerBox;

  const hardwareCost = P
    ? P.hardwareCost + c.boxes * Q.fastenerPerBox
    : hw.hinge * Q.hinge + hw.rail * Q.rail + hw.leg * Q.leg + hw.shelfPin * Q.shelfPin + hw.rod * Q.rod + c.boxes * Q.fastenerPerBox;
  const byCut = Boolean(P && P.sheetsSource === 'cut_plan');
  const body = {
    material: byCut ? P.material.body : c.sheetsPB * Q.pbSheet,
    edge: P && P.edgeCost !== null ? P.edgeCost : edgeM * (Q.edgeRoll / Q.edgeRollMeters),
    hardware: hardwareCost,
    labor: bodyCutSec * rateCut + w.edge * ratePart + bodyAsmSec * rateAsm,
    overhead: (bodyCutSec + w.edge + bodyAsmSec) * ohSec,
    fixed: (byCut ? P.sheets.pbBody : c.sheetsPB) * (Q.fixedPerPbSheet || 0), // 고정비 회수 (몸통 PB 장당)
  };
  const back = {
    material: byCut ? P.material.back : c.sheetsBack * Q.backSheet,
    labor: backCutSec * rateCut,
    overhead: backCutSec * ohSec,
  };
  const door = {
    outsourcing: byCut ? P.material.door : doors * Q.doorSheet,
    labor: doorHangSec * rateAsm,
    overhead: doorHangSec * ohSec,
  };
  const install = { outsourcing: installM * Q.installPerMeter };
  // 서랍 박스 — 서랍 1개(자재 목록의 레일 수 — 서랍장 · 붙박이장 안팎 서랍 모두)마다
  const drawerBoxCost = c.drawers * (Q.drawerBox || 0);
  const sum = (o) => Object.values(o).reduce((s, v) => s + v, 0);

  // 원가 줄 — 이름·수량·단위·원가. 가격은 마진율을 바꿔 두 벌로 낸다.
  const costLines = [];
  // 단가 출처 — 「BOM 요약과 같게」 셈(P)일 때만 줄에 남긴다 (예전 동결본의 줄 모양은 그대로)
  const src = (key) => (P ? P.sources[key] || 'settings' : undefined);
  const add = (name, qty, unit, cost, key, source) => { if (qty > 0 && cost > 0) costLines.push({ name, qty, unit, cost, key, source }); };
  add('몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)', c.sheetsPB, '장', sum(body), 'body', src('body'));
  add('뒷판 (MDF 2.7T)', c.sheetsBack, '장', sum(back), 'back', src('back'));
  add('도어 (MDF 18T · 마감·달기 포함)', doors, '장', sum(door), 'door', src('door'));
  add('서랍 박스', c.drawers, '개', drawerBoxCost, 'drawerBox', src('drawerBox'));
  add('시공 (설치 길이 기준)', installM, 'm', sum(install), 'install', src('install'));
  // 몸통 장수가 0 인데 몸통 원가가 있으면(PB 없이 철물만 등) 일식으로 남긴다 — 금액을 조용히 버리지 않는다
  if (!(c.sheetsPB > 0) && sum(body) > 0) add('몸통 부자재·작업 (일식)', 1, '식', sum(body), 'body', src('body'));
  // 상판·설비·철거
  const extraCost = {};
  // 금액이 아직 없는 줄 (철거 미확정) — 이름만 적고 합계에 넣지 않는다
  const pendingItems = [];
  const fixturePrices = P && Array.isArray(prices.fixtures) ? prices.fixtures : undefined;
  const topsStrict = Boolean(P && prices && Number(prices.v) >= 3);
  for (const x of extraCostLines(design, Q, bom, demolition, P && prices ? prices.tops : null, fixturePrices, topsStrict)) {
    if (x.pending) { pendingItems.push({ name: x.name, quantity: '-', unit_price: null, total: 0, pending: true }); continue; }
    if (x.missing) { if (P) P.missing.push({ kind: x.missingKind || 'fixture', name: x.name, qty: x.qty, unit: x.unit }); continue; }
    if (x.qty > 0 && x.cost > 0) { add(x.name, x.qty, x.unit, x.cost, x.key, P ? x.source || EXTRA_SOURCE[x.key] || 'settings' : undefined); extraCost[x.key] = (extraCost[x.key] || 0) + x.cost; }
  }

  const priceWith = (rate) => {
    const lines = costLines.map((l) => {
      const unitPrice = r100((l.cost * (1 + rate)) / l.qty);
      const line = { name: l.name, quantity: `${Math.round(l.qty * 100) / 100}${l.unit}`, unit_price: unitPrice, total: Math.round(unitPrice * l.qty) };
      if (l.source) line.price_source = l.source;
      return line;
    });
    const all = lines.concat(extraItems, pendingItems);
    const sub = all.reduce((t, i) => t + i.total, 0);
    const v = Math.round(sub * 0.1);
    return { items: all, priced: lines.reduce((t, i) => t + i.total, 0), subtotal: sub, vat: v, total: sub + v };
  };
  const customer = priceWith(Q.marginRate);
  const partner = partnerPrice ? priceWith(Q.partnerMarginRate) : null;
  const items = customer.items;
  const { subtotal, vat, total } = customer;
  const cabinetCost = sum(body) + sum(back) + sum(door) + sum(install);
  const costTotal = cabinetCost + drawerBoxCost + sum(extraCost);
  const pricedTotal = customer.priced;

  return {
    method: 'sheet',
    items,
    subtotal,
    vat,
    total,
    range: range && range.min && range.max ? { min: Math.round(total * range.min), max: Math.round(total * range.max) } : null,
    skipped: [],
    // 철거를 어떻게 셌나 — legacy(예전 셈) · unconfirmed(실측 전 미확정) · none(없음) · yes(실측 길이). 도어교체만이면 none
    demolition: demolitionStateOf(design, demolition),
    // 「BOM 요약과 같게」 셈일 때만 — 원판 장수 출처(cut_plan · area)와 단가 없는 줄 (합계에 들지 않았다)
    ...(P ? { sheets_source: P.sheetsSource, missing_prices: P.missing } : {}),
    margin_rate: Q.marginRate,
    // 거래처(인테리어 업체) 금액 — 같은 원가 줄에 거래처 마진율. 본사 견적이 아니면 null
    partner: partner && { items: partner.items, subtotal: partner.subtotal, vat: partner.vat, total: partner.total, margin_rate: Q.partnerMarginRate },
    // ── 대표용 원가 내역 (고객 문서에는 그리지 않는다) ──
    cost: {
      // 최종 지출비용 = 캐비닛(자재·제작·간접비·시공) + 서랍 박스 + 상판·설비·철거. 고객 공급가(정해진 줄 제외) = 이 × (1 + 마진)
      total: Math.round(costTotal),
      cabinet: Math.round(cabinetCost),
      drawerBox: Math.round(drawerBoxCost),
      extras: roundAll(extraCost),
      priced_total: pricedTotal,
      // 몸통 장당 고정비 회수분 — 실제로 나가는 돈이 아니라 고정비를 덮는 매출 몫. 손익 요약은 total 에서 이걸 뺀다
      fixed_recovery: Math.round(body.fixed),
      margin_amount: Math.round(pricedTotal - costTotal),
      partner_margin_amount: partner ? Math.round(partner.priced - costTotal) : null,
      body: roundAll(body),
      back: roundAll(back),
      door: roundAll(door),
      install: roundAll(install),
      quantities: { sheetsPB: c.sheetsPB, sheetsBack: c.sheetsBack, edgeFaces: c.edgeFaces, doorSheets: doors, edgeMeters: Math.round(edgeM * 10) / 10, installMeters: installM, boxes: c.boxes, drawers: c.drawers, doors: c.doors, ...hw },
      seconds: { cutter: Math.round(w.cutter), edge: Math.round(w.edge), asm: Math.round(w.asm) },
      sheet_source: c.sheetSource,
      area_m2: areaInfo ? areaInfo.areaM2 : null,
      ...(P ? { boards: P.boards, hardware_lines: P.hardware, edge_lines: P.edge } : {}),
    },
  };
}

/**
 * 단가 없는 줄 (견적 합계에 들지 않은 것) — 발행 응답 · 플래너 보내기 답에 싣는 모양. 예전 동결본(칸 없음)이면 null.
 *   이름 · 수량 · 단위뿐 (금액 없음 — 직원 계정이 받아도 된다)
 */
export function missingPricesOf(quote) {
  const list = quote && Array.isArray(quote.missing_prices) ? quote.missing_prices : null;
  return list && list.map((m) => ({ kind: m.kind, name: m.name, qty: m.qty, unit: m.unit }));
}

/** 상판 · 설비 · 철거 줄의 단가 출처 — 설비(싱크볼 · 수전 · 후드)는 생산 설정의 정액. 상품을 고른 설비는 줄이 source 'catalog' 를 가져온다 (3단계) */
const EXTRA_SOURCE = Object.freeze({ countertop: 'settings', demolition: 'settings', sinkBowl: 'flat', faucet: 'flat', hood: 'flat' });

/** price-resolve 출처 → 견적 줄 출처 이름 */
//   self = 공장에서 직접 만드는 철물 (손잡이 목찬넬 — 값 0, price-resolve.js SELF_MADE_HARDWARE)
//   included = 다른 줄 값에 든 철물 (손잡이 C찬넬 — 값 0, 막대 · 꺽쇠 · 마감캡으로 받는다 — price-resolve.js C_CHANNEL_HANDLE, 2026-12-09)
const SOURCE_NAME = Object.freeze({ list: 'price_list', stock: 'stock', catalog: 'catalog', settings: 'settings', self: 'self', included: 'included' });
const hasPrice = (p) => Boolean(p) && typeof p.unit_price === 'number' && Number.isFinite(p.unit_price) && p.unit_price >= 0;
const sourceName = (p) => SOURCE_NAME[p.source] || 'settings';
/** 여러 묶음의 출처를 줄 하나로 — 같으면 그 값, 섞이면 mixed (묶음마다는 cost.boards) */
function oneSource(list) {
  const set = [...new Set(list)];
  return set.length === 1 ? set[0] : set.length ? 'mixed' : null;
}

/**
 * 「BOM 요약과 같게」 캐비닛 자재 — 원장 묶음 · 철물 · 엣지에 동결된 단가(prices)를 곱한다 (순수).
 *   원장 묶음 = 재단 배치(boardGroupsOf). 재단 배치가 없으면 sheetsSource 'area' — 장수 · 원판 단가는 예전 면적 셈 (생산 설정).
 * @returns {{sheetsSource:'cut_plan'|'area', sheets:{body,back,door,pbBody}, material:{body,back,door}, edgeM:number|null, edgeCost:number|null,
 *   hardwareCost:number, sources:object, missing:object[], boards:object[], hardware:object[], edge:object[]}}
 */
export function pricedCabinet(bom, cutPlan, prices) {
  const groups = boardGroupsOf(cutPlan);
  const missing = [];
  const sheets = { body: 0, back: 0, door: 0, pbBody: 0 };
  const material = { body: 0, back: 0, door: 0 };
  const kindSources = { body: [], back: [], door: [] };
  const boards = [];
  const boardPrice = new Map((prices.boards || []).map((b) => [b.key, b]));
  for (const g of groups || []) {
    const p = boardPrice.get(g.key) || null;
    sheets[g.kind] += g.sheets;
    if (g.kind === 'body' && /^PB/i.test(g.material)) sheets.pbBody += g.sheets;
    const ok = hasPrice(p);
    if (ok) {
      material[g.kind] += g.sheets * p.unit_price;
      kindSources[g.kind].push(sourceName(p));
    } else {
      missing.push({ kind: 'board', name: `${BOARD_KIND_LABEL[g.kind]} ${g.material} ${g.thickness}T${g.color ? ` ${g.color}` : ''}`, qty: g.sheets, unit: '장' });
    }
    boards.push({ material: g.material, thickness: g.thickness, kind: g.kind, color: g.color || null, sheets: g.sheets,
      unit_price: ok ? p.unit_price : null, price_source: ok ? sourceName(p) : null, amount: ok ? Math.round(g.sheets * p.unit_price) : null });
  }
  // 철물 단가 — 분류 · 품목 (· C찬넬 막대는 색). 색 없이 박힌 동결본(12-09 전)의 C찬넬 막대는 색 없는 줄로 찾는다
  const hwPrice = new Map((prices.hardware || []).map((h) => [`${h.category}|${h.item}|${h.color || ''}`, h]));
  let hardwareCost = 0;
  const hardware = pricedHardwareLinesOf(bom).map((h) => {
    const p = hwPrice.get(`${h.category}|${h.item}|${h.color || ''}`) || (h.color ? hwPrice.get(`${h.category}|${h.item}|`) : null) || null;
    const ok = hasPrice(p);
    if (ok) hardwareCost += h.qty * p.unit_price;
    else missing.push({ kind: 'hardware', name: `${h.category} ${h.item}${h.color ? ` ${h.color}` : ''}`.trim(), qty: h.qty, unit: '개' });
    return { category: h.category, item: h.item, ...(h.color ? { color: h.color } : {}), qty: h.qty, unit_price: ok ? p.unit_price : null, price_source: ok ? sourceName(p) : null,
      ...(ok && p.part_id ? { part_id: p.part_id, part_name: p.part_name || null } : {}) };
  });
  const lines = edgeLinesOf(bom);
  const edgePrice = new Map((prices.edge || []).map((e) => [Number(e.t), e]));
  // 엣지 두께가 적힌 BOM 이면 두께마다 (단가 없는 두께는 0 + 단가 없음), 옛 BOM 이면 null — 예전 셈(PB 행 길이 × 0.6T)
  let edgeM = lines.length ? 0 : null;
  let edgeCost = lines.length ? 0 : null;
  const edge = lines.map((e) => {
    const p = edgePrice.get(e.t) || null;
    const ok = hasPrice(p);
    if (ok) {
      edgeM += e.m;
      edgeCost += e.m * p.unit_price;
    } else {
      missing.push({ kind: 'edge', name: `엣지 ${e.t}T`, qty: e.m, unit: 'm' });
    }
    return { t: e.t, m: e.m, unit_price: ok ? p.unit_price : null, price_source: ok ? sourceName(p) : null };
  });
  const cut = Boolean(groups);
  const sources = {
    body: (cut && oneSource(kindSources.body)) || 'settings',
    back: (cut && oneSource(kindSources.back)) || 'settings',
    door: (cut && oneSource(kindSources.door)) || 'settings',
    drawerBox: 'settings',
    install: 'settings',
  };
  return { sheetsSource: cut ? 'cut_plan' : 'area', sheets, material, edgeM, edgeCost, hardwareCost, sources, missing, boards, hardware, edge };
}

function demolitionStateOf(design, demolition) {
  if (demolition === undefined) return 'legacy';
  const cabinets = buildQuoteInputs(design).some((i) => i.category !== 'door');
  if (!cabinets) return 'none';
  return demolition === null ? 'unconfirmed' : demolition.state;
}

function roundAll(o) {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]));
}

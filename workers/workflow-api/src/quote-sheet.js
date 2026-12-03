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

/** 철물 분류(HardwareExtractor) → 단가 키 — 견적이 값을 매기는 다섯. hardwareCounts 와 플래너 BOM 요약 단가가 같이 쓴다 */
export const HARDWARE_PRICE_KEYS = Object.freeze({ 경첩: 'hinge', 레일: 'rail', 다리발: 'leg', 브라켓: 'shelfPin', 옷봉: 'rod' });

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

/**
 * 설비를 골랐나 — 앱으로 보낸 품목 사양에 그 자리의 상품이 있을 때만 (2026-12-02 대표님 「싱크볼, 수전, 선택 되지 않았는데 견적에 들어가 있음」).
 *   상판 발주에서 고른 모델(sinkModelId · faucetModelId) 또는 설비장에서 고른 상품(fixtureParts 의 그 자리).
 */
function pickedFixture(specs, slot) {
  const s = specs || {};
  const modelKey = { sink: 'sinkModelId', faucet: 'faucetModelId' }[slot];
  if (modelKey && s[modelKey]) return true;
  return Array.isArray(s.fixtureParts) && s.fixtureParts.some((p) => p && p.slot === slot && p.name);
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
 */
export function extraCostLines(design, Q, bom = null, demolition = undefined) {
  const items = (design && Array.isArray(design.items)) ? design.items : [];
  const topLen = bomTopLengths(bom);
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
    if (ct > 0) lines.push({ name: `${label} 상판 (인조대리석)`, qty: Math.round(ct * 100) / 100, unit: 'm', cost: ct * Q.countertopPerMeter, key: 'countertop' });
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
 */
export function calculateSheetQuote({ design, bom, cutPlan, settings = {}, extraItems = [], range = null, partnerPrice = true, demolition = undefined }) {
  const S = { ...DEFAULT_STANDARDS, ...(settings.standards || {}) };
  const crew = { ...DEFAULT_CREW, ...(settings.crew || {}) };
  const costs = { ...DEFAULT_COSTS, ...(settings.costs || {}) };
  const Q = { ...DEFAULT_QUOTE, ...(settings.quote || {}) };

  const c = countWork(bom, cutPlan);
  let doors = doorSheets(bom, cutPlan);
  let areaInfo = null;
  if (Q.sheetBasis !== 'nested') {
    // 면적 기준 — 재료비와 재단·엣지 시간 모두 이 장수로 (자투리를 다음 현장에 쓰므로)
    areaInfo = areaSheets(bom, Q);
    c.sheetsPB = areaInfo.pb;
    c.sheetsBack = areaInfo.back;
    c.sheetSource = 'area';
    doors = areaInfo.door;
  }
  const w = workloadFromCounts(c, S);
  const edgeM = edgeMeters(bom);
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

  const hardwareCost = hw.hinge * Q.hinge + hw.rail * Q.rail + hw.leg * Q.leg + hw.shelfPin * Q.shelfPin + hw.rod * Q.rod + c.boxes * Q.fastenerPerBox;
  const body = {
    material: c.sheetsPB * Q.pbSheet,
    edge: edgeM * (Q.edgeRoll / Q.edgeRollMeters),
    hardware: hardwareCost,
    labor: bodyCutSec * rateCut + w.edge * ratePart + bodyAsmSec * rateAsm,
    overhead: (bodyCutSec + w.edge + bodyAsmSec) * ohSec,
    fixed: c.sheetsPB * (Q.fixedPerPbSheet || 0), // 고정비 회수 (장당)
  };
  const back = {
    material: c.sheetsBack * Q.backSheet,
    labor: backCutSec * rateCut,
    overhead: backCutSec * ohSec,
  };
  const door = {
    outsourcing: doors * Q.doorSheet,
    labor: doorHangSec * rateAsm,
    overhead: doorHangSec * ohSec,
  };
  const install = { outsourcing: installM * Q.installPerMeter };
  // 서랍 박스 — 서랍 1개(자재 목록의 레일 수 — 서랍장 · 붙박이장 안팎 서랍 모두)마다
  const drawerBoxCost = c.drawers * (Q.drawerBox || 0);
  const sum = (o) => Object.values(o).reduce((s, v) => s + v, 0);

  // 원가 줄 — 이름·수량·단위·원가. 가격은 마진율을 바꿔 두 벌로 낸다.
  const costLines = [];
  const add = (name, qty, unit, cost, key) => { if (qty > 0 && cost > 0) costLines.push({ name, qty, unit, cost, key }); };
  add('몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)', c.sheetsPB, '장', sum(body), 'body');
  add('뒷판 (MDF 2.7T)', c.sheetsBack, '장', sum(back), 'back');
  add('도어 (MDF 18T · 마감·달기 포함)', doors, '장', sum(door), 'door');
  add('서랍 박스', c.drawers, '개', drawerBoxCost, 'drawerBox');
  add('시공 (설치 길이 기준)', installM, 'm', sum(install), 'install');
  // 몸통 장수가 0 인데 몸통 원가가 있으면(PB 없이 철물만 등) 일식으로 남긴다 — 금액을 조용히 버리지 않는다
  if (!(c.sheetsPB > 0) && sum(body) > 0) add('몸통 부자재·작업 (일식)', 1, '식', sum(body), 'body');
  // 상판·설비·철거
  const extraCost = {};
  // 금액이 아직 없는 줄 (철거 미확정) — 이름만 적고 합계에 넣지 않는다
  const pendingItems = [];
  for (const x of extraCostLines(design, Q, bom, demolition)) {
    if (x.pending) { pendingItems.push({ name: x.name, quantity: '-', unit_price: null, total: 0, pending: true }); continue; }
    if (x.qty > 0 && x.cost > 0) { add(x.name, x.qty, x.unit, x.cost, x.key); extraCost[x.key] = (extraCost[x.key] || 0) + x.cost; }
  }

  const priceWith = (rate) => {
    const lines = costLines.map((l) => {
      const unitPrice = r100((l.cost * (1 + rate)) / l.qty);
      return { name: l.name, quantity: `${Math.round(l.qty * 100) / 100}${l.unit}`, unit_price: unitPrice, total: Math.round(unitPrice * l.qty) };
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
    },
  };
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

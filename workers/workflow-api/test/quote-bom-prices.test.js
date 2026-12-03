/**
 * 고객 견적 자재 = BOM 요약과 같게 (2026-12-03 대표님 — 견적 정확도 2단계).
 *
 *   원판 장수 = 재단 배치 원장 수 (묶음마다 — 재질 · 두께 · 부재 구분 · 색), 재단 배치가 없을 때만 면적 ÷ 수율
 *   단가 = 가격표(색마다) → 재고 → 생산 설정 (price-resolve.js — 플래너 POST /planner/prices 와 같은 함수)
 *   단가 없는 줄 = missing_prices (합계에 넣지 않는다) · 줄마다 price_source · 마진 × 1.2 · 반올림은 예전 그대로
 *
 * 골든 셋 (손으로 셈한 값 — 인건비 · 간접비를 0 으로 두어 줄 금액이 자재 × 1.2 로만 정해지게):
 *   ① 일자 싱크대 2400 · ② ㄱ자 멍장 싱크대 · ③ 냉장고장
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateSheetQuote, boardGroupsOf, boardAskOf, edgeLinesOf } from '../src/quote-sheet.js';
import { quotePricesOf } from '../src/price-resolve.js';
import { priceLines } from '../src/planner-prices.js';
import { DEFAULT_QUOTE } from '../src/production/standards.js';

/** 인건비 · 간접비 0 — 줄 원가 = 자재 + 엣지 + 철물 + 고정비 회수 (손 셈이 되게). 그 밖의 값은 기본값 */
const SETTINGS = { quote: { cutterMonthly: 0, overheadPerHour: 0 }, costs: { assemblerDay: 0, partTimeHourly: 0 } };
const Q = { ...DEFAULT_QUOTE, ...SETTINGS.quote };
const NO_DEMOLITION = { state: 'none' };

/** 자재 가격표 줄 (price-lists.js 모양) — 몸통 「화이트 PB」 15T · 도어 SM-01 · MFB-303 18T */
const LIST = [
  { kind: 'body', color_name: '화이트', code: 'PB', thickness: 15, unit_price: 30000 },
  { kind: 'door', color_name: '매트 화이트', code: 'SM-01', thickness: 18, unit_price: 62000 },
  { kind: 'door', color_name: '윈체스터월넛', code: 'MFB-303', thickness: 18, unit_price: 71000 },
];
/** 앱 자재 카탈로그 materials.vendor_code — 설계 코드 → 공급사 코드 */
const VENDOR = new Map([['YR-SM-01', 'SM-01'], ['YR-MFB-303', 'MFB-303']]);
const vendorCodeOf = (c) => VENDOR.get(c) || '';

const sheetsOf = (spec) => {
  const out = [];
  for (const [material, thickness, partClass, color, n] of spec) {
    for (let i = 0; i < n; i++) out.push({ no: out.length + 1, material, thickness, partClass, ...(color ? { color } : {}), size: { w: 1220, h: 2440 }, parts: [] });
  }
  return { version: 1, sheets: out };
};
/** 몸통 옆판 행 (통 수 = 이 행 수) */
const sides = (n) => Array.from({ length: n }, (_, i) => ({ partId: `m${i}-body:side-1`, part: '옆판', material: 'PB', thickness: 15, w: 550, h: 700, qty: 2 }));
const edgeRow = (t, mm) => ({ partId: `e${t}`, part: '선반', material: 'PB', thickness: 15, w: 500, h: 300, qty: 1, edgeT: t, edgeLen: mm });

function quoteOf(fx, ctx) {
  const prices = quotePricesOf(ctx, { bom: fx.bom, cutPlan: fx.cutPlan, vendorCodeOf });
  return { prices, q: calculateSheetQuote({ design: fx.design, bom: fx.bom, cutPlan: fx.cutPlan, settings: SETTINGS, demolition: NO_DEMOLITION, prices }) };
}
const lineOf = (q) => q.items.map((i) => [i.name, i.quantity, i.unit_price, i.total, i.price_source]);

// ① 일자 싱크대 2400 — 하부 개수대 1000 · 서랍장 800 · 가스대 600, 상부 1200 · 후드 600 · 600, 싱크볼 · 수전 고름, 석재 상판 줄 2400
const SINK_I = {
  design: { items: [{ categoryId: 'sink', labelName: '싱크대', w: 2400, specs: { sinkModelId: 'S1', faucetModelId: 'F1' }, modules: [
    { pos: 'lower', type: 'sink', w: 1000, h: 870 }, { pos: 'lower', type: 'storage', w: 800, h: 870, isDrawer: true }, { pos: 'lower', type: 'cook', w: 600, h: 870 },
    { pos: 'upper', type: 'storage', w: 1200, h: 720 }, { pos: 'upper', type: 'hood', w: 600, h: 720 }, { pos: 'upper', type: 'storage', w: 600, h: 720 },
  ] }] },
  bom: {
    materials: [...sides(5), edgeRow(0.6, 30000), edgeRow(1, 4000),
      { partId: 'line|0-top', part: '상판', slot: 'top', material: '인조대리석', thickness: 12, w: 2400, h: 600, qty: 1 }],
    hardware: [{ category: '경첩', item: '댐핑 경첩', qty: 8 }, { category: '레일', item: '언더레일', qty: 2 }, { category: '다리발', item: '조절 다리발', qty: 12 }, { category: '손잡이', item: '목찬넬', qty: 3 }],
  },
  cutPlan: sheetsOf([['PB', 15, '본체', '화이트 PB', 4], ['MDF', 2.7, '뒷판', '화이트', 2], ['MDF', 18, '도어', 'YR-SM-01', 2]]),
};
const CTX_I = { stock: new Map([['B|MDF|2.7', { unit_price: 18000, unit: '장' }]]), quote: Q, listItems: LIST };

test('① 일자 2400 — 원장 = 재단 배치, 몸통 · 도어 = 가격표 색, 우라 = 재고, 손잡이 · 엣지 1T = 단가 없음', () => {
  const { q } = quoteOf(SINK_I, CTX_I);
  // 몸통 원가 = PB 4 × 30,000 + 엣지 30m × 165 + 철물(경첩 8 × 460 + 레일 2 × 8,600 + 다리발 12 × 600 + 통 5 × 1,800) + 고정비 4 × 31,500
  //          = 120,000 + 4,950 + 37,080 + 126,000 = 288,030 → 장당 288,030 × 1.2 ÷ 4 = 86,409 → 86,400
  assert.deepEqual(lineOf(q), [
    ['몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)', '4장', 86400, 345600, 'price_list'],
    ['뒷판 (MDF 2.7T)', '2장', 21600, 43200, 'stock'], // 2 × 18,000 × 1.2 ÷ 2
    ['도어 (MDF 18T · 마감·달기 포함)', '2장', 74400, 148800, 'price_list'], // SM-01 62,000 × 1.2
    ['서랍 박스', '2개', 50000, 100000, 'settings'], // 레일 2 × 41,667 × 1.2 ÷ 2 = 50,000.4
    ['시공 (설치 길이 기준)', '4.8m', 48000, 230400, 'settings'], // 2.4 + 2.4
    ['싱크대 상판 (인조대리석)', '2.4m', 160000, 384000, 'settings'], // 133,333 × 1.2 = 159,999.6
    ['싱크대 싱크볼', '1개', 66000, 66000, 'flat'],
    ['싱크대 수전', '1개', 36000, 36000, 'flat'],
  ]);
  assert.deepEqual([q.subtotal, q.vat, q.total], [1354000, 135400, 1489400]);
  assert.equal(q.sheets_source, 'cut_plan');
  assert.deepEqual(q.missing_prices, [
    { kind: 'hardware', name: '손잡이 목찬넬', qty: 3, unit: '개' },
    { kind: 'edge', name: '엣지 1T', qty: 4, unit: 'm' },
  ]);
  assert.equal(q.margin_rate, 0.2);
  // 거래처 금액도 같은 원가 줄 × 1.08
  assert.equal(q.partner.items[0].unit_price, 77800); // 288,030 × 1.08 ÷ 4 = 77,768.1
});

// ② ㄱ자 멍장 — 하부 멍장 1000(벽 띄움 50) · 개수대 900 · 600, 상부 900 · 600. 가격표 없음 · 몸통 PB 재고 31,000 · 도어 엔진 색(가격표에 없음) → 생산 설정
const SINK_L = {
  design: { items: [{ categoryId: 'sink', labelName: 'ㄱ자 싱크대', w: 2500, specs: { layoutShape: 'L' }, modules: [
    { id: 'corner-blind-lower-1', pos: 'lower', type: 'storage', w: 1000, h: 870 }, { pos: 'lower', type: 'sink', w: 900, h: 870 }, { pos: 'lower', type: 'storage', w: 600, h: 870 },
    { pos: 'upper', type: 'storage', w: 900, h: 720 }, { pos: 'upper', type: 'storage', w: 600, h: 720 },
  ] }] },
  bom: {
    materials: [...sides(5), edgeRow(0.6, 22000)],
    hardware: [{ category: '경첩', item: '댐핑 경첩', qty: 10 }, { category: '다리발', item: '조절 다리발', qty: 12 }, { category: '브라켓', item: '선반 다보', qty: 8 }],
  },
  cutPlan: sheetsOf([['PB', 15, '본체', null, 5], ['MDF', 2.7, '뒷판', null, 2], ['MDF', 18, '도어', 'WH-01', 3]]),
};
const CTX_L = { stock: new Map([['B|PB|15', { unit_price: 31000, unit: '장' }]]), quote: Q, listItems: [] };

test('② ㄱ자 멍장 — 몸통 = 재고, 우라 · 도어 = 생산 설정, 상판 = 하부 폭 + 멍장 벽 띄움 50', () => {
  const { q } = quoteOf(SINK_L, CTX_L);
  // 몸통 = 5 × 31,000 + 22m × 165 + (10 × 460 + 12 × 600 + 8 × 20 + 5 × 1,800) + 5 × 31,500 = 155,000 + 3,630 + 20,960 + 157,500 = 337,090
  assert.deepEqual(lineOf(q), [
    ['몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)', '5장', 80900, 404500, 'stock'], // 337,090 × 1.2 ÷ 5 = 80,901.6
    ['뒷판 (MDF 2.7T)', '2장', 23400, 46800, 'settings'],
    ['도어 (MDF 18T · 마감·달기 포함)', '3장', 120000, 360000, 'settings'],
    ['시공 (설치 길이 기준)', '4m', 48000, 192000, 'settings'],
    ['ㄱ자 싱크대 상판 (인조대리석)', '2.55m', 160000, 408000, 'settings'], // 2,500 + 50
  ]);
  assert.deepEqual([q.subtotal, q.vat, q.total], [1411300, 141130, 1552430]);
  assert.deepEqual(q.missing_prices, []);
});

// ③ 냉장고장 — 냉장고 자리 700(시공 길이에서 뺀다) · 키큰장 600 · 홈카페장 900 (높이 2290 → 시공 2배). 몸통 색 둘(가격표 · 생산 설정), 도어 색 둘(가격표)
const FRIDGE = {
  design: { items: [{ categoryId: 'fridge', labelName: '냉장고장', w: 2200, specs: {}, modules: [
    { type: 'fridge', w: 700, h: 2290 }, { type: 'tall', w: 600, h: 2290 }, { type: 'homecafe', w: 900, h: 2290 },
  ] }] },
  bom: {
    materials: [...sides(2), edgeRow(0.6, 18500)],
    hardware: [{ category: '경첩', item: '댐핑 경첩', qty: 12 }, { category: '다리발', item: '조절 다리발', qty: 8 }],
  },
  cutPlan: sheetsOf([['PB', 15, '본체', '화이트 PB', 4], ['PB', 15, '본체', '오크 PB', 1], ['MDF', 2.7, '뒷판', null, 1],
    ['MDF', 18, '도어', 'YR-MFB-303', 3], ['MDF', 18, '도어', 'YR-SM-01', 1]]),
};
const CTX_F = { stock: new Map(), quote: Q, listItems: LIST };

test('③ 냉장고장 — 몸통 색마다 단가(가격표 + 생산 설정 = mixed), 도어 색마다 가격표, 냉장고 자리는 시공에서 뺀다', () => {
  const { q } = quoteOf(FRIDGE, CTX_F);
  // 몸통 = 4 × 30,000 + 1 × 32,000 + 18.5m × 165 + (12 × 460 + 8 × 600 + 2 × 1,800) + 5 × 31,500 = 152,000 + 3,052.5 + 13,920 + 157,500 = 326,472.5
  // 도어 = 3 × 71,000 + 1 × 62,000 = 275,000
  assert.deepEqual(lineOf(q), [
    ['몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)', '5장', 78400, 392000, 'mixed'], // 326,472.5 × 1.2 ÷ 5 = 78,353.4
    ['뒷판 (MDF 2.7T)', '1장', 23400, 23400, 'settings'],
    ['도어 (MDF 18T · 마감·달기 포함)', '4장', 82500, 330000, 'price_list'],
    ['시공 (설치 길이 기준)', '3m', 48000, 144000, 'settings'], // 0.6 × 2 + 0.9 × 2
  ]);
  assert.deepEqual([q.subtotal, q.vat, q.total], [889400, 88940, 978340]);
  assert.deepEqual(q.cost.boards.map((b) => [b.kind, b.color, b.sheets, b.unit_price, b.price_source]), [
    ['body', '화이트 PB', 4, 30000, 'price_list'],
    ['body', '오크 PB', 1, 32000, 'settings'],
    ['back', null, 1, 19500, 'settings'],
    ['door', 'YR-MFB-303', 3, 71000, 'price_list'],
    ['door', 'YR-SM-01', 1, 62000, 'price_list'],
  ]);
});

test('단가는 동결 때 박힌 값 — 가격표 · 생산 설정이 바뀌어도 같은 동결본의 다시 계산은 같은 금액', () => {
  const { prices, q } = quoteOf(SINK_I, CTX_I);
  const again = calculateSheetQuote({ design: SINK_I.design, bom: SINK_I.bom, cutPlan: SINK_I.cutPlan, settings: SETTINGS, demolition: NO_DEMOLITION, prices: JSON.parse(JSON.stringify(prices)) });
  assert.equal(again.total, q.total);
  // 가격표가 바뀐 뒤 새로 고르면 달라진다 (새 동결본만)
  const cheaper = quoteOf(SINK_I, { ...CTX_I, listItems: LIST.map((it) => (it.code === 'SM-01' ? { ...it, unit_price: 50000 } : it)) });
  assert.ok(cheaper.q.total < q.total);
});

test('플래너 BOM 요약과 같은 단가 — 같은 원장 묶음을 POST /planner/prices 로 물은 값 = 견적이 박은 값', () => {
  for (const [fx, ctx] of [[SINK_I, CTX_I], [SINK_L, CTX_L], [FRIDGE, CTX_F]]) {
    const prices = quotePricesOf(ctx, { bom: fx.bom, cutPlan: fx.cutPlan, vendorCodeOf });
    const asks = boardGroupsOf(fx.cutPlan).map((g) => boardAskOf(g, vendorCodeOf));
    const planner = priceLines({ boards: asks, hardware: fx.bom.hardware.map((h) => ({ category: h.category, item: h.item })), edge: edgeLinesOf(fx.bom).map((e) => ({ t: e.t })) }, ctx.stock, ctx.quote, ctx.listItems);
    assert.deepEqual(prices.boards.map((b) => [b.unit_price, b.source]), planner.boards.map((b) => [b.unit_price, b.source]));
    assert.deepEqual(prices.hardware.map((b) => [b.unit_price, b.source]), planner.hardware.map((b) => [b.unit_price, b.source]));
    assert.deepEqual(prices.edge.map((b) => [b.unit_price, b.source]), planner.edge.map((b) => [b.unit_price, b.source]));
  }
});

test('재단 배치가 없으면 면적 ÷ 수율 (sheets_source area) · 원판 단가는 생산 설정', () => {
  const fx = { ...SINK_L, cutPlan: null, bom: { ...SINK_L.bom, materials: [...SINK_L.bom.materials, { partId: 'd1', part: '도어', material: 'MDF', thickness: 18, w: 600, h: 700, qty: 4 }] } };
  const { q } = quoteOf(fx, CTX_L);
  assert.equal(q.sheets_source, 'area');
  assert.equal(q.cost.sheet_source, 'area');
  const door = q.items.find((i) => i.name.startsWith('도어'));
  assert.equal(door.quantity, '1장'); // 1.68㎡ ÷ (2.9768㎡ × 0.8) = 0.71 → 0.5 단위 올림
  assert.equal(door.price_source, 'settings');
});

test('예전 동결본(prices 없음)은 예전 셈 그대로 — 줄에 price_source · missing_prices 가 없다', () => {
  const q = calculateSheetQuote({ design: SINK_I.design, bom: SINK_I.bom, cutPlan: SINK_I.cutPlan, settings: SETTINGS, demolition: NO_DEMOLITION });
  assert.equal(q.missing_prices, undefined);
  assert.equal(q.sheets_source, undefined);
  assert.ok(q.items.every((i) => !('price_source' in i)));
});

test('단가 없는 줄 — 발행 답 · 플래너 보내기 답의 모양 (이름 · 수량 · 단위만), 예전 동결본은 null', async () => {
  const { missingPricesOf } = await import('../src/quote-sheet.js');
  const { q } = quoteOf(SINK_I, CTX_I);
  assert.deepEqual(missingPricesOf(q), [
    { kind: 'hardware', name: '손잡이 목찬넬', qty: 3, unit: '개' },
    { kind: 'edge', name: '엣지 1T', qty: 4, unit: 'm' },
  ]);
  assert.equal(missingPricesOf({ total: 1 }), null);
  assert.equal(missingPricesOf(null), null);
});

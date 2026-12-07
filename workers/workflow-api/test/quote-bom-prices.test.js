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
    hardware: [{ category: '경첩', item: '댐핑 경첩', qty: 8 }, { category: '레일', item: '언더레일', qty: 2 }, { category: '다리발', item: '조절 다리발', qty: 12 }, { category: '손잡이', item: '스마트바', qty: 3 }],
  },
  cutPlan: sheetsOf([['PB', 15, '본체', '화이트 PB', 4], ['MDF', 2.7, '뒷판', '화이트', 2], ['MDF', 18, '도어', 'YR-SM-01', 2]]),
};
const CTX_I = { stock: new Map([['B|MDF|2.7', { unit_price: 18000, unit: '장' }]]), quote: Q, listItems: LIST };

test('① 일자 2400 — 원장 = 재단 배치, 몸통 · 도어 = 가격표 색, 우라 = 재고, 손잡이(스마트바) · 엣지 1T = 단가 없음', () => {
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
    { kind: 'hardware', name: '손잡이 스마트바', qty: 3, unit: '개' },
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
    { kind: 'hardware', name: '손잡이 스마트바', qty: 3, unit: '개' },
    { kind: 'edge', name: '엣지 1T', qty: 4, unit: 'm' },
  ]);
  assert.equal(missingPricesOf({ total: 1 }), null);
  assert.equal(missingPricesOf(null), null);
});

// ── 3단계 — 부자재 = 철물 · 부속 카탈로그 (2026-12-03 대표님 「매입가 → 참고가, 둘 다 없으면 단가 없음」, DB 0091) ──
import { catalogDefaultsFromRows, fixturePicksOf, fixturePriceOf, partUnitPrice } from '../src/catalog-prices.js';
import { resolveHardwarePrice } from '../src/price-resolve.js';

const FACTORY = 'c0000000-0000-4000-8000-000000000001';
const HQ_CO = 'c0000000-0000-4000-8000-0000000000aa';
const PID = (n) => `d0000000-0000-4000-8000-00000000000${n}`;
/** 팩토리가 「견적에 사용」으로 고른 철물 — 경첩 매입가 1,300 · 손잡이 참고가만 4,500 · 걸레받이카바 값 없음 */
const CATALOG = catalogDefaultsFromRows([
  { id: PID(1), engine_kind: '경첩', brand: '문주', name: '댐핑 경첩 110도', buy_price: 1300, ref_price: 1800 },
  { id: PID(2), engine_kind: '손잡이', brand: '', name: '스마트바 손잡이', buy_price: null, ref_price: 4500 },
  { id: PID(3), engine_kind: '걸레받이카바', brand: '', name: '걸레받이 카바', buy_price: null, ref_price: null },
]);
/** 설계에서 고른 설비 상품 줄 (part_items) — 싱크볼 = 내 팩토리 매입가 · 수전 = 공용 목록(다담 공장) 참고가 + 옵션 · 쿡탑 = 값 없음 */
const PARTS = new Map([
  [PID(4), { id: PID(4), company_id: FACTORY, brand: '백조', name: '사각볼 850', buy_price: 85000, ref_price: 120000, options: [] }],
  [PID(5), { id: PID(5), company_id: HQ_CO, brand: '대림', name: '거위목 수전', buy_price: 30000, ref_price: 42000, options: [{ g: '색', l: '건메탈', d: 5000, x: false }] }],
  [PID(6), { id: PID(6), company_id: FACTORY, brand: '', name: '하이브리드 쿡탑', buy_price: null, ref_price: null, options: [] }],
]);
const withPicks = (fx, picks) => ({ ...fx, design: { items: fx.design.items.map((it, i) => (i === 0 ? { ...it, specs: { ...it.specs, fixtureParts: picks } } : it)) } });
function catalogQuoteOf(fx, ctx) {
  const fixtures = fixturePicksOf(fx.design).map((pk) => fixturePriceOf(pk, PARTS, FACTORY));
  const prices = quotePricesOf({ ...ctx, catalog: CATALOG }, { bom: fx.bom, cutPlan: fx.cutPlan, vendorCodeOf, fixtures });
  return { prices, q: calculateSheetQuote({ design: fx.design, bom: fx.bom, cutPlan: fx.cutPlan, settings: SETTINGS, demolition: NO_DEMOLITION, prices }) };
}

test('카탈로그 단가 — 내 상품은 매입가 → 참고가, 공용 상품은 참고가만, 둘 다 없으면 null', () => {
  assert.deepEqual(partUnitPrice({ buy_price: 1300, ref_price: 1800 }, true), { unit_price: 1300, price_kind: 'buy' });
  assert.deepEqual(partUnitPrice({ buy_price: null, ref_price: 1800 }, true), { unit_price: 1800, price_kind: 'ref' });
  assert.deepEqual(partUnitPrice({ buy_price: 1300, ref_price: 1800 }, false), { unit_price: 1800, price_kind: 'ref' });
  assert.equal(partUnitPrice({ buy_price: null, ref_price: null }, true), null);
  assert.deepEqual([...CATALOG.keys()], ['경첩', '손잡이', '걸레받이카바']);
  assert.equal(CATALOG.get('경첩').part_name, '문주 댐핑 경첩 110도');
  // 엔진 철물 분류가 아니면 버린다
  assert.equal(catalogDefaultsFromRows([{ id: PID(7), engine_kind: '싱크볼', name: 'x', ref_price: 1 }]).size, 0);
});

test('설비 상품 — id 있는 줄만 · 수량 1 ~ 20 · 옵션 금액을 더한다 · 못 읽은 상품은 값 없음', () => {
  const fx = withPicks(SINK_I, [
    { slot: 'sink', id: PID(4), qty: 1, name: '사각볼 850' }, { slot: 'faucet', id: PID(5), name: '거위목 수전', option: '건메탈' },
    { slot: 'hood', name: '이름만 고른 후드' }, { slot: 'cooktop', id: PID(6), qty: 99, name: '하이브리드 쿡탑' }, { slot: 'oven', id: PID(4), name: 'x' },
  ]);
  const picks = fixturePicksOf(fx.design);
  assert.deepEqual(picks.map((p) => [p.slot, p.qty, p.option]), [['sink', 1, ''], ['faucet', 1, '건메탈'], ['cooktop', 1, '']]);
  const prices = picks.map((pk) => fixturePriceOf(pk, PARTS, FACTORY));
  assert.deepEqual(prices.map((p) => [p.slot, p.unit_price, p.price_kind, p.source]), [
    ['sink', 85000, 'buy', 'catalog'], ['faucet', 47000, 'ref', 'catalog'], ['cooktop', null, null, null],
  ]);
  assert.equal(fixturePriceOf({ index: 0, slot: 'sink', id: PID(9), qty: 1, option: '' }, PARTS, FACTORY).unit_price, null);
});

test('철물 차례 — 재고 → 카탈로그 「견적에 사용」 → 생산 설정, 값 없는 카탈로그 상품은 건너뛴다', () => {
  const ctx = { stock: new Map(), quote: Q, catalog: CATALOG };
  assert.deepEqual(resolveHardwarePrice(ctx, { category: '경첩', item: '댐핑 경첩' }), { unit_price: 1300, unit: '개', source: 'catalog', part_id: PID(1), part_name: '문주 댐핑 경첩 110도' });
  assert.equal(resolveHardwarePrice(ctx, { category: '손잡이', item: '스마트바' }).unit_price, 4500);
  assert.deepEqual(resolveHardwarePrice(ctx, { category: '걸레받이카바', item: '카바' }), { unit_price: null, unit: null, source: null });
  assert.equal(resolveHardwarePrice(ctx, { category: '다리발', item: '조절 다리발' }).source, 'settings');
  const stocked = { ...ctx, stock: new Map([['H|경첩|댐핑 경첩', { unit_price: 900, unit: '개' }]]) };
  assert.deepEqual(resolveHardwarePrice(stocked, { category: '경첩', item: '댐핑 경첩' }), { unit_price: 900, unit: '개', source: 'stock' });
  // 카탈로그를 안 읽은 자리(0091 전)는 예전 차례 그대로
  assert.equal(resolveHardwarePrice({ stock: new Map(), quote: Q }, { category: '경첩', item: '댐핑 경첩' }).source, 'settings');
});

test('① 일자 2400 + 카탈로그 — 경첩 · 손잡이 = 카탈로그, 싱크볼 · 수전 = 고른 상품 값, 쿡탑 = 단가 없음 (전 1,489,400 → 후 1,578,280)', () => {
  const fx = withPicks(SINK_I, [
    { slot: 'sink', id: PID(4), qty: 1, name: '사각볼 850' }, { slot: 'faucet', id: PID(5), qty: 1, name: '거위목 수전', option: '건메탈' },
    { slot: 'cooktop', id: PID(6), qty: 1, name: '하이브리드 쿡탑' },
  ]);
  const { prices, q } = catalogQuoteOf(fx, CTX_I);
  // 몸통 = 2단계 288,030 − 경첩 8 × 460 + 경첩 8 × 1,300 + 손잡이 3 × 4,500 = 288,030 + 6,720 + 13,500 = 308,250 → 308,250 × 1.2 ÷ 4 = 92,475 → 92,500
  // 싱크볼 85,000 × 1.2 = 102,000 · 수전 (공용 참고가 42,000 + 건메탈 5,000) × 1.2 = 56,400
  assert.deepEqual(lineOf(q), [
    ['몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)', '4장', 92500, 370000, 'price_list'],
    ['뒷판 (MDF 2.7T)', '2장', 21600, 43200, 'stock'],
    ['도어 (MDF 18T · 마감·달기 포함)', '2장', 74400, 148800, 'price_list'],
    ['서랍 박스', '2개', 50000, 100000, 'settings'],
    ['시공 (설치 길이 기준)', '4.8m', 48000, 230400, 'settings'],
    ['싱크대 상판 (인조대리석)', '2.4m', 160000, 384000, 'settings'],
    ['싱크대 싱크볼 · 백조 사각볼 850', '1개', 102000, 102000, 'catalog'],
    ['싱크대 수전 · 대림 거위목 수전 (건메탈)', '1개', 56400, 56400, 'catalog'],
  ]);
  assert.deepEqual([q.subtotal, q.vat, q.total], [1434800, 143480, 1578280]);
  assert.deepEqual(q.missing_prices, [
    { kind: 'edge', name: '엣지 1T', qty: 4, unit: 'm' },
    { kind: 'fixture', name: '싱크대 쿡탑 · 하이브리드 쿡탑', qty: 1, unit: '개' },
  ]);
  // 동결본에 박힌다 — 상품 id · 이름 · 값 (카탈로그 값을 고쳐도 다시 계산은 같은 금액)
  assert.equal(prices.v, 3);
  assert.deepEqual(prices.hardware.map((h) => [h.category, h.source, h.part_id || null]), [['경첩', 'catalog', PID(1)], ['레일', 'settings', null], ['다리발', 'settings', null], ['손잡이', 'catalog', PID(2)]]);
  assert.deepEqual(q.cost.hardware_lines.find((h) => h.category === '손잡이'), { category: '손잡이', item: '스마트바', qty: 3, unit_price: 4500, price_source: 'catalog', part_id: PID(2), part_name: '스마트바 손잡이' });
  const again = calculateSheetQuote({ design: fx.design, bom: fx.bom, cutPlan: fx.cutPlan, settings: SETTINGS, demolition: NO_DEMOLITION, prices: JSON.parse(JSON.stringify(prices)) });
  assert.equal(again.total, q.total);
});

test('② ㄱ자 · ③ 냉장고장 + 카탈로그 경첩 — 전 1,552,430 → 후 1,563,430 · 전 978,340 → 후 991,540, 단가 없음 0', () => {
  // ② 몸통 337,090 + 경첩 10 × 840 = 345,490 → × 1.2 ÷ 5 = 82,917.6 → 82,900
  const L = catalogQuoteOf(SINK_L, CTX_L).q;
  assert.equal(L.items[0].unit_price, 82900);
  assert.deepEqual([L.subtotal, L.total, L.missing_prices.length], [1421300, 1563430, 0]);
  // ③ 몸통 326,472.5 + 경첩 12 × 840 = 336,552.5 → × 1.2 ÷ 5 = 80,772.6 → 80,800
  const F = catalogQuoteOf(FRIDGE, CTX_F).q;
  assert.equal(F.items[0].unit_price, 80800);
  assert.deepEqual([F.subtotal, F.total, F.missing_prices.length], [901400, 991540, 0]);
});

test('설비 — 상품 id 없이 고른 것(옛 설계 · 상판 발주 모델)은 정액 flat, 쿡탑은 정액이 없어 단가 없음 · 2단계 동결본(fixtures 없음)은 예전 셈', () => {
  const fx = { ...SINK_I, design: { items: [{ ...SINK_I.design.items[0], specs: { sinkModelId: 'S1', cooktopModelId: 'C1', fixtureParts: [{ slot: 'hood', name: '이름만 후드' }] } }] } };
  const { prices, q } = catalogQuoteOf(fx, CTX_I);
  assert.deepEqual(q.items.slice(-2).map((i) => [i.name, i.total, i.price_source]), [['싱크대 싱크볼', 66000, 'flat'], ['싱크대 후드', 70800, 'flat']]);
  assert.ok(q.missing_prices.some((m) => m.kind === 'fixture' && m.name === '싱크대 쿡탑'));
  // 2단계 동결본 — prices 에 fixtures 칸이 없다 → 쿡탑 줄 없이 예전 그대로
  const v1 = { ...prices, v: 1 };
  delete v1.fixtures;
  const old = calculateSheetQuote({ design: fx.design, bom: fx.bom, cutPlan: fx.cutPlan, settings: SETTINGS, demolition: NO_DEMOLITION, prices: v1 });
  assert.ok(!old.missing_prices.some((m) => m.kind === 'fixture'));
  assert.deepEqual(old.items.slice(-2).map((i) => [i.name, i.price_source]), [['싱크대 싱크볼', 'flat'], ['싱크대 후드', 'flat']]);
});

test('플래너 BOM 요약도 카탈로그 철물 — 같은 철물 줄을 POST /planner/prices 로 물은 값 = 견적이 박은 값', () => {
  const prices = quotePricesOf({ ...CTX_I, catalog: CATALOG }, { bom: SINK_I.bom, cutPlan: SINK_I.cutPlan, vendorCodeOf });
  const planner = priceLines({ hardware: SINK_I.bom.hardware.map((h) => ({ category: h.category, item: h.item })) }, CTX_I.stock, CTX_I.quote, CTX_I.listItems, null, CATALOG);
  assert.deepEqual(prices.hardware.map((b) => [b.unit_price, b.source, b.part_id || null]), planner.hardware.map((b) => [b.unit_price, b.source, b.part_id || null]));
});

// ── 생산 설정 철물 기본 단가 12 분류 (2026-12-03 대표님 「견적에 쓸 철물은 모두 쓸거고, 생산 설정에 기본값 입력 할 수 있게 해주면 됨」) ──
import { hardwarePriceKeyOf, ZERO_IS_EMPTY_HW_KEYS } from '../src/quote-sheet.js';
import { mergeSettings, sanitizeSettings } from '../src/production/service.js';

test('생산 설정 철물 — 엔진 철물 분류 모두 칸이 있다 · 새 일곱은 기본 0 = 단가 없음 · 슬라이딩은 레일(조) · 부속(EA) 두 칸', () => {
  const ENGINE_KINDS = ['경첩', '레일', '다리발', '브라켓', '옷봉', '손잡이', '양념망', '리프트업', '가스쇼바', '걸레받이카바', '슬라이딩', '벤치 받침'];
  for (const k of ENGINE_KINDS) assert.ok(hardwarePriceKeyOf(k, 'x') in DEFAULT_QUOTE, k);
  assert.equal(hardwarePriceKeyOf('슬라이딩', 'SDR-2 상·하레일'), 'slidingRail');
  assert.equal(hardwarePriceKeyOf('슬라이딩', 'SDR-2 상부속'), 'slidingFitting');
  assert.equal(hardwarePriceKeyOf('슬라이딩', 'SDR-2 하부속'), 'slidingFitting');
  assert.equal(hardwarePriceKeyOf('전기', '콘센트'), null);
  for (const k of ZERO_IS_EMPTY_HW_KEYS) assert.equal(DEFAULT_QUOTE[k], 0, k);
  const ctx = { stock: new Map(), quote: Q };
  assert.deepEqual(resolveHardwarePrice(ctx, { category: '손잡이', item: '스마트바' }), { unit_price: null, unit: null, source: null });
  // 옛 설정(새 칸 없음)도 읽힌다 — 기본 0
  assert.equal(mergeSettings({ quote: { hinge: 500 } }).quote.handle, 0);
  // 저장 검증 — 새 칸을 받는다
  assert.deepEqual(sanitizeSettings({ quote: { handle: 3500, slidingRail: 42000 } }).quote, { handle: 3500, slidingRail: 42000 });
});

test('① 일자 2400 + 생산 설정 손잡이 3,500 — 손잡이 줄이 settings 로 셈해지고 단가 없음에서 빠진다', () => {
  const quote = { ...Q, handle: 3500 };
  const { prices, q } = quoteOf(SINK_I, { ...CTX_I, quote });
  assert.deepEqual(prices.hardware.find((h) => h.category === '손잡이'), { category: '손잡이', item: '스마트바', unit_price: 3500, unit: '개', source: 'settings' });
  assert.deepEqual(q.missing_prices, [{ kind: 'edge', name: '엣지 1T', qty: 4, unit: 'm' }]);
  // 몸통 원가 288,030 + 손잡이 3 × 3,500 = 298,530 → 298,530 × 1.2 ÷ 4 = 89,559 → 89,600
  assert.deepEqual(lineOf(q)[0], ['몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)', '4장', 89600, 358400, 'price_list']);
  // 0 을 적으면(= 안 적음) 예전처럼 단가 없음
  const zero = quoteOf(SINK_I, { ...CTX_I, quote: { ...Q, handle: 0 } }).q;
  assert.equal(zero.missing_prices[0].name, '손잡이 스마트바');
});

test('① 일자 2400 + 생산 설정 1T 엣지 1롤 30,000 — 엣지 1T 줄이 셈해지고 단가 없음에서 빠진다 (2026-12-07 대표님 「1T 단가 칸 생산설정에 만들어」)', () => {
  // 기본값 — 1T 1롤 0 = 아직 안 적음, 길이 100m · 저장 검증이 새 칸을 받는다
  assert.deepEqual([DEFAULT_QUOTE.edgeRoll1T, DEFAULT_QUOTE.edgeRoll1TMeters], [0, 100]);
  assert.deepEqual([mergeSettings({ quote: { hinge: 500 } }).quote.edgeRoll1T, mergeSettings(null).quote.edgeRoll1TMeters], [0, 100]);
  assert.deepEqual(sanitizeSettings({ quote: { edgeRoll1T: 30000, edgeRoll1TMeters: 200 } }).quote, { edgeRoll1T: 30000, edgeRoll1TMeters: 200 });
  const quote = { ...Q, edgeRoll1T: 30000 };
  const { prices, q } = quoteOf(SINK_I, { ...CTX_I, quote });
  assert.deepEqual(prices.edge, [
    { t: 1, unit_price: 300, unit: 'm', source: 'settings' }, // 30,000 ÷ 100m
    { t: 0.6, unit_price: 165, unit: 'm', source: 'settings' },
  ]);
  assert.deepEqual(q.missing_prices, [{ kind: 'hardware', name: '손잡이 스마트바', qty: 3, unit: '개' }]);
  // 몸통 원가 288,030 + 엣지 1T 4m × 300 = 289,230 → 289,230 × 1.2 ÷ 4 = 86,769 → 86,800
  assert.deepEqual(lineOf(q)[0], ['몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)', '4장', 86800, 347200, 'price_list']);
  assert.equal(q.cost.quantities.edgeMeters, 34, '값을 셈한 엣지 길이 — 0.6T 30m + 1T 4m');
  // 1롤 길이는 0.6T 와 따로 — 1T 200m 롤이면 m당 150, 0.6T 는 그대로
  const long = quotePricesOf({ ...CTX_I, quote: { ...quote, edgeRoll1TMeters: 200 } }, { bom: SINK_I.bom, cutPlan: SINK_I.cutPlan, vendorCodeOf });
  assert.deepEqual(long.edge.map((e) => [e.t, e.unit_price]), [[1, 150], [0.6, 165]]);
  // 0 (= 안 적음) · 길이 0 이면 예전처럼 단가 없음 — 0.6T 는 1T 칸을 따라가지 않는다
  for (const off of [{ edgeRoll1T: 0 }, { edgeRoll1T: 30000, edgeRoll1TMeters: 0 }]) {
    const z = quoteOf(SINK_I, { ...CTX_I, quote: { ...Q, ...off } });
    assert.deepEqual(z.prices.edge[0], { t: 1, unit_price: null, unit: null, source: null });
    assert.deepEqual(z.q.missing_prices[1], { kind: 'edge', name: '엣지 1T', qty: 4, unit: 'm' });
    assert.deepEqual(lineOf(z.q)[0], ['몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)', '4장', 86400, 345600, 'price_list']);
  }
});

test('슬라이딩 — 상·하레일 1조 · 부속 개수마다 다른 칸', () => {
  const ctx = { stock: new Map(), quote: { ...Q, slidingRail: 42000, slidingFitting: 1500 } };
  assert.equal(resolveHardwarePrice(ctx, { category: '슬라이딩', item: 'SDR-2 상·하레일' }).unit_price, 42000);
  assert.equal(resolveHardwarePrice(ctx, { category: '슬라이딩', item: 'SDR-2 상부속' }).unit_price, 1500);
  assert.equal(resolveHardwarePrice(ctx, { category: '슬라이딩', item: 'SDR-2 하부속' }).source, 'settings');
});

test('손잡이 목찬넬 = 공장 자체 제작 — 값 0 · 단가 없음에 안 든다, 손잡이 카탈로그 상품 · 생산 설정 칸 · 재고 단가도 타지 않는다 (2026-12-08 대표님)', () => {
  const self = { unit_price: 0, unit: '개', source: 'self' };
  assert.deepEqual(resolveHardwarePrice({ stock: new Map(), quote: Q }, { category: '손잡이', item: '목찬넬' }), self);
  // 손잡이 분류에 「견적에 사용」 상품 4,500 · 생산 설정 손잡이 3,500 · 재고 단가가 있어도 목찬넬은 0
  const full = { stock: new Map([['H|손잡이|목찬넬', { unit_price: 900, unit: '개' }]]), quote: { ...Q, handle: 3500 }, catalog: CATALOG };
  assert.deepEqual(resolveHardwarePrice(full, { category: ' 손잡이 ', item: '목찬넬 ' }), self);
  assert.equal(resolveHardwarePrice(full, { category: '손잡이', item: '스마트바' }).unit_price, 4500, '다른 손잡이는 예전 차례 그대로');
  assert.equal(resolveHardwarePrice({ stock: new Map(), quote: Q }, { category: '손잡이', item: '찬넬' }).unit_price, null);
  // 견적 — 목찬넬 3개가 0원으로 들어가고 단가 없음은 엣지 1T 하나
  const fx = { ...SINK_I, bom: { ...SINK_I.bom, hardware: SINK_I.bom.hardware.map((h) => (h.category === '손잡이' ? { ...h, item: '목찬넬' } : h)) } };
  const { prices, q } = quoteOf(fx, { ...CTX_I, quote: { ...Q, handle: 3500 }, catalog: CATALOG });
  assert.deepEqual(prices.hardware.find((h) => h.category === '손잡이'), { category: '손잡이', item: '목찬넬', ...self });
  assert.deepEqual(q.cost.hardware_lines.find((h) => h.category === '손잡이'), { category: '손잡이', item: '목찬넬', qty: 3, unit_price: 0, price_source: 'self' });
  assert.deepEqual(q.missing_prices, [{ kind: 'edge', name: '엣지 1T', qty: 4, unit: 'm' }]);
  // 몸통 = 288,030 + 경첩 8 × (1,300 − 460) + 목찬넬 3 × 0 = 294,750 → × 1.2 ÷ 4 = 88,425 → 88,400 (손잡이 4,500 · 3,500 이 안 붙는다)
  assert.deepEqual(lineOf(q)[0].slice(0, 4), ['몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)', '4장', 88400, 353600]);
});

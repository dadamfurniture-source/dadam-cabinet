/**
 * C찬넬 막대 단가 (2026-12-08 대표님 「막대 1개 단가 칸을 생산 설정에 만들어 붙임」).
 *
 *   엔진 (PR #1996) 이 품목 손잡이가 C찬넬일 때 내는 철물 줄:
 *     조각  { category 'C찬넬', item 'C찬넬' | 'C찬넬(중간)', spec '<길이>mm', qty, unit 'EA', cChannel { len, kind } }   (extractors.js extractCChannelPieces)
 *     막대  { category 'C찬넬', item 'C찬넬 막대' | 'C찬넬(중간) 막대', spec '2420mm', qty, unit 'EA', siteBar { kind 'c-channel' } }   (bom-site-bar-rules.js cChannelBarsOf)
 *   값 = 막대 줄 수량 × 생산 설정 quote.cChannelBar. 조각 줄은 값을 매기지 않는다 (막대로 한 번만 센다).
 *   cChannelBar 0 = 아직 안 적음 → 막대 줄이 「단가 없음」 (이웃 칸 손잡이 1개와 같은 동작).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateSheetQuote, hardwarePriceKeyOf, isCChannelBar, isCChannelPiece, pricedHardwareLinesOf, ZERO_IS_EMPTY_HW_KEYS } from '../src/quote-sheet.js';
import { quotePricesOf, resolveHardwarePrice } from '../src/price-resolve.js';
import { priceLines } from '../src/planner-prices.js';
import { DEFAULT_QUOTE } from '../src/production/standards.js';
import { mergeSettings, sanitizeSettings } from '../src/production/service.js';

/** 인건비 · 간접비 0 — 몸통 줄 원가 = 자재 + 엣지 + 철물 + 고정비 회수 (quote-bom-prices.test.js 와 같은 골든) */
const SETTINGS = { quote: { cutterMonthly: 0, overheadPerHour: 0 }, costs: { assemblerDay: 0, partTimeHourly: 0 } };
const Q = { ...DEFAULT_QUOTE, ...SETTINGS.quote };
const LIST = [
  { kind: 'body', color_name: '화이트', code: 'PB', thickness: 15, unit_price: 30000 },
  { kind: 'door', color_name: '매트 화이트', code: 'SM-01', thickness: 18, unit_price: 62000 },
];
const vendorCodeOf = (c) => (c === 'YR-SM-01' ? 'SM-01' : '');
const sheetsOf = (spec) => {
  const out = [];
  for (const [material, thickness, partClass, color, n] of spec) {
    for (let i = 0; i < n; i++) out.push({ no: out.length + 1, material, thickness, partClass, color, size: { w: 1220, h: 2440 }, parts: [] });
  }
  return { version: 1, sheets: out };
};
const sides = (n) => Array.from({ length: n }, (_, i) => ({ partId: `m${i}-body:side-1`, part: '옆판', material: 'PB', thickness: 15, w: 550, h: 700, qty: 2 }));
const edgeRow = (t, mm) => ({ partId: `e${t}`, part: '선반', material: 'PB', thickness: 15, w: 500, h: 300, qty: 1, edgeT: t, edgeLen: mm });

/** 엔진 줄 모양 (PR #1996 시험 sink15 C찬넬 — 줄 조각 1800 · 1700 + 서랍장 중간 800 → 막대 2420 에 C찬넬 2 · C찬넬(중간) 1) */
const piece = (item, len, qty, moduleKey) => ({ category: 'C찬넬', item, manufacturer: '-', spec: `${len}mm`, qty, unit: 'EA', note: '', cChannel: { len, kind: item === 'C찬넬' ? 'top' : 'mid' }, moduleKey });
const bar = (item, qty) => ({ category: 'C찬넬', item, manufacturer: '-', spec: '2420mm', qty, unit: 'EA', note: '', siteBar: { kind: 'c-channel', barLen: 2420, kerf: 4 } });
const PIECES = [piece('C찬넬(중간)', 800, 1, '0-l2'), piece('C찬넬', 1800, 1, '0-ep'), piece('C찬넬', 1700, 1, '0-ep')];
const BARS = [bar('C찬넬(중간) 막대', 1), bar('C찬넬 막대', 2)];

/** 일자 싱크대 2400 (quote-bom-prices.test.js ① 과 같은 판 · 철물) + C찬넬 줄 */
const sink = (cRows) => ({
  design: { items: [{ categoryId: 'sink', labelName: '싱크대', w: 2400, specs: { sinkModelId: 'S1', faucetModelId: 'F1', handle: 'C찬넬' }, modules: [
    { pos: 'lower', type: 'sink', w: 1000, h: 870 }, { pos: 'lower', type: 'storage', w: 800, h: 870, isDrawer: true }, { pos: 'lower', type: 'cook', w: 600, h: 870 },
    { pos: 'upper', type: 'storage', w: 1200, h: 720 }, { pos: 'upper', type: 'hood', w: 600, h: 720 }, { pos: 'upper', type: 'storage', w: 600, h: 720 },
  ] }] },
  bom: {
    materials: [...sides(5), edgeRow(0.6, 30000), edgeRow(1, 4000),
      { partId: 'line|0-top', part: '상판', slot: 'top', material: '인조대리석', thickness: 12, w: 2400, h: 600, qty: 1 }],
    hardware: [{ category: '경첩', item: '댐핑 경첩', qty: 8 }, { category: '레일', item: '언더레일', qty: 2 }, { category: '다리발', item: '조절 다리발', qty: 12 }, ...cRows],
  },
  cutPlan: sheetsOf([['PB', 15, '본체', '화이트 PB', 4], ['MDF', 2.7, '뒷판', '화이트', 2], ['MDF', 18, '도어', 'YR-SM-01', 2]]),
});
const CTX = { stock: new Map([['B|MDF|2.7', { unit_price: 18000, unit: '장' }]]), quote: Q, listItems: LIST };
function quoteOf(fx, ctx) {
  const prices = quotePricesOf(ctx, { bom: fx.bom, cutPlan: fx.cutPlan, vendorCodeOf });
  return { prices, q: calculateSheetQuote({ design: fx.design, bom: fx.bom, cutPlan: fx.cutPlan, settings: SETTINGS, demolition: { state: 'none' }, prices }) };
}
const EDGE_1T_MISSING = { kind: 'edge', name: '엣지 1T', qty: 4, unit: 'm' };

test('생산 설정 칸 — cChannelBar 기본 0 (= 아직 안 적음) · 옛 설정도 읽힘 · 저장 검증이 받는다', () => {
  assert.equal(DEFAULT_QUOTE.cChannelBar, 0);
  assert.ok(ZERO_IS_EMPTY_HW_KEYS.includes('cChannelBar'));
  assert.equal(mergeSettings({ quote: { hinge: 500 } }).quote.cChannelBar, 0);
  assert.deepEqual(sanitizeSettings({ quote: { cChannelBar: 12000 } }).quote, { cChannelBar: 12000 });
});

test('C찬넬 줄 가르기 — 막대 줄만 cChannelBar, 조각 줄은 키 없음', () => {
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬 막대'), 'cChannelBar');
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬(중간) 막대'), 'cChannelBar');
  assert.equal(hardwarePriceKeyOf(' C찬넬 ', ' C찬넬 막대 '), 'cChannelBar');
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬'), null);
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬(중간)'), null);
  // 손잡이 수 줄 「손잡이 | C찬넬」 은 C찬넬 분류가 아니다 — 예전처럼 손잡이 칸
  assert.equal(hardwarePriceKeyOf('손잡이', 'C찬넬'), 'handle');
  assert.deepEqual([isCChannelBar('C찬넬', 'C찬넬 막대'), isCChannelPiece('C찬넬', 'C찬넬 막대')], [true, false]);
  assert.deepEqual([isCChannelBar('C찬넬', 'C찬넬(중간)'), isCChannelPiece('C찬넬', 'C찬넬(중간)')], [false, true]);
  assert.deepEqual([isCChannelBar('손잡이', 'C찬넬'), isCChannelPiece('손잡이', 'C찬넬')], [false, false]);
});

test('막대 한 줄 단가 — 재고 → 생산 설정 cChannelBar, 0 이면 단가 없음', () => {
  const none = { unit_price: null, unit: null, source: null };
  assert.deepEqual(resolveHardwarePrice({ stock: new Map(), quote: Q }, { category: 'C찬넬', item: 'C찬넬 막대' }), none);
  assert.deepEqual(resolveHardwarePrice({ stock: new Map(), quote: { ...Q, cChannelBar: 12000 } }, { category: 'C찬넬', item: 'C찬넬(중간) 막대' }),
    { unit_price: 12000, unit: '개', source: 'settings' });
  // 자재 잇기로 이은 재고 단가가 먼저 (이웃 철물과 같은 차례)
  const stock = new Map([['H|C찬넬|C찬넬 막대', { unit_price: 11000, unit: '개' }]]);
  assert.equal(resolveHardwarePrice({ stock, quote: { ...Q, cChannelBar: 12000 } }, { category: 'C찬넬', item: 'C찬넬 막대' }).source, 'stock');
  // 조각 줄은 칸 값이 있어도 값이 붙지 않는다
  assert.deepEqual(resolveHardwarePrice({ stock: new Map(), quote: { ...Q, cChannelBar: 12000 } }, { category: 'C찬넬', item: 'C찬넬' }), none);
});

test('값 매기는 철물 줄 — 막대가 있으면 조각 줄을 뺀다, 조각만 있으면 그대로', () => {
  const names = (bom) => pricedHardwareLinesOf(bom).filter((h) => h.category === 'C찬넬').map((h) => [h.item, h.qty]);
  assert.deepEqual(names({ hardware: [...PIECES, ...BARS] }), [['C찬넬(중간) 막대', 1], ['C찬넬 막대', 2]]);
  assert.deepEqual(names({ hardware: BARS }), [['C찬넬(중간) 막대', 1], ['C찬넬 막대', 2]]);
  assert.deepEqual(names({ hardware: PIECES }), [['C찬넬(중간)', 1], ['C찬넬', 2]]);
});

test('고객 견적 — 막대 3개 × 12,000 이 몸통 철물에 든다, 조각 줄은 값 · 단가 없음 어디에도 없다', () => {
  for (const rows of [BARS, [...PIECES, ...BARS]]) {
    const { prices, q } = quoteOf(sink(rows), { ...CTX, quote: { ...Q, cChannelBar: 12000 } });
    assert.deepEqual(prices.hardware.filter((h) => h.category === 'C찬넬'), [
      { category: 'C찬넬', item: 'C찬넬(중간) 막대', unit_price: 12000, unit: '개', source: 'settings' },
      { category: 'C찬넬', item: 'C찬넬 막대', unit_price: 12000, unit: '개', source: 'settings' },
    ]);
    assert.deepEqual(q.cost.hardware_lines.filter((h) => h.category === 'C찬넬'), [
      { category: 'C찬넬', item: 'C찬넬(중간) 막대', qty: 1, unit_price: 12000, price_source: 'settings' },
      { category: 'C찬넬', item: 'C찬넬 막대', qty: 2, unit_price: 12000, price_source: 'settings' },
    ]);
    assert.deepEqual(q.missing_prices, [EDGE_1T_MISSING]);
    // 몸통 원가 288,030 (quote-bom-prices ①) + 막대 3 × 12,000 = 324,030 → × 1.2 ÷ 4 = 97,209 → 97,200
    assert.deepEqual(q.items[0].name, '몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)');
    assert.deepEqual([q.items[0].quantity, q.items[0].unit_price, q.items[0].total], ['4장', 97200, 388800]);
  }
});

test('고객 견적 — C찬넬 막대 1개 칸이 0 이면 막대 줄이 「단가 없음」 (손잡이 1개 칸이 비었을 때와 같다), 조각 줄은 안 뜬다', () => {
  const { q } = quoteOf(sink([...PIECES, ...BARS]), CTX);
  assert.deepEqual(q.missing_prices, [
    { kind: 'hardware', name: 'C찬넬 C찬넬(중간) 막대', qty: 1, unit: '개' },
    { kind: 'hardware', name: 'C찬넬 C찬넬 막대', qty: 2, unit: '개' },
    EDGE_1T_MISSING,
  ]);
  // 몸통 원가는 C찬넬 없이 288,030 → 86,400
  assert.deepEqual([q.items[0].unit_price, q.items[0].total], [86400, 345600]);
});

test('고객 견적 — 조각만 실린 BOM (막대로 바꾸기 전) 은 예전처럼 조각 줄이 「단가 없음」 — 칸 값을 조각에 붙이지 않는다', () => {
  const { q } = quoteOf(sink(PIECES), { ...CTX, quote: { ...Q, cChannelBar: 12000 } });
  assert.deepEqual(q.missing_prices, [
    { kind: 'hardware', name: 'C찬넬 C찬넬(중간)', qty: 1, unit: '개' },
    { kind: 'hardware', name: 'C찬넬 C찬넬', qty: 2, unit: '개' },
    EDGE_1T_MISSING,
  ]);
  assert.deepEqual([q.items[0].unit_price, q.items[0].total], [86400, 345600]);
});

test('플래너 BOM 요약 (POST /planner/prices) — 막대 줄은 칸 값, 조각 줄은 단가 없음 · 견적이 박은 값과 같다', () => {
  const quote = { ...Q, cChannelBar: 12000 };
  const r = priceLines({ hardware: [{ category: 'C찬넬', item: 'C찬넬 막대' }, { category: 'C찬넬', item: 'C찬넬(중간) 막대' }, { category: 'C찬넬', item: 'C찬넬' }] }, new Map(), quote);
  assert.deepEqual(r.hardware.map((h) => [h.item, h.unit_price, h.source]), [['C찬넬 막대', 12000, 'settings'], ['C찬넬(중간) 막대', 12000, 'settings'], ['C찬넬', null, null]]);
  const { prices } = quoteOf(sink(BARS), { ...CTX, quote });
  const fromQuote = prices.hardware.find((h) => h.item === 'C찬넬 막대');
  assert.equal(fromQuote.unit_price, r.hardware[0].unit_price);
});

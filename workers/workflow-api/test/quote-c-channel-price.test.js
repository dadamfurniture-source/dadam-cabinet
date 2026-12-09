/**
 * C찬넬 단가 (2026-12-08 대표님 「막대 1개 단가 칸을 생산 설정에 만들어 붙임」 ·
 *   2026-12-09 대표님 「3000mm 당 실버색상 29000원, 흑니켈, 골드, 화이트 33000원, 꺽쇠 1개 200원, 마감캡 2개 500원」).
 *
 *   엔진 행 계약 (agent/bom-c-channel-notch — 손으로 만든 행):
 *     조각   { category 'C찬넬', item 'C찬넬' | 'C찬넬(중간)', spec '<길이>mm · <색>', qty, unit 'EA' }
 *     막대   { category 'C찬넬', item 'C찬넬 막대' | 'C찬넬(중간) 막대', spec '3000mm · <색>', qty, unit 'EA' }   (옛 행 spec '2420mm' — 색 없음)
 *     꺽쇠   { category 'C찬넬', item 'C찬넬 꺽쇠', spec '<색>', qty: 조각 × 2 } · 마감캡 { category 'C찬넬', item 'C찬넬 마감캡', spec '<색>', qty: 조각 × 2 }
 *     색 = 실버 | 흑니켈 | 골드 | 화이트 (엔진 기본 실버)
 *   값 = 막대 수량 × 그 색 칸 (모르는 색 · 색 없음 = 실버 칸) + 꺽쇠 수량 × cChannelBracket + 마감캡 수량 × cChannelCap.
 *   조각 줄은 값 없음 (막대로 한 번만). 「손잡이 | C찬넬」 줄은 0원 · 단가 없음에서도 뺀다 (source 'included').
 *   칸 0 = 아직 안 적음 → 그 줄이 「단가 없음」.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSheetQuote, cChannelColorOf, hardwarePriceKeyOf, isCChannelBar, isCChannelPart, isCChannelPiece, pricedHardwareLinesOf, ZERO_IS_EMPTY_HW_KEYS,
} from '../src/quote-sheet.js';
import { quotePricesOf, resolveHardwarePrice } from '../src/price-resolve.js';
import { priceLines } from '../src/planner-prices.js';
import { DEFAULT_QUOTE } from '../src/production/standards.js';
import { mergeSettings, sanitizeSettings } from '../src/production/service.js';

const C_KEYS = ['cChannelBar', 'cChannelBarBlackNickel', 'cChannelBarGold', 'cChannelBarWhite', 'cChannelBracket', 'cChannelCap'];
/** 대표님 말씀 값 (다담 공장 — 시험에서만. 기본값은 모두 0) */
const PRICED = { cChannelBar: 29000, cChannelBarBlackNickel: 33000, cChannelBarGold: 33000, cChannelBarWhite: 33000, cChannelBracket: 200, cChannelCap: 250 };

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

// 엔진 행 계약대로 — 품목 둘: 실버(조각 3 — 1800 · 1700 · 중간 800) · 흑니켈(조각 1 — 1500)
const piece = (item, len, qty, color) => ({ category: 'C찬넬', item, manufacturer: '-', spec: `${len}mm · ${color}`, qty, unit: 'EA', note: '' });
const bar = (item, qty, color) => ({ category: 'C찬넬', item, manufacturer: '-', spec: `3000mm · ${color}`, qty, unit: 'EA', note: '' });
const part = (item, qty, color) => ({ category: 'C찬넬', item, manufacturer: '-', spec: color, qty, unit: 'EA', note: '' });
const PIECES = [piece('C찬넬(중간)', 800, 1, '실버'), piece('C찬넬', 1800, 1, '실버'), piece('C찬넬', 1700, 1, '실버'), piece('C찬넬', 1500, 1, '흑니켈')];
const BARS = [bar('C찬넬(중간) 막대', 1, '실버'), bar('C찬넬 막대', 2, '실버'), bar('C찬넬 막대', 1, '흑니켈')];
const PARTS = [part('C찬넬 꺽쇠', 6, '실버'), part('C찬넬 마감캡', 6, '실버'), part('C찬넬 꺽쇠', 2, '흑니켈'), part('C찬넬 마감캡', 2, '흑니켈')];
const HANDLE = { category: '손잡이', item: 'C찬넬', manufacturer: '-', spec: '', qty: 3, unit: 'EA' };

/** 일자 싱크대 2400 (quote-bom-prices.test.js ① 과 같은 판 · 철물, 손잡이 줄만 C찬넬) + C찬넬 줄 */
const sink = (cRows) => ({
  design: { items: [{ categoryId: 'sink', labelName: '싱크대', w: 2400, specs: { sinkModelId: 'S1', faucetModelId: 'F1', handle: 'C찬넬' }, modules: [
    { pos: 'lower', type: 'sink', w: 1000, h: 870 }, { pos: 'lower', type: 'storage', w: 800, h: 870, isDrawer: true }, { pos: 'lower', type: 'cook', w: 600, h: 870 },
    { pos: 'upper', type: 'storage', w: 1200, h: 720 }, { pos: 'upper', type: 'hood', w: 600, h: 720 }, { pos: 'upper', type: 'storage', w: 600, h: 720 },
  ] }] },
  bom: {
    materials: [...sides(5), edgeRow(0.6, 30000), edgeRow(1, 4000),
      { partId: 'line|0-top', part: '상판', slot: 'top', material: '인조대리석', thickness: 12, w: 2400, h: 600, qty: 1 }],
    hardware: [{ category: '경첩', item: '댐핑 경첩', qty: 8 }, { category: '레일', item: '언더레일', qty: 2 }, { category: '다리발', item: '조절 다리발', qty: 12 }, HANDLE, ...cRows],
  },
  cutPlan: sheetsOf([['PB', 15, '본체', '화이트 PB', 4], ['MDF', 2.7, '뒷판', '화이트', 2], ['MDF', 18, '도어', 'YR-SM-01', 2]]),
});
const CTX = { stock: new Map([['B|MDF|2.7', { unit_price: 18000, unit: '장' }]]), quote: Q, listItems: LIST };
function quoteOf(fx, ctx) {
  const prices = quotePricesOf(ctx, { bom: fx.bom, cutPlan: fx.cutPlan, vendorCodeOf });
  return { prices, q: calculateSheetQuote({ design: fx.design, bom: fx.bom, cutPlan: fx.cutPlan, settings: SETTINGS, demolition: { state: 'none' }, prices }) };
}
const EDGE_1T_MISSING = { kind: 'edge', name: '엣지 1T', qty: 4, unit: 'm' };
const NONE = { unit_price: null, unit: null, source: null };
const cLines = (q) => q.cost.hardware_lines.filter((h) => h.category === 'C찬넬' || h.item === 'C찬넬');

test('생산 설정 칸 — 막대 색 넷 · 꺽쇠 · 마감캡, 기본 0 (= 아직 안 적음) · 옛 설정도 읽힘 · 저장 검증이 받는다', () => {
  for (const k of C_KEYS) {
    assert.equal(DEFAULT_QUOTE[k], 0, k);
    assert.ok(ZERO_IS_EMPTY_HW_KEYS.includes(k), k);
    assert.equal(mergeSettings({ quote: { cChannelBar: 29000 } }).quote[k], k === 'cChannelBar' ? 29000 : 0, k);
  }
  assert.deepEqual(sanitizeSettings({ quote: PRICED }).quote, PRICED);
});

test('C찬넬 줄 가르기 — 막대는 색마다 칸, 꺽쇠 · 마감캡은 한 칸, 조각은 키 없음', () => {
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬 막대', '3000mm · 실버'), 'cChannelBar');
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬(중간) 막대', '3000mm · 흑니켈'), 'cChannelBarBlackNickel');
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬 막대', '3000mm · 골드'), 'cChannelBarGold');
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬 막대', '3000mm · 화이트'), 'cChannelBarWhite');
  // 옛 행 (색 없음) · 모르는 색 · 규격 없음 = 실버 칸
  for (const spec of ['2420mm', '3000mm · 로즈골드', '', undefined]) assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬 막대', spec), 'cChannelBar', String(spec));
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬 꺽쇠', '흑니켈'), 'cChannelBracket');
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬 마감캡', '골드'), 'cChannelCap');
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬', '1800mm · 실버'), null);
  assert.equal(hardwarePriceKeyOf('C찬넬', 'C찬넬(중간)', '800mm · 실버'), null);
  assert.deepEqual(['C찬넬 막대', 'C찬넬 꺽쇠', 'C찬넬 마감캡', 'C찬넬', 'C찬넬(중간)'].map((i) => [isCChannelBar('C찬넬', i), isCChannelPart('C찬넬', i), isCChannelPiece('C찬넬', i)]),
    [[true, false, false], [false, true, false], [false, true, false], [false, false, true], [false, false, true]]);
  assert.deepEqual(['3000mm · 흑니켈', '흑니켈', '2420mm', '3000mm · 은색'].map(cChannelColorOf), ['흑니켈', '흑니켈', '실버', '실버']);
});

test('한 줄 단가 — 막대 색 칸 · 꺽쇠 · 마감캡 칸 · 손잡이 C찬넬 0원 (included), 칸 0 이면 단가 없음', () => {
  const ctx = { stock: new Map(), quote: { ...Q, ...PRICED } };
  const at = (category, item, color) => resolveHardwarePrice(ctx, { category, item, color });
  assert.deepEqual(at('C찬넬', 'C찬넬 막대', '실버'), { unit_price: 29000, unit: '개', source: 'settings' });
  assert.equal(at('C찬넬', 'C찬넬 막대', '흑니켈').unit_price, 33000);
  assert.equal(at('C찬넬', 'C찬넬(중간) 막대', '화이트').unit_price, 33000);
  assert.equal(at('C찬넬', 'C찬넬 막대').unit_price, 29000, '색 없음 = 실버');
  assert.equal(at('C찬넬', 'C찬넬 꺽쇠').unit_price, 200);
  assert.equal(at('C찬넬', 'C찬넬 마감캡').unit_price, 250);
  assert.deepEqual(at('C찬넬', 'C찬넬'), NONE, '조각 줄은 칸 값이 있어도 값 없음');
  // 손잡이 C찬넬 — 손잡이 칸 3,500 · 재고 단가가 있어도 0원
  const full = { stock: new Map([['H|손잡이|C찬넬', { unit_price: 900, unit: '개' }]]), quote: { ...Q, handle: 3500 } };
  assert.deepEqual(resolveHardwarePrice(full, { category: ' 손잡이 ', item: 'C찬넬 ' }), { unit_price: 0, unit: '개', source: 'included' });
  assert.equal(resolveHardwarePrice(full, { category: '손잡이', item: '스마트바' }).unit_price, 3500, '다른 손잡이는 예전 그대로');
  // 칸 0 (기본) = 단가 없음
  const empty = { stock: new Map(), quote: Q };
  for (const [item, color] of [['C찬넬 막대', '흑니켈'], ['C찬넬 꺽쇠'], ['C찬넬 마감캡']]) assert.deepEqual(resolveHardwarePrice(empty, { category: 'C찬넬', item, color }), NONE, item);
});

test('값 매기는 철물 줄 — 막대는 색마다 줄, 막대가 있으면 조각 줄을 뺀다, 조각만 있으면 그대로', () => {
  const names = (rows) => pricedHardwareLinesOf({ hardware: rows }).map((h) => [h.item, h.color || null, h.qty]);
  assert.deepEqual(names([...PIECES, ...BARS, ...PARTS]), [
    ['C찬넬(중간) 막대', '실버', 1], ['C찬넬 막대', '실버', 2], ['C찬넬 막대', '흑니켈', 1], ['C찬넬 꺽쇠', null, 8], ['C찬넬 마감캡', null, 8],
  ]);
  assert.deepEqual(names(PIECES), [['C찬넬(중간)', null, 1], ['C찬넬', null, 3]]);
  assert.deepEqual(names([{ category: 'C찬넬', item: 'C찬넬 막대', spec: '2420mm', qty: 2 }]), [['C찬넬 막대', '실버', 2]], '옛 행은 실버');
});

test('고객 견적 — 막대 색마다 · 꺽쇠 · 마감캡 값이 몸통 철물에 들고, 조각 · 손잡이 C찬넬은 값 0 · 단가 없음에 없다', () => {
  const { prices, q } = quoteOf(sink([...PIECES, ...BARS, ...PARTS]), { ...CTX, quote: { ...Q, ...PRICED, handle: 3500 } });
  assert.deepEqual(prices.hardware.filter((h) => h.category === 'C찬넬').map((h) => [h.item, h.color || null, h.unit_price]), [
    ['C찬넬(중간) 막대', '실버', 29000], ['C찬넬 막대', '실버', 29000], ['C찬넬 막대', '흑니켈', 33000], ['C찬넬 꺽쇠', null, 200], ['C찬넬 마감캡', null, 250],
  ]);
  assert.deepEqual(cLines(q), [
    { category: '손잡이', item: 'C찬넬', qty: 3, unit_price: 0, price_source: 'included' },
    { category: 'C찬넬', item: 'C찬넬(중간) 막대', color: '실버', qty: 1, unit_price: 29000, price_source: 'settings' },
    { category: 'C찬넬', item: 'C찬넬 막대', color: '실버', qty: 2, unit_price: 29000, price_source: 'settings' },
    { category: 'C찬넬', item: 'C찬넬 막대', color: '흑니켈', qty: 1, unit_price: 33000, price_source: 'settings' },
    { category: 'C찬넬', item: 'C찬넬 꺽쇠', qty: 8, unit_price: 200, price_source: 'settings' },
    { category: 'C찬넬', item: 'C찬넬 마감캡', qty: 8, unit_price: 250, price_source: 'settings' },
  ]);
  assert.deepEqual(q.missing_prices, [EDGE_1T_MISSING]);
  // 몸통 원가 288,030 + 실버 막대 3 × 29,000 + 흑니켈 막대 1 × 33,000 + 꺽쇠 8 × 200 + 마감캡 8 × 250 + 손잡이 C찬넬 3 × 0
  //   = 288,030 + 87,000 + 33,000 + 1,600 + 2,000 = 411,630 → × 1.2 ÷ 4 = 123,489 → 123,500
  assert.equal(q.items[0].name, '몸통 제작 (PB 15T · 재단·엣지·조립·철물 포함)');
  assert.deepEqual([q.items[0].quantity, q.items[0].unit_price, q.items[0].total], ['4장', 123500, 494000]);
});

test('고객 견적 — 칸이 0 이면 막대(색마다) · 꺽쇠 · 마감캡 줄이 「단가 없음」, 조각 · 손잡이 C찬넬은 안 뜬다', () => {
  const { q } = quoteOf(sink([...PIECES, ...BARS, ...PARTS]), CTX);
  assert.deepEqual(q.missing_prices, [
    { kind: 'hardware', name: 'C찬넬 C찬넬(중간) 막대 실버', qty: 1, unit: '개' },
    { kind: 'hardware', name: 'C찬넬 C찬넬 막대 실버', qty: 2, unit: '개' },
    { kind: 'hardware', name: 'C찬넬 C찬넬 막대 흑니켈', qty: 1, unit: '개' },
    { kind: 'hardware', name: 'C찬넬 C찬넬 꺽쇠', qty: 8, unit: '개' },
    { kind: 'hardware', name: 'C찬넬 C찬넬 마감캡', qty: 8, unit: '개' },
    EDGE_1T_MISSING,
  ]);
  assert.deepEqual([q.items[0].unit_price, q.items[0].total], [86400, 345600], '몸통 원가 288,030 그대로');
});

test('고객 견적 — 옛 행 (막대 2420mm · 색 없음) 은 실버 칸, 조각만 실린 BOM 은 조각이 「단가 없음」', () => {
  const old = [{ category: 'C찬넬', item: 'C찬넬 막대', manufacturer: '-', spec: '2420mm', qty: 2, unit: 'EA' }];
  const a = quoteOf(sink(old), { ...CTX, quote: { ...Q, ...PRICED } }).q;
  assert.deepEqual(cLines(a).filter((h) => h.category === 'C찬넬'), [{ category: 'C찬넬', item: 'C찬넬 막대', color: '실버', qty: 2, unit_price: 29000, price_source: 'settings' }]);
  // 288,030 + 58,000 = 346,030 → × 1.2 ÷ 4 = 103,809 → 103,800
  assert.deepEqual([a.items[0].unit_price, a.items[0].total], [103800, 415200]);
  const b = quoteOf(sink(PIECES), { ...CTX, quote: { ...Q, ...PRICED } }).q;
  assert.deepEqual(b.missing_prices.map((m) => m.name), ['C찬넬 C찬넬(중간)', 'C찬넬 C찬넬', '엣지 1T']);
});

test('색 없이 박힌 동결본 (12-09 전) — 다시 계산해도 C찬넬 막대 값을 찾는다', () => {
  const fx = sink([{ category: 'C찬넬', item: 'C찬넬 막대', manufacturer: '-', spec: '2420mm', qty: 2, unit: 'EA' }]);
  const prices = quotePricesOf({ ...CTX, quote: { ...Q, cChannelBar: 12000 } }, { bom: fx.bom, cutPlan: fx.cutPlan, vendorCodeOf });
  prices.hardware = prices.hardware.map(({ color, ...h }) => h);   // 예전 동결본 모양 (color 칸 없음)
  const q = calculateSheetQuote({ design: fx.design, bom: fx.bom, cutPlan: fx.cutPlan, settings: SETTINGS, demolition: { state: 'none' }, prices });
  assert.equal(cLines(q).find((h) => h.category === 'C찬넬').unit_price, 12000);
});

test('플래너 BOM 요약 (POST /planner/prices) — 보낸 spec 끝 색으로 막대 칸 · 꺽쇠 · 마감캡 · 손잡이 C찬넬 0원 · 조각 단가 없음, 견적과 같은 값', () => {
  const quote = { ...Q, ...PRICED };
  const r = priceLines({ hardware: [
    { category: 'C찬넬', item: 'C찬넬 막대', spec: '3000mm · 흑니켈' }, { category: 'C찬넬', item: 'C찬넬 막대' }, { category: 'C찬넬', item: 'C찬넬 꺽쇠', spec: '흑니켈' },
    { category: 'C찬넬', item: 'C찬넬 마감캡' }, { category: '손잡이', item: 'C찬넬' }, { category: 'C찬넬', item: 'C찬넬', spec: '1800mm · 실버' },
  ] }, new Map(), quote);
  assert.deepEqual(r.hardware.map((h) => [h.item, h.color || null, h.unit_price, h.source]), [
    ['C찬넬 막대', '흑니켈', 33000, 'settings'], ['C찬넬 막대', '실버', 29000, 'settings'], ['C찬넬 꺽쇠', null, 200, 'settings'],
    ['C찬넬 마감캡', null, 250, 'settings'], ['C찬넬', null, 0, 'included'], ['C찬넬', null, null, null],
  ]);
  const { prices } = quoteOf(sink(BARS), { ...CTX, quote });
  assert.equal(prices.hardware.find((h) => h.item === 'C찬넬 막대' && h.color === '흑니켈').unit_price, r.hardware[0].unit_price);
});

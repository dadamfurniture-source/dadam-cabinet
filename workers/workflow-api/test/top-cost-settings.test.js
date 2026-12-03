// 상판 재질마다 원가 (2026-12-03 대표님 「세라믹은 1장당 가격으로 책정하고 나머지 상판은 m당 책정」 ·
//   질문 창 「원장에 조각 배치」 · 원장 기본 3200 × 1600)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topSheetsOf } from '../src/top-sheets.js';
import { quotePricesOf, resolveTopPrice, topCatalogOf, TOP_SETTING_KEYS, QUOTE_PRICES_VERSION } from '../src/price-resolve.js';
import { bomTopPieces, extraCostLines } from '../src/quote-sheet.js';
import { priceLines } from '../src/planner-prices.js';
import { DEFAULT_QUOTE } from '../src/production/standards.js';
import { mergeSettings, sanitizeSettings, TOP_MATERIAL_NAMES } from '../src/production/service.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { FIXTURES, designOf } = require('../../../test-utils/bom-golden/fixtures.js');

const SLAB = { length: 3200, width: 1600 };
const CAT = topCatalogOf([
  { code: 'TOP-DK-ENTZO', top_material: '세라믹', ref_price_per_m: 300000 },
  { code: 'TOP-FM-00949', top_material: 'PT', ref_price_per_m: 150000 },
]);

test('세라믹 원장 장수 — 줄(띠)로 놓기 · 긴 조각은 원장 길이마다 끊기 · 셀 수 없으면 null', () => {
  // 질문 창 그림: 2400 × 600 · 1800 × 600 → 두 줄로 1장
  assert.equal(topSheetsOf([[2400, 600], [1800, 600]], SLAB), 1);
  // 한 줄에 둘 (1200 + 1800 ≤ 3200)
  assert.equal(topSheetsOf([[1200, 600], [1800, 600]], SLAB), 1);
  // 4000 = 3200 + 800 → 1장 (두 줄)
  assert.equal(topSheetsOf([[4000, 600]], SLAB), 1);
  // 3000 × 600 셋 — 원장 폭 1600 에 600 두 줄 → 2장
  assert.equal(topSheetsOf([[3000, 600], [3000, 600], [3000, 600]], SLAB), 2);
  // 깊이가 다르면 깊은 줄에 얕은 조각이 들어간다
  assert.equal(topSheetsOf([[2000, 650], [1000, 600], [3000, 600]], SLAB), 1);
  assert.equal(topSheetsOf([[1000, 1700]], SLAB), null);
  assert.equal(topSheetsOf([], SLAB), null);
  assert.equal(topSheetsOf([[1000, 600]], { length: 0, width: 1600 }), null);
  assert.equal(topSheetsOf([[1000, 600]], { length: 3200, width: 1440 }), 1);
});

test('생산 설정 — 재질마다 칸 (세라믹은 원장 1장 · 원장 기본 3200 × 1600), 0 = 안 적음', () => {
  assert.deepEqual(Object.keys(TOP_SETTING_KEYS), [...TOP_MATERIAL_NAMES]);
  for (const k of Object.values(TOP_SETTING_KEYS)) assert.ok(k in DEFAULT_QUOTE, k);
  assert.equal(DEFAULT_QUOTE.ceramicSlabLength, 3200);
  assert.equal(DEFAULT_QUOTE.ceramicSlabWidth, 1600);
  const m = mergeSettings({ quote: { ptTopPerMeter: 90000 } });
  assert.equal(m.quote.ptTopPerMeter, 90000);
  assert.equal(m.quote.ceramicSlab, 0);
  assert.deepEqual(sanitizeSettings({ quote: { ceramicSlab: 1200000, ceramicSlabLength: 3200, ceramicSlabWidth: 1440, mdfTopPerMeter: 50000 } }).quote,
    { ceramicSlab: 1200000, ceramicSlabLength: 3200, ceramicSlabWidth: 1440, mdfTopPerMeter: 50000 });
});

test('resolveTopPrice — 그 재질 생산 설정 칸이 먼저, 0 이면 조사 참고가 · 세라믹은 장수까지', () => {
  const quote = { ...DEFAULT_QUOTE, stoneTopPerMeter: 420000, ptTopPerMeter: 0, ceramicSlab: 1100000 };
  const ctx = { quote, topCatalog: CAT };
  assert.deepEqual(resolveTopPrice(ctx, { material: '엔지니어드 스톤' }), { unit_price: 420000, unit: 'm', source: 'settings' });
  assert.deepEqual(resolveTopPrice(ctx, { material: 'PT', color: 'TOP-FM-00949' }), { unit_price: 150000, unit: 'm', source: 'catalog' });
  assert.deepEqual(resolveTopPrice(ctx, { material: 'MDF' }), { unit_price: null, unit: null, source: null });
  assert.deepEqual(resolveTopPrice(ctx, { material: '세라믹', color: 'TOP-DK-ENTZO', pieces: [[2400, 600], [1800, 600], [3000, 600]] }),
    { unit_price: 1100000, unit: '장', qty: 2, slab: SLAB, source: 'settings' });
  // 조각이 없으면(셀 수 없으면) 원장 값을 쓰지 않고 조사 참고가(m당)로
  assert.deepEqual(resolveTopPrice(ctx, { material: '세라믹', color: 'TOP-DK-ENTZO' }), { unit_price: 300000, unit: 'm', source: 'catalog' });
  // 인조대리석은 예전 그대로
  assert.deepEqual(resolveTopPrice(ctx, { material: '인조대리석' }), { unit_price: DEFAULT_QUOTE.countertopPerMeter, unit: 'm', source: 'settings' });
});

const BOM = { materials: [
  { partId: 'line|0-ep-top-0', slot: 'top', part: '상판', material: '세라믹', thickness: 12, w: 2400, h: 600, qty: 1 },
  { partId: 'line|0-ep-top-1', slot: 'top', part: '상판', material: '세라믹', thickness: 12, w: 1800, h: 600, qty: 1 },
  { partId: '1-top', part: '상판', material: 'PT', thickness: 30, w: 1000, h: 600 },
] };

test('동결 단가 — 세라믹은 BOM 상판 조각으로 장수를 박는다 (판 3)', () => {
  assert.deepEqual([...bomTopPieces(BOM)], [[0, [[2400, 600], [1800, 600]]], [1, [[1000, 600]]]]);
  const design = { items: [{ category: 'sink', specs: { topColor: 'TOP-DK-ENTZO' } }, { category: 'sink', specs: {} }] };
  const prices = quotePricesOf({ stock: new Map(), quote: { ...DEFAULT_QUOTE, ceramicSlab: 1100000 }, topCatalog: null }, { bom: BOM, cutPlan: null, design });
  assert.equal(prices.v, QUOTE_PRICES_VERSION);
  assert.equal(QUOTE_PRICES_VERSION, 3);
  assert.deepEqual(prices.tops.map((t) => [t.index, t.material, t.unit_price, t.unit, t.qty || null]), [[0, '세라믹', 1100000, '장', 1], [1, 'PT', null, null, null]]);
});

test('견적 상판 줄 — 세라믹 장 · 단가 없는 재질은 「단가 없음」(판 3) · 예전 동결본은 예전 셈', () => {
  const d = designOf(FIXTURES.sink15);
  const Q = { countertopPerMeter: 200000, sinkBowl: 0, faucet: 0, hood: 0, demolitionPerMeter: 0 };
  const lines = (tops, strict) => extraCostLines(d, Q, null, { state: 'none' }, tops, undefined, strict).filter((x) => x.key === 'countertop');
  const old = lines(null, false)[0];
  const ceramic = lines([{ index: 0, material: '세라믹', unit_price: 1100000, unit: '장', qty: 2, source: 'settings' }], true)[0];
  assert.match(ceramic.name, /상판 \(세라믹\)$/);
  assert.deepEqual([ceramic.qty, ceramic.unit, ceramic.cost, ceramic.source], [2, '장', 2200000, 'settings']);
  const pt = lines([{ index: 0, material: 'PT', unit_price: null, unit: null, source: null }], true)[0];
  assert.match(pt.name, /상판 \(PT\)$/);
  assert.deepEqual([pt.missing, pt.missingKind, pt.qty, pt.unit, pt.cost], [true, 'top', old.qty, 'm', undefined]);
  // 판 2 까지 — 단가 없는 상판은 예전처럼 인조대리석 단가
  assert.deepEqual(lines([{ index: 0, material: 'PT', unit_price: null }], false), [old]);
});

test('BOM 요약 (POST /planner/prices) — 상판 조각을 받아 세라믹 장수, 모양이 틀린 조각은 버린다', () => {
  const quote = { ...DEFAULT_QUOTE, ceramicSlab: 1100000, mdfTopPerMeter: 50000 };
  const r = priceLines({ tops: [
    { material: '세라믹', thickness: 12, pieces: [[2400, 600], [1800, 600]] },
    { material: '세라믹', thickness: 12, pieces: [['2400', 600], [0, 600]] },
    { material: 'MDF', thickness: 18 },
  ] }, new Map(), quote, [], CAT);
  assert.deepEqual(r.tops.map((t) => [t.unit_price, t.unit, t.qty || null, t.source]), [[1100000, '장', 1, 'settings'], [300000, 'm', null, 'catalog'], [50000, 'm', null, 'settings']]);
});

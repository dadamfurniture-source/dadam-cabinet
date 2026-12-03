// 상판 조사 참고가 (2026-12-03 대표님 「각 색상정보 및 가격 서칭 조사해서 DB에 저장」 · 질문 창 「견적 산출 시 사용」)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quotePricesOf, resolveTopPrice, topCatalogOf } from '../src/price-resolve.js';
import { bomTopMaterials, extraCostLines } from '../src/quote-sheet.js';
import { priceLines } from '../src/planner-prices.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { FIXTURES, designOf } = require('../../../test-utils/bom-golden/fixtures.js');

const CAT = topCatalogOf([
  { code: 'TOP-HM-S028', top_material: '인조대리석', ref_price_per_m: 300000 },
  { code: 'TOP-VT-PU610', top_material: '엔지니어드 스톤', ref_price_per_m: 600000 },
  { code: 'TOP-VT-FL502', top_material: '엔지니어드 스톤', ref_price_per_m: 500000 },
  { code: 'TOP-PT-01', top_material: 'PT', ref_price_per_m: 150000 },
  { code: 'TOP-SNW', top_material: null, ref_price_per_m: null },   // 값이 없는 옛 줄 — 건너뛴다
  { code: 'TOP-BAD', top_material: '세라믹', ref_price_per_m: -5 },
]);

test('topCatalogOf — 값 있는 줄만, 재질마다 가운데 값', () => {
  assert.deepEqual([...CAT.byCode.keys()], ['TOP-HM-S028', 'TOP-VT-PU610', 'TOP-VT-FL502', 'TOP-PT-01']);
  assert.equal(CAT.byMaterial.get('엔지니어드 스톤'), 550000);
  assert.equal(CAT.byMaterial.get('세라믹'), undefined);
  assert.deepEqual(topCatalogOf(null), { byCode: new Map(), byMaterial: new Map() });
});

test('resolveTopPrice — 생산 설정(인조대리석) → 고른 색 → 재질 가운데 값 → 없음 · 표가 없으면 예전 그대로', () => {
  const ctx = { quote: { countertopPerMeter: 200000 }, topCatalog: CAT };
  // 인조대리석은 팩토리 값이 먼저 (조사 값은 시중 값)
  assert.deepEqual(resolveTopPrice(ctx, { material: '인조대리석', color: 'TOP-HM-S028' }), { unit_price: 200000, unit: 'm', source: 'settings' });
  assert.deepEqual(resolveTopPrice({ quote: {}, topCatalog: CAT }, { material: '인조대리석', color: 'TOP-HM-S028' }), { unit_price: 300000, unit: 'm', source: 'catalog' });
  assert.deepEqual(resolveTopPrice(ctx, { material: '인조대리석', color: null }), { unit_price: 200000, unit: 'm', source: 'settings' });
  assert.deepEqual(resolveTopPrice(ctx, { material: '엔지니어드 스톤', color: 'TOP-SNW' }), { unit_price: 550000, unit: 'm', source: 'catalog' });
  // 색의 재질이 설계 재질과 다르면 그 색 값은 쓰지 않는다
  assert.deepEqual(resolveTopPrice(ctx, { material: 'PT', color: 'TOP-HM-S028' }), { unit_price: 150000, unit: 'm', source: 'catalog' });
  assert.deepEqual(resolveTopPrice(ctx, { material: '세라믹', color: null }), { unit_price: null, unit: null, source: null });
  // 표가 없으면 (DB 0091 전) 예전 그대로
  assert.deepEqual(resolveTopPrice({ quote: { countertopPerMeter: 200000 } }, { material: '엔지니어드 스톤' }), { unit_price: null, unit: null, source: null });
  assert.deepEqual(resolveTopPrice({ quote: { countertopPerMeter: 200000 } }, { material: '인조대리석' }), { unit_price: 200000, unit: 'm', source: 'settings' });
});

test('BOM 요약 — 상판 줄의 색 코드로 고른다, 색 모양이 아니면 없는 것으로', () => {
  const r = priceLines({ tops: [{ material: '엔지니어드 스톤', thickness: 20, color: 'TOP-VT-PU610' }, { material: '엔지니어드 스톤', thickness: 20, color: 'x' }] }, new Map(), {}, [], CAT);
  assert.deepEqual(r.tops.map((t) => [t.color || null, t.unit_price, t.source]), [['TOP-VT-PU610', 600000, 'catalog'], [null, 550000, 'catalog']]);
});

const BOM = { materials: [
  { partId: 'line|0-top', slot: 'top', part: '상판', material: '엔지니어드 스톤', thickness: 20, w: 2398, h: 600 },
  { partId: '1-top', part: '상판', material: 'PT', thickness: 30, w: 1000, h: 600 },
  { partId: '1-side', part: '측판', material: 'PB', thickness: 15, w: 600, h: 720 },
] };

test('견적 — 동결 단가 tops 가 있으면 품목마다 그 재질 · 단가, 없으면 예전 셈', () => {
  assert.deepEqual([...bomTopMaterials(BOM)], [[0, '엔지니어드 스톤'], [1, 'PT']]);
  const design = { items: [{ category: 'sink', specs: { topColor: 'TOP-VT-PU610' } }, { category: 'sink', specs: {} }] };
  const prices = quotePricesOf({ stock: new Map(), quote: { countertopPerMeter: 200000 }, topCatalog: CAT }, { bom: BOM, cutPlan: null, design });
  assert.deepEqual(prices.tops.map((t) => [t.index, t.material, t.color, t.unit_price, t.source]),
    [[0, '엔지니어드 스톤', 'TOP-VT-PU610', 600000, 'catalog'], [1, 'PT', null, 150000, 'catalog']]);
  // 표가 없는 동결본 — 단가 없음
  const plain = quotePricesOf({ stock: new Map(), quote: {} }, { bom: BOM, cutPlan: null, design });
  assert.deepEqual(plain.tops.map((t) => t.unit_price), [null, null]);
});

test('견적 상판 줄 — 동결 단가 tops 가 있는 품목만 그 재질 · 단가, 단가가 없거나 tops 가 없으면 예전 셈 (생산 설정 인조대리석)', () => {
  const d = designOf(FIXTURES.sink15);
  const Q = { countertopPerMeter: 200000, sinkBowl: 0, faucet: 0, hood: 0, demolitionPerMeter: 0 };
  const priced = (tops) => extraCostLines(d, Q, null, { state: 'none' }, tops).filter((x) => x.key === 'countertop');
  const before = priced(null);
  assert.equal(before.length, 1);
  assert.match(before[0].name, /상판 \(인조대리석\)/);
  const after = priced([{ index: 0, material: '엔지니어드 스톤', color: 'TOP-VT-PU610', unit_price: 600000, unit: 'm', source: 'catalog' }]);
  assert.match(after[0].name, /상판 \(엔지니어드 스톤\)/);
  assert.equal(after[0].source, 'catalog');
  assert.equal(after[0].qty, before[0].qty);
  assert.equal(Math.round(after[0].cost), Math.round(before[0].cost * 3));
  assert.deepEqual(priced([{ index: 0, material: '세라믹', unit_price: null }]), before);
  assert.deepEqual(priced([]), before);
});

test('PT 상판 (2026-12-03 대표님 「PT 30T · 상판 업체 발주」) — 업체 발주 줄 · 길이 10 단위 올림 · 생산 설정 업체 칸', async () => {
  const { isOutsourcedTopRow } = await import('../src/work-order-data.js');
  const { topOrderLengthOf, TOP_VENDOR_KEY } = await import('../src/countertop.js');
  const { DEFAULT_VENDORS } = await import('../src/production/standards.js');
  assert.equal(isOutsourcedTopRow({ slot: 'top', part: '상판', material: 'PT', thickness: 30 }), true);
  assert.equal(isOutsourcedTopRow({ slot: 'top', part: '상판', material: 'MDF', thickness: 18 }), false);
  assert.equal(topOrderLengthOf(2398, 'PT'), 2400);
  assert.equal(TOP_VENDOR_KEY.PT, 'topPt');
  assert.equal(DEFAULT_VENDORS.topPt, '');
});

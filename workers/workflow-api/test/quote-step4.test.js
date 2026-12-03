// 견적 정확도 4단계 (2026-12-03 대표님 「견적 … 치수 · 자재 · 도면 정확도가 매우 불량」 계획) — 보내는 값 · 도면
//   ① 확인서 「도어 마감 · 색상」 — 간편 플래너가 보낸 하부 · 상부 이름 (다르면 둘 다)
//   ② 정면도 상부장 — 플래너가 보낸 밑 높이(baseY)가 있으면 그 자리 (천장 띄움 · 상몰딩), 없으면 예전처럼 천장에
//   ③ 확인서 외관 입체도가 빠진 품목 — 발행 답 drawing_missing (플래너 설계만, 막지 않는다)
//   설계는 합성.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderCustomerConfirmation } from '../src/templates/customer-confirmation.js';
import { elevationModel } from '../src/templates/elevation.js';
import { drawingMissingOf } from '../src/documents.js';

function confirmation(items) {
  const quote = { items: [{ name: '싱크대', quantity: '1,800mm', unit_price: 100000, total: 180000 }], subtotal: 180000, vat: 18000, total: 198000, skipped: [] };
  const snapshot = { rev: 1, item_count: items.length, design_payload: { items }, bom_payload: { materials: [], hardware: [] }, quote_payload: quote };
  const doc = { id: 'd1', doc_no: 'DD-T-CC-r1', doc_type: 'customer_confirmation', rev: 1, title: '합성', customer_name_masked: '가*나',
    created_at: '2026-12-03T01:00:00.000Z', expires_at: '2026-12-17T01:00:00.000Z', render_payload: { quote }, decision: null };
  return renderCustomerConfirmation(doc, snapshot);
}
const item = (specs) => ({ categoryId: 'sink', labelName: '공간 A', w: 1800, h: 2300, d: 600, specs, modules: [] });

test('확인서 도어 마감 · 색상 — 하부만 · 상부가 다르면 하부 / 상부 · 같으면 한 번 · 없으면 「-」', () => {
  const low = { doorFinishLower: '예림 Supreme PET Matt', doorColorLower: '매트 화이트 SM-01' };
  assert.ok(confirmation([item(low)]).includes('예림 Supreme PET Matt · 매트 화이트 SM-01'));
  const both = confirmation([item({ ...low, doorFinishUpper: '예림 Prime MFB', doorColorUpper: '윈체스터월넛 MFB-303' })]);
  assert.ok(both.includes('하부 예림 Supreme PET Matt · 매트 화이트 SM-01 / 상부 예림 Prime MFB · 윈체스터월넛 MFB-303'));
  const same = confirmation([item({ ...low, doorFinishUpper: low.doorFinishLower, doorColorUpper: low.doorColorLower })]);
  assert.ok(!same.includes('/ 상부') && same.includes('예림 Supreme PET Matt · 매트 화이트 SM-01'));
  assert.ok(/<td[^>]*>-<\/td>/.test(confirmation([item({})])), '이름이 없으면 예전처럼 -');
});

test('정면도 상부장 — baseY 가 있으면 그 자리 (천장 띄움 50 · 상몰딩 60), 없거나 천장 밖이면 천장에 붙인다', () => {
  const mods = (baseY) => [
    { pos: 'lower', type: 'door', w: 900, h: 708, d: 580, _x: 0, heightParts: { legH: 150, topT: 12 } },
    { pos: 'upper', type: 'door', w: 900, h: 720, d: 300, _x: 0, ...(baseY != null ? { baseY } : {}), heightParts: { moldingH: 60 } },
  ];
  const up = (m) => m.placed.find((e) => e.line === 'upper');
  // 천장 2300 · 띄움 50 → 몸통 밑 1470, 몸통 720 + 상몰딩 60 = 2250
  const placed = up(elevationModel({ w: 900, h: 2300, modules: mods(1470) }));
  assert.deepEqual([placed.y0, placed.y0 + placed.total], [1470, 2250]);
  assert.equal(up(elevationModel({ w: 900, h: 2300, modules: mods(null) })).y0, 2300 - 780, '예전 — 천장에 붙인다');
  assert.equal(up(elevationModel({ w: 900, h: 2300, modules: mods(1600) })).y0, 2300 - 780, '천장을 넘는 값은 믿지 않는다');
  const old = mods(null);
  old[1]._place = { z0: 1400 };
  assert.equal(up(elevationModel({ w: 900, h: 2300, modules: old })).y0, 2300 - 780, '상세설계 _place.z0 은 그대로 천장에');
});

test('확인서 외관 입체도 빠짐 — 플래너 설계만, 그림 없는 품목 · 다른 판 그림만 있는 품목', () => {
  const design = { source: 'planner-lite', items: [{ labelName: '공간 A' }, { labelName: '공간 B' }, { name: '공간 C' }] };
  const iso = [{ item_index: 0, path: 'r/a.svg' }, { item_index: 1, path: null, stale: true }];
  assert.deepEqual(drawingMissingOf(design, iso), [
    { item_index: 1, name: '공간 B', stale: true },
    { item_index: 2, name: '공간 C', stale: false },
  ]);
  assert.deepEqual(drawingMissingOf(design, [{ item_index: 0, path: 'a' }, { item_index: 1, path: 'b' }, { item_index: 2, path: 'c' }]), []);
  assert.equal(drawingMissingOf(design, undefined).length, 3, '고정한 그림이 없으면 모두');
  assert.equal(drawingMissingOf({ items: [{}] }, []), null, '상세설계 설계는 보지 않는다');
});

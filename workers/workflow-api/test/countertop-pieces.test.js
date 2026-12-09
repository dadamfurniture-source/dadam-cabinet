// 모듈마다 상판 (2026-12-09 대표님 「하부장의 경우 모든 하부장 모듈이 상판을 선택할 수 있도록」 → 그림 질문 「② 있음 · 없음 + 재질 · 두께도 모듈마다」)
//   간편 플래너가 BOM 상판 줄을 장마다 내고(엔진 bomTopPiecesOf), 품목 사양 topPieces 로 장 자리 · 재질 · 두께 · 윗면 높이를 보낸다.
//   앱: 상판 발주 요청서 = 재질 · 두께마다 한 장 · 견적 = 재질마다 한 줄 · 제작의뢰서 자재 = 재질마다 한 줄. 한 재질 설계는 예전 그대로.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countertopRequests, countertopQty, topPiecesOf } from '../src/countertop.js';
import { planSvg } from '../src/templates/countertop-order.js';
import { renderWorkOrder } from '../src/templates/work-order.js';
import { bomTopGroups, bomTopLengths, bomTopMaterials, extraCostLines } from '../src/quote-sheet.js';
import { quotePricesOf } from '../src/price-resolve.js';
import { materialRows } from '../src/templates/make-order.js';
import { DEFAULT_QUOTE } from '../src/production/standards.js';
import * as fx from './fixtures/work-order-v2.js';

const SINK_M = '66666666-6666-4666-8666-666666666666';
const MODELS = new Map([[SINK_M, { id: SINK_M, brand: '백조', model_name: 'SQ850', cutout_w_mm: 760, cutout_d_mm: 440, faucet_hole_mm: 35 }]]);
/** 꾸러미 top 인쇄 글 (플래너 탑뷰 그림 없이 — 앱 그림) */
const topHtml = (snap) => renderWorkOrder(fx.doc({ snapshot_id: 's1' }), snap, { toolbar: false, pack: 'top', top: { vendors: { topCeramic: '세라믹상사', topMarble: '한샘스톤' }, models: MODELS } });
const top = (k, material, thickness, w) => ({ partId: `line|0-상판-${k}`, module: '상판', part: '상판', material, thickness, w, h: 650, qty: 1 });

/** 간편 플래너 일자: [450 도어장 · 상판 없음][900 개수대 · 세라믹][900 도어장 · 인조대리석 · 30 높음][600 도어장 · 인조대리석 · 30 높음] */
function snapshot({ pieces, rows, specs = {} } = {}) {
  const base = fx.snapshot({ id: 's1' });
  return {
    ...base,
    design_payload: {
      source: 'planner-lite',
      items: [{
        name: '공간 A', categoryId: 'sink',
        specs: { topFinishLeftW: 0, topFinishRightW: 0, sinkModelId: SINK_M, ...(pieces ? { topPieces: pieces } : {}), ...specs },
        modules: [
          { id: 1, pos: 'lower', name: '#1 도어장', w: 450, _x: 0, heightParts: { legH: 150, topT: 12, topOff: true } },
          { id: 2, pos: 'lower', name: '#2 개수대', libId: 'LB-SINK-900', w: 900, _x: 450, heightParts: { legH: 150, topT: 12, topMaterial: '세라믹' } },
          { id: 3, pos: 'lower', name: '#3 도어장', w: 900, _x: 1350, heightParts: { legH: 150, topT: 12 } },
          { id: 4, pos: 'lower', name: '#4 도어장', w: 600, _x: 2250, heightParts: { legH: 150, topT: 12 } },
          { id: 5, pos: 'upper', name: '#5 상부장', w: 900, _x: 0 },
        ],
      }],
    },
    bom_payload: { ...base.bom_payload, materials: [...base.bom_payload.materials.filter((m) => m.part !== '상판' && m.slot !== 'top'), ...rows] },
  };
}
const PIECES = [
  { x: 450, w: 900, material: '세라믹', t: 12, y: 870 },
  { x: 1350, w: 1500, material: '인조대리석', t: 12, y: 900 },
];
const ROWS = [top(0, '세라믹', 12, 900), top(1, '인조대리석', 12, 1500)];

test('상판 발주 요청서 — 재질 · 두께가 다른 장은 따로 한 장 (칸 · 타공 · 길이도 그 장 것만)', () => {
  const reqs = countertopRequests(snapshot({ pieces: PIECES, rows: ROWS }), { models: MODELS });
  assert.equal(reqs.length, 2);
  const [cer, marble] = reqs;
  assert.deepEqual([cer.material, cer.thickness, cer.vendorKey, cer.length, cer.topLength, cer.bomGap], ['세라믹', 12, 'topCeramic', 900, 900, 0]);
  assert.deepEqual([marble.material, marble.vendorKey, marble.length, marble.topLength, marble.bomGap], ['인조대리석', 'topMarble', 1500, 1500, 0]);
  assert.deepEqual([cer.part, marble.part], [{ k: 0, n: 2 }, { k: 1, n: 2 }]);
  assert.deepEqual([cer.index, marble.index], [0, 0], '같은 품목 — 플래너 탑뷰는 같은 그림');
  // 칸 — 이 장 · 다른 상판 · 상판 없음
  assert.deepEqual(cer.modules.map((m) => m.kind), ['noTop', 'sink', 'other', 'other']);
  assert.deepEqual(marble.modules.map((m) => m.kind), ['noTop', 'other', 'plain', 'plain']);
  // 타공 — 개수대가 선 장에만
  assert.deepEqual(cer.cutouts.map((c) => c.kind), ['sink', 'faucet']);
  assert.deepEqual([cer.cutouts[0].center, cer.cutouts[0].from], [900, 450], '그림 자리는 줄 기준 · 중심 치수는 이 장 왼쪽 끝에서');
  assert.deepEqual(marble.cutouts, []);
  // 장 자리 · 발주 길이 · 줄 전체 (그림)
  assert.deepEqual(cer.pieces, [{ x: 450, w: 900, y: 870 }]);
  assert.deepEqual(marble.pieces, [{ x: 1350, w: 1500, y: 900 }]);
  assert.deepEqual([cer.pieceLengths, marble.pieceLengths], [[900], [1500]]);
  assert.deepEqual([cer.mixedY, cer.planLength, marble.planLength], [true, 2850, 2850]);
  // 그림 — 줄 전체는 「하부장 줄」, 이 장이 아닌 칸은 빗금
  const svg = planSvg(cer);
  for (const s of ['하부장 줄 2,850', '다른 상판', '상판 없음', '개수대', '중심 450 (이 장 왼쪽 끝에서)']) assert.ok(svg.includes(s), s);
  assert.ok(!svg.includes('전체 2,850'));
  // 발주 기록의 수량 한 줄 — 재질을 모두 적는다
  assert.deepEqual(countertopQty(reqs), { pieces: 2, material: '세라믹 12T · 인조대리석', thickness: 12, lengthMm: 2400, cutouts: 2 });
  const html = topHtml(snapshot({ pieces: PIECES, rows: ROWS }));
  for (const s of ['이 설계의 상판 2가지 가운데 1', '이 설계의 상판 2가지 가운데 2', '업체 세라믹상사', '업체 한샘스톤', '공간 A · 1/2', '공간 A · 2/2', '이 장 왼쪽 끝에서 중심 <b>450</b>']) assert.ok(html.includes(s), s);
});

test('상판 발주 요청서 — 한 재질인데 끊긴 설계(상판 없는 칸 · 높이가 다른 장)는 한 장에 장마다 길이', () => {
  const pieces = [{ x: 450, w: 900, material: '인조대리석', t: 12, y: 870 }, { x: 1350, w: 1500, material: '인조대리석', t: 12, y: 900 }];
  const reqs = countertopRequests(snapshot({ pieces, rows: [top(0, '인조대리석', 12, 900), top(1, '인조대리석', 12, 1500)] }), { models: MODELS });
  assert.equal(reqs.length, 1);
  const [r] = reqs;
  assert.equal('part' in r, false);
  assert.deepEqual([r.length, r.topLength, r.bomGap, r.pieceLengths, r.mixedY], [2400, 2400, 0, [900, 1500], true]);
  assert.deepEqual(r.modules.map((m) => m.kind), ['noTop', 'sink', 'plain', 'plain']);
  assert.deepEqual(r.pieces.map((p) => [p.x, p.w, p.y]), [[450, 900, 870], [1350, 1500, 900]]);
  assert.deepEqual(countertopQty(reqs), { pieces: 2, material: '인조대리석', thickness: 12, lengthMm: 2400, cutouts: 2 });
  const html = topHtml(snapshot({ pieces, rows: [top(0, '인조대리석', 12, 900), top(1, '인조대리석', 12, 1500)] }));
  assert.ok(html.includes('2장 <b>900 · 1,500</b> · 윗면 높이 870 · 900'), '장마다 길이 · 윗면');
  assert.ok(!html.includes('가지 가운데'));
});

test('한 장 설계는 예전 그대로 — 새 칸이 없다', () => {
  const [r] = countertopRequests(snapshot({ rows: [top(0, '인조대리석', 12, 2850)] }), { models: MODELS });
  for (const k of ['part', 'pieces', 'pieceLengths', 'mixedY', 'planLength']) assert.equal(k in r, false, k);
  assert.deepEqual([r.length, r.topLength, r.bomGap], [2850, 2850, 0]);
  assert.deepEqual(r.modules.map((m) => m.kind), ['plain', 'sink', 'plain', 'plain']);
  assert.ok(planSvg(r).includes('전체 2,850'));
  // 모양이 틀린 장은 버린다
  assert.equal(topPiecesOf({ specs: { topPieces: [{ x: 'a', w: 10, material: 'PB', t: 18 }, { x: 0, w: 0, material: 'PB', t: 18 }, null] } }), null);
  assert.equal(topPiecesOf({ specs: {} }), null);
});

test('견적 · 동결 단가 · 제작의뢰서 자재 — 재질마다 한 줄 (한 재질 품목은 예전과 같은 값)', () => {
  const bom = { materials: ROWS };
  assert.deepEqual([...bomTopGroups(bom)], [[0, [{ material: '세라믹', length: 900, pieces: [[900, 650]] }, { material: '인조대리석', length: 1500, pieces: [[1500, 650]] }]]]);
  // 한 재질 — 예전 셈과 같은 길이 · 재질
  const one = { materials: [top(0, '인조대리석', 12, 898), top(1, '인조대리석', 12, 1500)] };
  assert.deepEqual([...bomTopGroups(one)].map(([i, g]) => [i, g.map((x) => [x.material, x.length])]), [[0, [['인조대리석', 2400]]]]);
  assert.deepEqual([[...bomTopLengths(one)], [...bomTopMaterials(one)]], [[[0, 2400]], [[0, '인조대리석']]]);
  // 동결 단가 — 재질마다 한 칸
  const design = snapshot({ pieces: PIECES, rows: ROWS }).design_payload;
  const prices = quotePricesOf({ stock: new Map(), quote: { ...DEFAULT_QUOTE, countertopPerMeter: 200000, ceramicSlab: 1100000 }, topCatalog: null }, { bom, cutPlan: null, design });
  assert.deepEqual(prices.tops.map((t) => [t.index, t.material, t.unit_price, t.unit, t.qty || null]), [[0, '세라믹', 1100000, '장', 1], [0, '인조대리석', 200000, 'm', null]]);
  // 견적 줄 — 재질마다 그 길이 × 그 단가
  const Q = { countertopPerMeter: 200000, sinkBowl: 0, faucet: 0, hood: 0, demolitionPerMeter: 0 };
  const lines = (tops, strict) => extraCostLines(design, Q, bom, { state: 'none' }, tops, undefined, strict).filter((x) => x.key === 'countertop');
  assert.deepEqual(lines(prices.tops, true).map((l) => [l.name.replace(/^.* 상판 /, ''), l.qty, l.unit, l.cost]), [['(세라믹)', 1, '장', 1100000], ['(인조대리석)', 1.5, 'm', 300000]]);
  // 단가 칸이 없는 재질 — 「단가 없음」 줄 (판 3)
  const noCer = lines(prices.tops.filter((t) => t.material !== '세라믹'), true);
  assert.deepEqual(noCer.map((l) => [l.name.replace(/^.* 상판 /, ''), l.missing || false, l.cost]), [['(세라믹)', true, undefined], ['(인조대리석)', false, 300000]]);
  // 제작의뢰서 자재 요약
  const snap = { ...snapshot({ pieces: PIECES, rows: ROWS, specs: { topColor: '스노우' } }), cut_plan_payload: null };
  assert.deepEqual(materialRows(snap).parts.filter((p) => /^상판/.test(p.name)), [{ name: '상판 세라믹', qty: '900mm' }, { name: '상판 인조대리석', qty: '1,500mm' }]);
  const snapOne = { ...snapshot({ rows: [top(0, '인조대리석', 12, 2850)], specs: { topColor: '스노우' } }), cut_plan_payload: null };
  assert.deepEqual(materialRows(snapOne).parts.filter((p) => /^상판/.test(p.name)), [{ name: '상판 인조대리석 스노우', qty: '2,850mm' }]);
});

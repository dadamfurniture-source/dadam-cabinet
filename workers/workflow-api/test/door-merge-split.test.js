/**
 * 키큰장 단 「합친 도어」 · 붙박이장 「나눈 도어」 — 작업지시서 · 설치 지시서 · 확인 칸 (2026-12-07 대표님, 엔진 PR #1966).
 *   엔진 규칙: docs/design-rules/sink.md §5.1 「도어 합치기」 · wardrobe.md 「도어 나누기」 — BOM · 조립 명세 모양의 정본은 __tests__/bom-door-merge-split.test.js.
 *
 * 시험 자료는 **엔진을 직접 불러** 만든다 (hinge-module-key.test.js 와 같은 방식 — createRequire 로 js/detaildesign · test-utils 를 싣는다):
 *   플래너 묶음(modules · structures) → 브리지(ui-step1.js _convertPlannerModules) → MaterialExtractor · HardwareExtractor → 조립 명세(bom-assembly.js Asm.of)
 *   → 재단 배치(nesting-engine.js). 묶음 모양은 엔진 시험의 tallPayload · wardrobe 와 같다 (세 단 861 · 979 · 460, 통 900 × 2310 short2).
 *   손으로 적은 자재 행 · 명세는 없다 — 엔진이 바뀌면 이 시험도 새 값으로 돈다.
 *
 * 고정하는 것
 *   (가) 값이 없는 설계 — 도어 장수 · 경첩 ↔ 도어 잇기가 예전 그대로 (BOM 골든 픽스처 전부)
 *   (나) 나눈 도어 — 경첩 행의 doorSeq 로 제 도어 행에만 잇는다 (아래 도어에 위 도어 보링이 덮이지 않는다)
 *   (다) 합친 도어 — 합쳐져 도어가 없는 위 단에는 「도어 달기」 · 「경첩 자리」 칸 · 「도어 n」 글이 없다. 엔진이 안 합친 구간은 예전 그대로
 *   (라) 설치 지시서 — 챙길 것의 도어 장수 · 설치 모듈 명세
 *   (마) 제작도 · 조립 카드 · 도어재 발주 — 합친 도어 한 장 · 나눈 도어 두 장, 그림이 깨지지 않는다 (명세는 서버 검증을 통과한다)
 *   (바) 간편 플래너가 보낸 동결본 (설계 모듈에 doorMerge 가 없다) — 조립 카드의 「합친 도어 — 단 이음 자리 경첩 확인」 줄은 경첩 행 비고로 (2026-12-08)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { doorRowsForHinge } from '../src/work-order-data.js';
import { moduleDoorCount, isDoorRow, hasDoorOption, hasMergedDoorNote, DOOR_MERGE_CHECK } from '../src/module-doors.js';
import { boringRows, renderWorkOrder } from '../src/templates/work-order.js';
import { moduleInfoRows, doorOptionLines } from '../src/templates/assembly-layout2.js';
import { cadModelOf, moduleCadSvg } from '../src/templates/cad-views.js';
import { elevationSvg } from '../src/templates/elevation.js';
import { packRowsOf, moduleSheet, renderInstallationOrder } from '../src/templates/installation-order.js';
import { renderCustomerConfirmation } from '../src/templates/customer-confirmation.js';
import { CHECK_LISTS, frozenCheckList, itemsFor, itemApplies } from '../src/work/check-items.js';
import { cellsOf, roleChecks } from '../src/work/check-state.js';
import { validateAssembly } from '../src/snapshots.js';
import * as fx from './fixtures/work-order-v2.js';

const require = createRequire(import.meta.url);
if (typeof globalThis.dlog !== 'function') globalThis.dlog = () => {};
globalThis.DadamWardrobeRules = require('../../../js/detaildesign/bom-wardrobe-rules.js'); // 브리지는 규칙 파일을 전역으로 읽는다
const { loadConverter, LEDGER_SPECS } = require('../../../test-utils/bom-parts');
require('../../../js/detaildesign/bom-open-cabinet-rules.js');
require('../../../js/detaildesign/bom-rice-cabinet-rules.js');
require('../../../js/detaildesign/bom-homecafe-rules.js');
require('../../../js/detaildesign/bom-el-rules.js');
const { MaterialExtractor, HardwareExtractor, BOM_DOOR_MERGE_CHECK } = require('../../../js/detaildesign/extractors.js');
const Asm = require('../../../js/detaildesign/bom-assembly.js');
const NestingEngine = require('../../../js/detaildesign/nesting-engine.js');
const { FIXTURES, designOf } = require('../../../test-utils/bom-golden/fixtures.js');

// ── 엔진으로 만드는 시험 자료 ─────────────────────────────────────

/** 브리지 → 자재 · 철물 · 조립 명세 (엔진 시험 bomOf 와 같다) */
function bomOf(payload, specs, item) {
  const conv = loadConverter()._convertPlannerModules(payload, specs);
  const it = Object.assign({ specs, modules: conv.modules }, item);
  const mat = new MaterialExtractor().extract({ items: [it] });
  const hardware = new HardwareExtractor().extract({ items: [it] }).hardware;
  const spec = Asm.of({ items: [it] }, { materials: mat.materials, hardware });
  return { item: it, materials: mat.materials, notices: mat.notices, hardware, spec };
}

/** 세 단 — 하부 861(좌대 60) · 중간 979 · 상부 460(상몰딩 60). 몸통 = 801 · 979 · 400 */
const TIERS = [
  { H: 861, pedestalH: 60, moldingH: 0 },
  { H: 979, pedestalH: 0, moldingH: 0 },
  { H: 460, pedestalH: 0, moldingH: 60 },
];
const tierKey = (i) => `0-planner-tall-${i}-0`;
/**
 * 키큰장 세 단.
 * @param {[number, number]|null} merge 합치는 구간 [lo, hi] (없으면 값 없음)
 * @param {object} [o] W · doors · hinge · span(단마다 span 덮어쓰기 — 엔진이 안 합치는 경우를 만든다)
 */
function tall(merge, o) {
  const opt = Object.assign({ W: 600, doors: 1, hinge: 'left' }, o);
  const facts = TIERS.map((t, i) => Object.assign({ h: t.H - t.pedestalH - t.moldingH, pedestalH: t.pedestalH, kind: 'door', doors: opt.doors, hinge: opt.doors === 1 ? opt.hinge : null }, (opt.span || {})[i] || {}));
  const modules = [];
  const structures = {};
  TIERS.forEach((t, i) => {
    modules.push({ id: `tall-${i}`, section: 'tall', W: opt.W, H: t.H, D: 620, x: 0, y: 0, areaH: 2300 });
    const s = {
      moduleKind: 'normal', verticalCount: 1, horizontalLayout: 'doorOnly', areaTypes: ['door'], areaDirections: [opt.hinge],
      areaWidths: [opt.W], areaIs2D: [opt.doors === 2], legH: 0, pedestalH: t.pedestalH, moldingH: t.moldingH, shelves: [],
    };
    if (merge && i >= merge[0] && i <= merge[1]) s.doorMerge = { role: i === merge[0] ? 'door' : 'none', span: facts.slice(merge[0], merge[1] + 1) };
    structures[`tall-${i}`] = s;
  });
  return bomOf({ modules, structures, hasStructures: true }, Object.assign({}, LEDGER_SPECS), { categoryId: 'sink', labelName: '싱크대', w: opt.W, h: 2300, d: 650 });
}

const WARDROBE_KEY = '0-planner-wardrobe-0-0';
/** 붙박이장 통 하나 900 × 2310 — 양문 (preset short2 = 몸통 둘) */
function wardrobe(split, preset = 'short2') {
  const specs = { bodyThickness: 15, wardrobePedestal: 60, wardrobeMoldingH: 20, handleType: 'push' };
  const structure = { horizontalLayout: 'doorOnly', areaTypes: ['door'], areaWidths: [900], areaIs2D: [true], shelves: [], wardrobe: { preset }, ...(split ? { doorSplit: true } : {}) };
  return bomOf({ modules: [{ id: 'wardrobe-0', section: 'wardrobe', W: 900, H: 2310, D: 620, x: 0, y: 0 }], structures: { 'wardrobe-0': structure } },
    specs, { categoryId: 'wardrobe', labelName: '붙박이장', w: 900, h: 2310, d: 620 });
}

/** 동결본 — 플래너가 보낸 것과 같은 칸 (설계 · 자재 · 명세 · 철물 · 재단 배치) */
function snapshotOf(r) {
  const cutPlan = NestingEngine.plan(r.materials);
  return fx.snapshot({
    design_payload: { appVersion: 'x', source: 'planner-lite', items: [r.item] },
    bom_payload: { materials: r.materials, assembly: r.spec },
    hardware_payload: { hardware: r.hardware },
    cut_plan_payload: cutPlan,
  });
}
/** 문서 — layout2 = 새 틀 (지금 발행하는 판), 아니면 예전 틀 */
function docOf(snapshot, { layout2 = false, checkList = null } = {}) {
  const rp = { ...fx.doc().render_payload, cut_plan: snapshot.cut_plan_payload };
  delete rp.prev_rev;
  if (layout2) Object.assign(rp, { label_order: 'cut', drawing_version: 1, sheet_layout: 2 });
  if (checkList) rp.check_list = checkList;
  return fx.doc({ render_payload: rp });
}
const render = (r, pack, opts) => { const s = snapshotOf(r); return renderWorkOrder(docOf(s, opts), s, { toolbar: false, pack }); };
/** HTML 한 장의 글 — 표는 줄마다 「칸 | 칸」 */
const textOf = (html) => html.slice(Math.max(0, html.indexOf('<body'))).replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<\/(tr|div|h2|h3|p)>/g, '\n').replace(/<\/t[dh]>/g, ' | ').replace(/<[^>]+>/g, '').replace(/[ \t]+/g, ' ');
const linesWith = (html, word) => textOf(html).split('\n').map((s) => s.trim()).filter((s) => s.includes(word));
const assertDrawable = (html, tag) => {
  assert.doesNotMatch(html, /NaN|undefined|Infinity/, `${tag}: 못 읽은 값`);
  assert.doesNotMatch(html, /(width|height|r)="-[\d.]+"/, `${tag}: 음수 크기`);
};
const doorRowsOf = (r) => r.materials.filter(isDoorRow);
const hingeRowsOf = (r) => r.hardware.filter((h) => h.category === '경첩');
/** 예전 잇기 — 모듈 키가 같은 도어 행 전부 (doorSeq 를 보기 전의 doorRowsForHinge) */
const legacyDoors = (materials, h) => materials.map((row, index) => ({ row, index })).filter(({ row }) => isDoorRow(row) && row.moduleKey === h.moduleKey);

// ── (가) 값이 없는 설계 ───────────────────────────────────────────

test('(가) 값이 없는 설계 — 도어 장수는 doorCount 그대로, 경첩 ↔ 도어 잇기도 예전 그대로 (BOM 골든 픽스처 전부 + 값 없는 키큰장 · 붙박이장)', () => {
  let modules = 0;
  let hinges = 0;
  const designs = Object.keys(FIXTURES).map((name) => designOf(FIXTURES[name])).concat([{ items: [tall(null).item] }, { items: [wardrobe(false).item] }]);
  for (const design of designs) {
    const materials = new MaterialExtractor().extract(design).materials;
    const hardware = new HardwareExtractor().extract(design).hardware;
    design.items.forEach((item, i) => (item.modules || []).forEach((m) => {
      modules++;
      assert.equal(hasDoorOption(m), false);
      assert.equal(hasMergedDoorNote(hardware.filter((h) => h.moduleKey === `${i}-${m.id}`)), false);
      assert.ok(Object.is(moduleDoorCount(m, i, materials), m.doorCount), `${item.categoryId} ${m.id} — doorCount 그대로`);
    }));
    assert.equal(hasMergedDoorNote(hardware), false, '값이 없는 설계의 경첩 행에는 합친 도어 확인 글이 없다');
    for (const h of hardware.filter((x) => x.category === '경첩')) {
      hinges++;
      assert.equal('doorSeq' in h, false, '값이 없으면 엔진이 doorSeq 를 싣지 않는다');
      if (h.moduleKey) assert.deepEqual(doorRowsForHinge(materials, h), legacyDoors(materials, h));
    }
  }
  assert.ok(modules > 20 && hinges > 10, `모듈 ${modules} · 경첩 행 ${hinges}`);
});

test('(가) 값이 없는 모듈 — 자재 행이 무엇이든 doorCount 를 그대로 돌려준다 (숫자로 바꾸지도 않는다)', () => {
  const rows = [{ moduleKey: '0-a', part: '측판', qty: 2 }];
  for (const dc of [undefined, null, 0, 2, '2']) assert.ok(Object.is(moduleDoorCount({ id: 'a', doorCount: dc }, 0, rows), dc));
  assert.ok(Object.is(moduleDoorCount({ id: 'a', doorCount: 1, doorSplit: false }, 0, rows), 1), 'doorSplit false 는 값 없음');
  assert.ok(Object.is(moduleDoorCount({ id: 'a', doorCount: 1, doorMerge: null }, 0, rows), 1));
  assert.equal(moduleDoorCount(null, 0, rows), undefined);
  // 값은 있어도 판단할 수 없으면 그대로 — 모듈 id 없음 · 품목 차례 모름 · 자재 행에 그 모듈이 없음
  const none = { doorCount: 1, doorMerge: { role: 'none', span: [] } };
  assert.equal(moduleDoorCount({ ...none }, 0, rows), 1);
  assert.equal(moduleDoorCount({ ...none, id: 'a' }, undefined, rows), 1);
  assert.equal(moduleDoorCount({ ...none, id: 'zz' }, 0, rows), 1);
  assert.equal(moduleDoorCount({ ...none, id: 'a' }, 0, null), 1);
  assert.equal(moduleDoorCount({ ...none, id: 'a' }, 0, rows), 0, '자재 행은 있는데 도어 행이 없다 = 합쳐졌다');
});

test('(가) 값이 없는 설계의 지시서에는 「도어 · 경첩」 줄이 없다 — 조립 카드 줄 수 · 이름이 예전 그대로', () => {
  for (const r of [tall(null), wardrobe(false)]) {
    const html = render(r, 'assembly', { layout2: true });
    assert.doesNotMatch(html, /도어 · 경첩/);
    assert.doesNotMatch(html, /합친 도어|나눈 도어/);
    const rows = moduleInfoRows({ rows: r.materials, hardware: r.hardware, mod: null, colorName: (c) => c, designModule: r.item.modules[0] });
    assert.deepEqual(rows.map((x) => x[0]), ['색상', '부재', '목찬넬 따내기', '다리발 · 좌대', '철물', '전기 · 가전']);
    assert.equal(doorOptionLines({ rows: r.materials, hardware: r.hardware, designModule: r.item.modules[0] }), null);
  }
});

// ── (나) 나눈 도어 ───────────────────────────────────────────────

test('(나) 나눈 도어 — 엔진: 도어 행 둘(아래 → 위) · 경첩 행 둘(doorSeq 0 · 1), 모듈 키는 하나', () => {
  const r = wardrobe(true);
  assert.deepEqual(doorRowsOf(r).map((m) => [m.moduleKey, m.h, m.qty, m.note]), [[WARDROBE_KEY, 1153, 2, '나눈 도어 — 아래 도어'], [WARDROBE_KEY, 1113, 2, '나눈 도어 — 위 도어']]);
  assert.deepEqual(hingeRowsOf(r).map((h) => [h.moduleKey, h.doorSeq, h.boring.join(',')]), [[WARDROBE_KEY, 0, '110,577,1043'], [WARDROBE_KEY, 1, '110,557,1003']]);
});

test('(나) 나눈 도어 — 경첩 행은 doorSeq 번째 도어 행에만 잇는다. 보링 표는 도어마다 제 자리', () => {
  const r = wardrobe(true);
  const [lower, upper] = doorRowsOf(r);
  const [h0, h1] = hingeRowsOf(r);
  assert.deepEqual(doorRowsForHinge(r.materials, h0).map((d) => d.row), [lower]);
  assert.deepEqual(doorRowsForHinge(r.materials, h1).map((d) => d.row), [upper]);
  const rows = boringRows(r.materials, r.hardware);
  assert.deepEqual(rows.map((b) => [b.partId, b.doorH, b.positions.join(',')]), [
    [lower.partId, 1153, '110,577,1043'],
    [upper.partId, 1113, '110,557,1003'],
  ]);
  // 컵 끝 자리 = 그 도어 높이 − 110 (도어마다 맞는다)
  for (const b of rows) assert.equal(b.positions[b.positions.length - 1], b.doorH - 110);
});

test('(나) doorSeq 가 없는 행 · 범위를 벗어난 값은 예전 그대로 — 그 모듈의 도어 행 전부', () => {
  const r = wardrobe(true);
  const [h0] = hingeRowsOf(r);
  const all = legacyDoors(r.materials, h0);
  assert.equal(all.length, 2);
  for (const seq of [undefined, null, 2, -1, 0.5, '0']) {
    const row = { ...h0 };
    if (seq === undefined) delete row.doorSeq; else row.doorSeq = seq;
    assert.deepEqual(doorRowsForHinge(r.materials, row), all, `doorSeq ${String(seq)}`);
  }
});

test('(나) 나눈 도어 — 도어재 발주서 (예전 틀 · 새 틀): 아래 도어 · 위 도어 줄마다 제 컵 자리', () => {
  const r = wardrobe(true);
  const old = render(r, 'door');
  assert.deepEqual(linesWith(old, '446 × 1,153 × 18').map((s) => /3구 · ([\d, ]+)/.exec(s)[1].trim()), ['110, 577, 1043']);
  assert.deepEqual(linesWith(old, '446 × 1,113 × 18').map((s) => /3구 · ([\d, ]+)/.exec(s)[1].trim()), ['110, 557, 1003']);
  const v2 = render(r, 'door', { layout2: true });
  assertDrawable(v2, '도어재 발주서 새 틀');
  assert.equal(linesWith(v2, '446 × 1,153').length, 1);
  assert.equal(linesWith(v2, '446 × 1,113').length, 1);
});

test('(나) 나눈 도어 — 도어 장수는 도어 행 수량 합 (양문 통 = 4장). 엔진이 안 나눈 통(몸통 하나)은 doorCount 그대로', () => {
  const r = wardrobe(true);
  const m = r.item.modules[0];
  assert.deepEqual([m.doorSplit, m.doorCount], [true, 2]);
  assert.equal(moduleDoorCount(m, 0, r.materials), 4);
  // 몸통이 하나인 통 — 엔진이 나누지 않는다 (door-split-off). 값은 실려 있어도 도어 행은 하나
  const off = wardrobe(true, 'longDrawer');
  assert.equal(off.item.modules[0].doorSplit, true);
  assert.equal(doorRowsOf(off).length, 1);
  assert.ok(off.notices.some((n) => n.code === 'door-split-off'));
  assert.equal(moduleDoorCount(off.item.modules[0], 0, off.materials), off.item.modules[0].doorCount);
});

// ── (다) 합친 도어 ───────────────────────────────────────────────

test('(다) 합친 도어 — 엔진: 구간 맨 아래 단에 도어 한 행, 위 단은 도어 · 경첩 행이 없고 doorCount 는 그대로 1', () => {
  const r = tall([0, 1]);
  assert.deepEqual(r.item.modules.map((m) => [m.id, m.doorCount, m.doorMerge ? m.doorMerge.role : null]), [
    ['planner-tall-0-0', 1, 'door'], ['planner-tall-1-0', 1, 'none'], ['planner-tall-2-0', 1, null],
  ]);
  assert.deepEqual(doorRowsOf(r).map((m) => [m.moduleKey, m.h, m.qty]), [[tierKey(0), 1778, 1], [tierKey(2), 396, 1]]);
  assert.deepEqual(hingeRowsOf(r).map((h) => h.moduleKey), [tierKey(0), tierKey(2)]);
});

for (const [name, merge, counts] of [
  ['아래 + 가운데', [0, 1], [1, 0, 1]],
  ['가운데 + 위', [1, 2], [1, 1, 0]],
  ['셋 다', [0, 2], [1, 0, 0]],
]) {
  test(`(다) 합친 도어 (${name}) — 도어 장수 · 「도어 달기」 칸 · 「도어 n」 글은 합친 도어를 낸 단에만`, () => {
    const r = tall(merge);
    const snapshot = snapshotOf(r);
    assert.deepEqual(r.item.modules.map((m) => moduleDoorCount(m, 0, r.materials)), counts);

    // 확인 칸 — 도어 달기 · 경첩 자리 (v4 목록 · 예전 v0 목록 모두)
    for (const list of [frozenCheckList(), frozenCheckList('v0')]) {
      for (const it of itemsFor(list, 'assembly', 'module').filter((x) => x.when === 'door')) {
        assert.deepEqual(r.item.modules.map((m) => itemApplies(it, m, snapshot, null, 0)), counts.map((n) => n > 0), `${list.version} ${it.key}`);
        // 품목 차례 · 동결본 없이 부르면 예전 그대로 (doorCount)
        assert.deepEqual(r.item.modules.map((m) => itemApplies(it, m)), [true, true, true]);
      }
    }
    // 작업자 포털 칸 — 합쳐진 단에는 도어 항목이 없고, 다른 항목은 그대로
    const doc = docOf(snapshot, { checkList: frozenCheckList() });
    const role = roleChecks({ doc, snapshot, list: frozenCheckList() }, 'assembly', []);
    const doorKeys = CHECK_LISTS.v4.assembly.filter((x) => x.when === 'door').map((x) => x.key);
    assert.deepEqual(doorKeys, ['asm-module-hinge', 'asm-module-door']);
    counts.forEach((n, j) => {
      const cell = role.cells.find((c) => c.scope_key === `module:0:${j}`);
      assert.deepEqual(doorKeys.map((k) => cell.items.some((x) => x.key === k)), [n > 0, n > 0], `모듈 ${j + 1}`);
      assert.ok(cell.items.some((x) => x.key === 'asm-module-build'));
    });
    assert.deepEqual(cellsOf(doc, snapshot, 'module').map((c) => [c.scope_key, c.item_index]), [['module:0:0', 0], ['module:0:1', 0], ['module:0:2', 0]]);

    // 예전 틀 작업지시서 — 모듈 명세의 도어 칸 · ⑪ 모듈 치수도 글 · ⑥ 조립 순서 체크
    const html = render(r, 'all');
    assertDrawable(html, '작업지시서 예전 틀');
    const spec = linesWith(html, '| 하부 | 키큰장 |');
    assert.deepEqual(spec.map((s) => s.split('|')[5].trim()), counts.map(String));
    // ⑪ 모듈 치수도 글 (「· 15T」 가 붙은 줄은 조립 명세 제작도 제목이라 뺀다)
    assert.deepEqual(linesWith(html, '몸통 600 ×').filter((s) => !s.includes('15T')).map((s) =>/ · 도어 (\d+)/.test(s)), counts.map((n) => n > 0));
    const steps = linesWith(html, '하부 키큰장 600×');
    assert.equal(steps.length, 3);
    // 재단 · 엣지 · 조립 · 도어 달기 · 서랍 · 검수·포장
    assert.deepEqual(steps.map((s) => s.split('|')[5].trim()), counts.map((n) => (n > 0 ? '☐' : '—')));
    assert.deepEqual(steps.map((s) => s.split('|')[4].trim()), ['☐', '☐', '☐'], '조립 칸은 그대로');
    // 정면도 글 — 「도어 1」 은 도어가 있는 단에만
    const caps = (svg) => (svg.match(/>도어 1</g) || []).length;
    assert.equal(caps(elevationSvg(r.item, { doors: (m) => moduleDoorCount(m, 0, r.materials) })), counts.filter((n) => n > 0).length);
    assert.equal(caps(elevationSvg(r.item)), 3, '부르는 쪽이 세어 주지 않으면 예전 그대로');
  });
}

test('(다) 엔진이 안 합친 구간 (단끼리 도어 수가 다르다) — 단마다 제 도어가 있어 칸 · 장수가 예전 그대로', () => {
  const r = tall([0, 1], { span: { 1: { doors: 2, hinge: null } } });
  assert.ok(r.notices.some((n) => n.code === 'door-merge-off'));
  assert.equal(r.item.modules[1].doorMerge.role, 'none');
  assert.equal(doorRowsOf(r).length, 3);
  assert.deepEqual(r.item.modules.map((m) => moduleDoorCount(m, 0, r.materials)), [1, 1, 1]);
  const door = itemsFor(frozenCheckList(), 'assembly', 'module').find((x) => x.key === 'asm-module-door');
  assert.deepEqual(r.item.modules.map((m) => itemApplies(door, m, snapshotOf(r), null, 0)), [true, true, true]);
  const base = tall(null);
  const strip = (html) => html.replace(/[\s\S]*<body/, '');
  // 조립 꾸러미(예전 틀)는 값 없는 설계와 같다 — 모듈 명세 · 치수도 · 조립 순서 체크
  assert.equal(strip(render(r, 'assembly')), strip(render(base, 'assembly')));
});

// ── (라) 설치 지시서 ─────────────────────────────────────────────

test('(라) 설치 지시서 — 챙길 것의 도어 장수 · 설치 모듈 명세의 도어 칸', () => {
  const modsOf = (r) => packRowsOf(snapshotOf(r), null).groups.find(([name]) => name === '모듈')[1].map((x) => x.text);
  assert.deepEqual(modsOf(tall(null)), ['1 키큰장 · 2 키큰장 · 3 키큰장 (도어 3장)']);
  assert.deepEqual(modsOf(tall([0, 1])), ['1 키큰장 · 2 키큰장 · 3 키큰장 (도어 2장)']);
  assert.deepEqual(modsOf(tall([0, 2])), ['1 키큰장 · 2 키큰장 · 3 키큰장 (도어 1장)']);
  assert.deepEqual(modsOf(tall([0, 1], { W: 900, doors: 2 })), ['1 키큰장 · 2 키큰장 · 3 키큰장 (도어 4장)']);
  assert.deepEqual(modsOf(wardrobe(false)), ['1 1번 (도어 2장)']);
  assert.deepEqual(modsOf(wardrobe(true)), ['1 1번 (도어 4장)']);
  // 챙길 것의 도어 장수 = 자재 도어 행 수량 합
  for (const r of [tall([0, 1]), tall([1, 2]), tall([0, 2]), wardrobe(true)]) {
    const n = doorRowsOf(r).reduce((s, m) => s + m.qty, 0);
    assert.match(modsOf(r)[0], new RegExp(`\\(도어 ${n}장\\)$`));
  }
  const doorCol = (r) => linesWith(moduleSheet(snapshotOf(r)), '키큰장').map((s) => s.split('|')[5].trim());
  assert.deepEqual(doorCol(tall(null)), ['1', '1', '1']);
  assert.deepEqual(doorCol(tall([1, 2])), ['1', '1', '0']);
  for (const r of [tall([0, 2]), wardrobe(true)]) {
    const s = snapshotOf(r);
    const doc = { ...docOf(s, { layout2: true }), doc_type: 'installation_order' };
    assertDrawable(renderInstallationOrder(doc, s, { toolbar: false }), '설치 지시서');
    assertDrawable(renderCustomerConfirmation({ ...doc, doc_type: 'customer_confirmation' }, s, { toolbar: false, renderUrls: new Map() }), '고객 확인서');
  }
});

// ── (마) 제작도 · 조립 카드 · 명세 ────────────────────────────────

test('(마) 엔진 조립 명세는 서버 검증(validateAssembly)을 통과한다 — 합친 도어 한 장 · 나눈 도어 네 장', () => {
  for (const r of [tall(null), tall([0, 1]), tall([1, 2]), tall([0, 2]), tall([0, 1], { W: 900, doors: 2 }), wardrobe(false), wardrobe(true)]) {
    const ok = validateAssembly(r.spec, { materials: r.materials });
    assert.ok(ok.partCount > 0);
    assert.deepEqual(r.spec.unplaced.filter((u) => /도어/.test(String(u.part || ''))), []);
  }
});

test('(마) 제작도 (3면도 + 등각) — 합친 도어는 맨 아래 단 카드에 한 번, 몸통보다 긴 도어 높이가 그대로 치수로 나온다', () => {
  for (const [merge, carrier, H, cups] of [[[0, 1], 0, 1778, 4], [[1, 2], 1, 1375, 3], [[0, 2], 0, 2178, 4]]) {
    const r = tall(merge);
    const mods = r.spec.items[0].modules;
    mods.forEach((mod, i) => {
      const inSpan = i >= merge[0] && i <= merge[1];
      const model = cadModelOf(mod);
      const fronts = model.parts.filter((p) => p.front);
      const svg = moduleCadSvg(mod);
      assertDrawable(svg, `제작도 ${merge} 단 ${i}`);
      const size = /viewBox="([-\d. ]+)"/.exec(svg)[1].split(' ').map(Number);
      assert.ok(size.length === 4 && size.every(Number.isFinite) && size[2] > 0 && size[3] > 0, 'viewBox');
      if (inSpan && i !== carrier) {
        assert.deepEqual([fronts.length, model.hinges.length], [0, 0], '합쳐진 위 단 — 도어 · 경첩 없음');
        return;
      }
      assert.equal(fronts.length, 1);
      if (i !== carrier) return;
      const s = fronts[0].solids[0];
      assert.equal(s.max[1] - s.min[1], H, '합친 도어 높이');
      assert.ok(s.max[1] > mod.box.H, '몸통 위로 올라간다');
      assert.equal(model.hinges.length, cups);
      for (const h of model.hinges) assert.ok(h.at[1] > s.min[1] && h.at[1] < s.max[1], '경첩 컵은 도어 안');
      assert.ok(svg.includes(`>${H.toLocaleString('en-US')}<`), `도어 높이 ${H} 치수`);
    });
  }
});

test('(마) 제작도 — 나눈 도어는 두 장씩 (양문 4장), 컵은 제 도어 안 · 도어 높이 둘 다 치수로', () => {
  const r = wardrobe(true);
  const mod = r.spec.items[0].modules.find((m) => m.moduleKey === WARDROBE_KEY);
  const model = cadModelOf(mod);
  const fronts = model.parts.filter((p) => p.front).map((p) => p.solids[0]);
  assert.equal(fronts.length, 4);
  assert.deepEqual([...new Set(fronts.map((s) => s.max[1] - s.min[1]))].sort(), [1113, 1153]);
  assert.equal(model.hinges.length, 12);
  for (const h of model.hinges) assert.equal(fronts.filter((s) => h.at[1] > s.min[1] && h.at[1] < s.max[1] && h.at[0] >= s.min[0] && h.at[0] <= s.max[0]).length, 1, '컵마다 도어 한 장');
  const svg = moduleCadSvg(mod);
  assertDrawable(svg, '제작도 나눈 도어');
  assert.ok(svg.includes('>1,153<') && svg.includes('>1,113<'));
});

test('(마) 조립 지시서 새 틀 — 합친 · 나눈 도어 모듈 카드에 「도어 · 경첩」 줄 (엔진 비고 그대로), 합쳐진 단은 도어가 없다고 적는다', () => {
  const r = tall([0, 1]);
  const html = render(r, 'assembly', { layout2: true });
  assertDrawable(html, '조립 지시서 새 틀');
  const lines = linesWith(html, '도어 · 경첩 |');
  assert.equal(lines.length, 2, '구간의 두 단에만 — 구간 밖 단은 줄이 없다');
  assert.match(lines[0], /도어 596×1,778 × 1 — 합친 도어 \(2단\) · 푸쉬/);
  assert.match(lines[0], /경첩 4구 × 4 — 키큰장 \(보링: 110, 593, 1185, 1668\) · 합친 도어 — 단 이음 자리 경첩 확인/);
  assert.match(lines[1], /합친 도어 — 이 단에는 도어 · 경첩을 달지 않는다/);
  // 엔진이 경첩 행 비고에 적은 확인 글이 그대로 실린다
  assert.ok(hingeRowsOf(r)[0].note.endsWith('합친 도어 — 단 이음 자리 경첩 확인'));
  // 통 · 서랍 · 도어 머리 줄 — 도어 수는 자재 행에서 (2짝)
  assert.match(textOf(html), /3통 · 서랍 0 · 도어 2짝/);

  const w = render(wardrobe(true), 'assembly', { layout2: true });
  assertDrawable(w, '조립 지시서 새 틀 — 붙박이장');
  const [line] = linesWith(w, '도어 · 경첩 |');
  assert.match(line, /도어 446×1,153 × 2 — 나눈 도어 — 아래 도어/);
  assert.match(line, /도어 446×1,113 × 2 — 나눈 도어 — 위 도어/);
  assert.match(line, /경첩 3구 × 6 — 1번 \(보링: 110, 577, 1043\) · 나눈 도어 — 아래 도어/);
  assert.match(line, /경첩 3구 × 6 — 1번 \(보링: 110, 557, 1003\) · 나눈 도어 — 위 도어/);
});

test('(마) 꾸러미 전부 — 합친 · 나눈 도어 설계에서 어느 틀도 깨지지 않는다', () => {
  for (const r of [tall([0, 1]), tall([1, 2]), tall([0, 2]), tall([0, 1], { W: 900, doors: 2 }), wardrobe(true)]) {
    for (const pack of ['all', 'cut', 'assembly', 'door', 'labels']) {
      for (const layout2 of [false, true]) assertDrawable(render(r, pack, { layout2 }), `${pack} ${layout2 ? '새 틀' : '예전 틀'}`);
    }
  }
});

// ── (바) 간편 플래너가 보낸 동결본 ────────────────────────────────

/**
 * 간편 플래너(dadam-planner-lite server/app-send.js)가 보내는 모양으로 옮긴다 — 실서비스에서 본 것과 같다 (2026-12-08):
 *   설계 모듈  designItemsOf — 키큰장 조합(TL-)은 **모듈 하나**, id · doorMerge 가 없다 (도어 장수는 엔진 도어 행에서 센 값)
 *   자재 · 철물 행  materialsOf · bodyOf — moduleKey = `플래너 모듈 키|엔진 모듈 키`, 부재 ID = `플래너 모듈 키|엔진 partId`. 비고(note)는 엔진 글 그대로
 *   조립 명세  assemblyOf — moduleKey · 부재 id · rowPartId 에 같은 머리
 * 행 · 명세의 내용은 엔진 것 그대로다 (위 tall() — 손으로 적은 값 없음).
 */
const PLANNER_KEY = 'wall-a/floor/mod-1';
function plannerSent(r) {
  const pre = (v) => `${PLANNER_KEY}|${v}`;
  const materials = r.materials.map((m) => ({ ...m, partId: pre(m.partId), moduleKey: m.moduleKey ? pre(m.moduleKey) : null }));
  const hardware = r.hardware.map((h) => ({ ...h, moduleKey: h.moduleKey ? pre(h.moduleKey) : null }));
  const spec = {
    ...r.spec,
    items: r.spec.items.map((it) => ({ ...it, runs: [], modules: it.modules.map((mod) => ({ ...mod, moduleKey: pre(mod.moduleKey), parts: mod.parts.map((p) => ({ ...p, id: pre(p.id), rowPartId: pre(p.rowPartId) })) })) })),
    unplaced: r.spec.unplaced.map((u) => ({ ...u, rowPartId: pre(u.rowPartId) })),
  };
  const doors = materials.filter(isDoorRow).reduce((n, m) => n + m.qty, 0);
  const item = { categoryId: 'sink', uniqueId: 1, labelName: '공간 A', name: '공간 A', w: 600, h: 2300, d: 650, specs: r.item.specs,
    modules: [{ pos: 'lower', type: 'tall', name: '키큰장 600 3단 (좌경첩)', w: 600, h: 2300, d: 620, doorCount: doors, drawerCount: 0, isDrawer: false, isOpen: false, _x: 0, libId: 'TL-D1-600-L' }] };
  return { item, materials, hardware, spec, notices: r.notices };
}
const cardLines = (html) => linesWith(html, '도어 · 경첩 |');

test('(바) 확인 글은 엔진 것과 같다 — 경첩 행 비고에서 그 글만 찾는다 (다른 철물 · 다른 비고 · 글이 아닌 값은 아니다)', () => {
  assert.equal(DOOR_MERGE_CHECK, BOM_DOOR_MERGE_CHECK);
  assert.equal(DOOR_MERGE_CHECK, '합친 도어 — 단 이음 자리 경첩 확인');
  const hinge = (note) => ({ category: '경첩', spec: '4구', qty: 4, note });
  assert.equal(hasMergedDoorNote([hinge(`키큰장 (보링: 110, 726, 1452, 2068) · ${DOOR_MERGE_CHECK}`)]), true);
  assert.equal(hasMergedDoorNote([hinge('키큰장 (보링: 110, 661)')]), false);
  assert.equal(hasMergedDoorNote([hinge('키큰장 (보링: 110, 134) [확인 필요] 도어 H 244 — 컵 간격 24')]), false);
  assert.equal(hasMergedDoorNote([hinge('1번 (보링: 110, 577, 1043) · 나눈 도어 — 아래 도어')]), false, '나눈 도어는 이 길이 아니다');
  assert.equal(hasMergedDoorNote([hinge(undefined), hinge(null), hinge(7), null]), false);
  assert.equal(hasMergedDoorNote([{ category: '레일', note: DOOR_MERGE_CHECK }]), false, '경첩 행만 본다');
  for (const v of [undefined, null, [], {}, 'x']) assert.equal(hasMergedDoorNote(v), false);
});

for (const [name, merge, H, tiers] of [
  ['아래 + 가운데', [0, 1], '1,778', 2],
  ['가운데 + 위', [1, 2], '1,375', 2],
  ['셋 다', [0, 2], '2,178', 3],
]) {
  test(`(바) 간편 플래너 동결본 · 합친 도어 (${name}) — 합친 도어를 낸 단 카드에 「도어 · 경첩」 줄, 「합친 도어 — 단 이음 자리 경첩 확인」 은 한 번`, () => {
    const r = tall(merge);
    const p = plannerSent(r);
    // 플래너 모양 — 설계 모듈에 값이 없고 카드와 짝지을 id 도 없다. 엔진 글은 행 비고에 그대로
    assert.ok(p.item.modules.every((m) => !hasDoorOption(m) && m.id === undefined));
    assert.ok(validateAssembly(p.spec, { materials: p.materials }).partCount > 0);
    const carrier = `${PLANNER_KEY}|${tierKey(merge[0])}`;
    assert.deepEqual(p.hardware.filter((h) => hasMergedDoorNote([h])).map((h) => h.moduleKey), [carrier]);

    const html = render(p, 'assembly', { layout2: true });
    assertDrawable(html, '조립 지시서 새 틀 — 간편 플래너');
    const lines = cardLines(html);
    assert.equal(lines.length, 1, '합친 도어를 낸 단 카드에만');
    assert.ok(lines[0].includes(`도어 596×${H} × 1 — 합친 도어 (${tiers}단) · 푸쉬`), lines[0]);
    assert.match(lines[0], /경첩 \d구 × \d — 키큰장 \(보링: [\d, ]+\) · 합친 도어 — 단 이음 자리 경첩 확인/);
    assert.equal(linesWith(html, DOOR_MERGE_CHECK).length, 1);
    // 카드 줄 — 「부재」 다음 · 「목찬넬 따내기」 앞 (앱 설계 길과 같은 자리)
    const rows = moduleInfoRows({ rows: p.materials.filter((m) => m.moduleKey === carrier), hardware: p.hardware.filter((h) => h.moduleKey === carrier), mod: null, colorName: (c) => c });
    assert.deepEqual(rows.map((x) => x[0]), ['색상', '부재', '도어 · 경첩', '목찬넬 따내기', '다리발 · 좌대', '철물', '전기 · 가전']);
    // 다른 단 카드 — 줄이 없다 (합쳐져 도어가 없는 단은 행만으로는 알 수 없어 적지 않는다)
    for (const i of [0, 1, 2].filter((x) => x !== merge[0])) {
      const k = `${PLANNER_KEY}|${tierKey(i)}`;
      assert.equal(doorOptionLines({ rows: p.materials.filter((m) => m.moduleKey === k), hardware: p.hardware.filter((h) => h.moduleKey === k), designModule: null }), null);
    }
    // 경첩 수 · 보링 · 도어 치수는 엔진 행 그대로 — 새로 세지 않는다
    const [hinge] = p.hardware.filter((h) => h.moduleKey === carrier && h.category === '경첩');
    assert.ok(lines[0].includes(`경첩 ${hinge.spec} × ${hinge.qty} — ${hinge.note}`));
    // 다른 꾸러미 · 예전 틀도 깨지지 않는다
    for (const pack of ['all', 'cut', 'assembly', 'door', 'labels']) for (const layout2 of [false, true]) assertDrawable(render(p, pack, { layout2 }), `간편 플래너 ${pack}`);
  });
}

test('(바) 간편 플래너 동결본 · 값이 없는 설계 · 엔진이 안 합친 구간 — 「도어 · 경첩」 줄도 「합친 도어」 글도 없다 (예전 카드 그대로)', () => {
  for (const r of [tall(null), tall([0, 1], { span: { 1: { doors: 2, hinge: null } } })]) {
    const p = plannerSent(r);
    assert.equal(hasMergedDoorNote(p.hardware), false);
    const html = render(p, 'assembly', { layout2: true });
    assertDrawable(html, '조립 지시서 새 틀 — 간편 플래너 (합치지 않음)');
    assert.equal(cardLines(html).length, 0);
    assert.doesNotMatch(html, /합친 도어/);
    for (const i of [0, 1, 2]) {
      const k = `${PLANNER_KEY}|${tierKey(i)}`;
      const rows = moduleInfoRows({ rows: p.materials.filter((m) => m.moduleKey === k), hardware: p.hardware.filter((h) => h.moduleKey === k), mod: null, colorName: (c) => c });
      assert.deepEqual(rows.map((x) => x[0]), ['색상', '부재', '목찬넬 따내기', '다리발 · 좌대', '철물', '전기 · 가전']);
    }
  }
});

test('(바) 앱 설계 길(설계 모듈에 doorMerge) — 줄 수 · 글이 그대로다 (경첩 행 비고로 한 번 더 적지 않는다)', () => {
  const r = tall([0, 2]);
  const lines = cardLines(render(r, 'assembly', { layout2: true }));
  assert.equal(lines.length, 3, '구간의 세 단');
  assert.equal(lines.filter((s) => s.includes(DOOR_MERGE_CHECK)).length, 1);
  assert.equal(lines.filter((s) => s.includes('합친 도어 — 이 단에는 도어 · 경첩을 달지 않는다')).length, 2);
});

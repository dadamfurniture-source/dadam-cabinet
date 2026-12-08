/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, global, describe, test, expect */
/**
 * 키큰장 단 「합친 도어」 · 붙박이장 「나눈 도어」 — 2026-12-07 대표님 (sink.md §5.1 「도어 합치기」 · wardrobe.md 「도어 나누기」).
 *
 *   합친 도어  구조 s.doorMerge { role, span } → 브리지가 그 단의 BOM 모듈 doorMerge 로 그대로 → BOM bomTallDoorMergeOf.
 *              구간 맨 아래 도어의 아래 끝 ~ 맨 위 도어의 위 끝 한 장 (새 숫자 없음 — 단 도어 식에서). 목찬넬 단을 낀 합치기는 푸쉬.
 *   나눈 도어  구조 s.doorSplit true → 모듈 doorSplit → BOM bomWardrobeDoorSplitOf. 몸통 둘 위 통 도어를 몸통마다 한 장씩, 간격 4.
 *
 *   (가) 값이 없으면 예전과 같다   (나) 세 조합 — 도어 높이 · 장수 · 경첩 · 목찬넬   (다) 합치지 · 나누지 않는 경우와 알림
 *   (라) 붙박이장 나눈 도어 두 장 · 간격 4   (마) 조립 자리 (bom-assembly.js) — 합친 도어는 한 번만
 * 합성 값만 쓴다 (세 단 861 · 979 · 460 = planner-bridge-tall-combos 와 같은 스택).
 */
global.dlog = global.dlog || (() => {});
const WR = require('../js/detaildesign/bom-wardrobe-rules.js');
global.DadamWardrobeRules = WR;   // 브리지는 규칙 파일을 전역으로 읽는다
const { loadConverter, LEDGER_SPECS } = require('../test-utils/bom-parts');
const { loadExtractors } = require('../test-utils/bom-golden/golden');
require('../js/detaildesign/bom-open-cabinet-rules.js');
require('../js/detaildesign/bom-rice-cabinet-rules.js');
require('../js/detaildesign/bom-homecafe-rules.js');
require('../js/detaildesign/bom-el-rules.js');
const X = require('../js/detaildesign/extractors.js');
const Asm = require('../js/detaildesign/bom-assembly.js');
const AsmCheck = require('../js/detaildesign/assembly-check.js');

/** 브리지 → 자재 · 철물 · 조립 명세 한 줄기 */
function bomOf(payload, specs, item) {
  const conv = loadConverter()._convertPlannerModules(payload, specs);
  const it = Object.assign({ specs, modules: conv.modules }, item);
  const { MaterialExtractor, HardwareExtractor } = loadExtractors();
  const mat = new MaterialExtractor().extract({ items: [it] });
  const hardware = new HardwareExtractor().extract({ items: [it] }).hardware;
  const spec = Asm.of({ items: [it] }, { materials: mat.materials, hardware });
  return { conv, item: it, materials: mat.materials, notices: mat.notices, hardware, spec };
}
const noticesOf = (r, code) => r.notices.filter((n) => n.code === code);
const asmModules = (r) => r.spec.items.flatMap((it) => it.modules);
const asmDoorsOf = (m) => m.parts.filter((p) => /도어$/.test(p.part) && p.tags && p.tags.doorIdx !== undefined);
const hingesOf = (m) => (m.hardware || []).filter((h) => h.kind === 'hinge');

// ────────────────────────────── 키큰장 단 ──────────────────────────────
/** 세 단 — 하부 861(좌대 60) · 중간 979 · 상부 460(상몰딩 60). 몸통 = 801 · 979 · 400 */
const TIERS = [
  { H: 861, pedestalH: 60, moldingH: 0 },
  { H: 979, pedestalH: 0, moldingH: 0 },
  { H: 460, pedestalH: 0, moldingH: 60 },
];
const tierKey = (i) => `0-planner-tall-${i}-0`;
/** 단의 사실 — 플래너(modlib)가 span 에 싣는 모양 */
function factsOf(tiers, o) {
  return tiers.map((t) => Object.assign({ h: t.H - t.pedestalH - t.moldingH, pedestalH: t.pedestalH, kind: 'door', doors: o.doors, hinge: o.doors === 1 ? o.hinge : null }));
}
/**
 * @param {[number, number]|null} merge  합치는 구간 [lo, hi] (없으면 값 없음)
 * @param {object} [o]  tiers · W · doors · hinge · over(단마다 구조 덮어쓰기) · span(단마다 span 덮어쓰기) · only(그 단만 보내기 — 단 모듈 TT-)
 */
function tallPayload(merge, o) {
  const opt = Object.assign({ tiers: TIERS, W: 600, doors: 1, hinge: 'left' }, o);
  const facts = factsOf(opt.tiers, opt).map((f, i) => Object.assign(f, (opt.span || {})[i] || {}));
  const modules = [];
  const structures = {};
  opt.tiers.forEach((t, i) => {
    if (opt.only != null && opt.only !== i) return;
    modules.push({ id: `tall-${i}`, section: 'tall', W: opt.W, H: t.H, D: 620, x: 0, y: 0, areaH: 2300 });
    const s = Object.assign({
      moduleKind: 'normal', verticalCount: 1, horizontalLayout: 'doorOnly', areaTypes: ['door'], areaDirections: [opt.hinge],
      areaWidths: [opt.W], areaIs2D: [opt.doors === 2], legH: 0, pedestalH: t.pedestalH, moldingH: t.moldingH, shelves: [],
    }, (opt.over || {})[i] || {});
    if (merge && i >= merge[0] && i <= merge[1]) s.doorMerge = { role: i === merge[0] ? 'door' : 'none', span: facts.slice(merge[0], merge[1] + 1) };
    structures[`tall-${i}`] = s;
  });
  return { modules, structures, hasStructures: true };
}
function tall(merge, o) {
  const specs = Object.assign({}, LEDGER_SPECS, (o && o.specs) || {});
  return bomOf(tallPayload(merge, o), specs, { categoryId: 'sink', w: (o && o.W) || 600, h: 2300, d: 650 });
}
const rowsOfTier = (r, i) => r.materials.filter((m) => m.moduleKey === tierKey(i));
const doorRows = (r) => r.materials.filter((m) => m.part === '도어');
const doorOfTier = (r, i) => rowsOfTier(r, i).filter((m) => m.part === '도어');
const hingeOfTier = (r, i) => r.hardware.filter((h) => h.category === '경첩' && h.moduleKey === tierKey(i));
/** 도어 · 목찬넬 · 측판 비고를 뺀 몸통 행 — 합쳐도 몸통은 그대로여야 한다 */
const sizesOf = (rows, skip) => rows.filter((m) => !skip.test(m.part)).map((m) => `${m.part}|${m.w}x${m.h}x${m.t}|${m.qty}`);

describe('(가) 값이 없으면 예전과 같다', () => {
  test('키큰장 단 — 단마다 도어 한 장 (목찬넬 단 H−30 · 나머지 H−4), 모듈에 doorMerge 가 없다', () => {
    const r = tall(null);
    expect(r.conv.modules.some((m) => 'doorMerge' in m || 'doorSplit' in m)).toBe(false);
    expect(doorRows(r).map((m) => [m.h, m.qty, m.note])).toEqual([[771, 1, ''], [975, 1, ''], [396, 1, '']]);
    expect(rowsOfTier(r, 0).filter((m) => /목찬넬/.test(m.part)).map((m) => m.part)).toEqual(['목찬넬(전면)', '목찬넬(지면)']);
    expect(noticesOf(r, 'door-merge-hinge').concat(noticesOf(r, 'door-merge-off'))).toEqual([]);
  });

  test('doorMerge null · undefined 는 값 없음 — 자재 · 철물이 한 글자도 다르지 않다', () => {
    const base = tall(null);
    [null, undefined].forEach((v) => {
      const r = tall(null, { over: { 0: { doorMerge: v }, 1: { doorMerge: v } } });
      expect(JSON.stringify([r.conv, r.materials, r.hardware, r.notices])).toBe(JSON.stringify([base.conv, base.materials, base.hardware, base.notices]));
    });
  });

  test('붙박이장 — 통 도어 한 행, doorSplit false 는 값 없음', () => {
    const base = wardrobe('short2');
    expect(base.conv.modules.some((m) => 'doorSplit' in m)).toBe(false);
    expect(doorRows(base).map((m) => [m.w, m.h, m.qty])).toEqual([[446, 2270, 2]]);
    const off = wardrobe('short2', { structure: { doorSplit: false } });
    expect(JSON.stringify([off.conv, off.materials, off.hardware, off.notices])).toBe(JSON.stringify([base.conv, base.materials, base.hardware, base.notices]));
  });
});

describe('(나) 세 조합 — 합친 도어 한 장', () => {
  // 합친 높이 = Σ 몸통 − 맨 아래 도어 밑 띄움(목찬넬 단 0 · 푸쉬 2) − 맨 위 도어 위 띄움 2
  test.each([
    ['아래 + 가운데', [0, 1], 801 + 979 - 0 - 2, 1778, 0, 4],
    ['가운데 + 위', [1, 2], 979 + 400 - 2 - 2, 1375, 1, 3],
    ['셋 다', [0, 2], 801 + 979 + 400 - 0 - 2, 2178, 0, 4],
  ])('%s — 도어 높이 · 장수 · 경첩 수 · 알림', (_, merge, byRule, H, carrier, hinges) => {
    expect(byRule).toBe(H);
    const r = tall(merge);
    const base = tall(null);
    expect(r.conv.warnings).toEqual(base.conv.warnings);
    // 도어 — 구간에는 한 행 한 장 (맨 아래 단), 구간 밖 단은 그대로
    TIERS.forEach((t, i) => {
      const inSpan = i >= merge[0] && i <= merge[1];
      const rows = doorOfTier(r, i).map((m) => [m.w, m.h, m.qty]);
      if (!inSpan) expect(rows).toEqual(doorOfTier(base, i).map((m) => [m.w, m.h, m.qty]));
      else expect(rows).toEqual(i === carrier ? [[596, H, 1]] : []);
    });
    expect(doorOfTier(r, carrier)[0].note).toBe(`합친 도어 (${merge[1] - merge[0] + 1}단) · 푸쉬`);
    // 경첩 — 기존 규칙을 합친 높이로 (≤900 2 · ≤1600 3 · 초과 4), 합쳐진 위 단은 경첩이 없다
    TIERS.forEach((t, i) => {
      const inSpan = i >= merge[0] && i <= merge[1];
      const rows = hingeOfTier(r, i);
      if (!inSpan) { expect(rows.map((h) => [h.spec, h.qty, h.boring])).toEqual(hingeOfTier(base, i).map((h) => [h.spec, h.qty, h.boring])); return; }
      if (i !== carrier) { expect(rows).toEqual([]); return; }
      expect(rows).toHaveLength(1);
      expect([rows[0].spec, rows[0].qty]).toEqual([`${hinges}구`, hinges]);
      // 2026-12-08 대표님: 위치는 경첩 자리 규칙 (위아래 같은 치수 A 700 · 단 이음을 피한다) — 세 조합 모두 단 이음과 겹치지 않아 판 없는 자리 그대로,
      //   「단 이음 자리 경첩 확인」은 못 피했을 때만 (bom-dec08-handle-hinge-channel.test.js)
      expect(rows[0].boring).toEqual(new X.HardwareExtractor().boringFor(H, hinges));
      expect(rows[0].note).not.toContain(X.BOM_DOOR_MERGE_CHECK);
    });
    // 알림 — 합친 도어를 낸 단에서 한 줄
    const says = noticesOf(r, 'door-merge-hinge');
    expect(says).toHaveLength(1);
    expect(says[0].message).toContain(`합친 도어 — 경첩 ${hinges} (`);   // 2026-12-08 — 경첩 자리를 알린다
    expect(says[0].message).not.toContain(X.BOM_DOOR_MERGE_CHECK);
    expect(says[0].message).toContain(`도어 H ${H}`);
    expect(noticesOf(r, 'door-merge-off')).toEqual([]);
    // 손잡이 수 = 도어 장수 (2026-12-08 — 찬넬 줄 + 푸쉬 줄의 합, bom-dec08-handle-hinge-channel.test.js)
    expect(r.hardware.filter((h) => h.category === '손잡이').reduce((a, h) => a + h.qty, 0)).toBe(doorRows(r).reduce((a, m) => a + m.qty, 0));
    // 몸통 W · H 는 그대로 — 도어 · 목찬넬 말고는 행 치수가 같다
    TIERS.forEach((t, i) => expect(sizesOf(rowsOfTier(r, i), /^도어$|목찬넬/)).toEqual(sizesOf(rowsOfTier(base, i), /^도어$|목찬넬/)));
  });

  test('목찬넬 단(아래 단)을 낀 합치기 — 목찬넬 부재 · 측판 따내기가 빠지고 도어 아래 끝은 그대로 (푸쉬 단과 같은 짜임)', () => {
    const base = tall(null);
    expect(rowsOfTier(base, 0).find((m) => m.part === '측판').note).toMatch(/목찬넬 따내기/);
    [[0, 1], [0, 2]].forEach((merge) => {
      const r = tall(merge);
      expect(rowsOfTier(r, 0).filter((m) => /목찬넬/.test(m.part))).toEqual([]);
      expect(r.materials.filter((m) => /목찬넬/.test(m.part))).toEqual([]);
      expect(rowsOfTier(r, 0).find((m) => m.part === '측판').note).not.toMatch(/따내기/);
    });
    // 그 단의 몸통은 푸쉬 품목의 그 단과 같은 짜임이다 — 양문이면 처짐방지목도 따내기 없는 길이 (701 → 771)
    const wide = { W: 900, doors: 2 };
    const rest = (x) => rowsOfTier(x, 0).filter((m) => m.part !== '도어').map((m) => [m.part, m.w, m.h, m.t, m.qty, m.note]);
    expect(rest(tall([0, 1], wide))).toEqual(rest(tall(null, Object.assign({ specs: { handle: '푸쉬' } }, wide))));
    expect(rowsOfTier(tall(null, wide), 0).find((m) => /처짐방지/.test(m.part)).h).toBe(701);
    expect(rowsOfTier(tall([0, 1], wide), 0).find((m) => /처짐방지/.test(m.part)).h).toBe(771);
    // 가운데 + 위 는 아래 단을 건드리지 않는다 — 목찬넬 · 따내기 · 도어 771 그대로
    const up = tall([1, 2]);
    expect(rowsOfTier(up, 0).map((m) => [m.part, m.w, m.h, m.qty, m.note])).toEqual(rowsOfTier(base, 0).map((m) => [m.part, m.w, m.h, m.qty, m.note]));
  });

  test('목찬넬이 아닌 품목 — 아래 단도 푸쉬라 합친 도어 아래 끝이 2 (801 + 979 − 2 − 2)', () => {
    const push = { specs: { handle: '푸쉬' } };
    expect(doorRows(tall(null, push)).map((m) => m.h)).toEqual([797, 975, 396]);
    expect(doorOfTier(tall([0, 1], push), 0).map((m) => m.h)).toEqual([801 + 979 - 2 - 2]);
    expect(doorOfTier(tall([0, 2], push), 0).map((m) => m.h)).toEqual([801 + 979 + 400 - 2 - 2]);
  });

  test('양문 단 — 합친 도어 두 장, 폭 600 넘는 도어는 경첩 +1', () => {
    const r = tall([0, 1], { W: 900, doors: 2 });
    expect(doorOfTier(r, 0).map((m) => [m.w, m.h, m.qty])).toEqual([[446, 1778, 2]]);
    expect(hingeOfTier(r, 0).map((h) => [h.spec, h.qty])).toEqual([['4구', 8]]);
    const wide = tall([0, 1], { W: 700 });
    expect(doorOfTier(wide, 0).map((m) => [m.w, m.h, m.qty])).toEqual([[696, 1778, 1]]);
    expect(hingeOfTier(wide, 0).map((h) => [h.spec, h.qty])).toEqual([['5구', 5]]);
  });

  test('단 모듈(TT-) — 단을 하나씩 따로 보내도 한꺼번에 보낸 것과 같다', () => {
    [[0, 1], [1, 2], [0, 2]].forEach((merge) => {
      const whole = tall(merge);
      TIERS.forEach((t, i) => {
        const one = tall(merge, { only: i });
        const key = '0-planner-tall-' + i + '-0';
        const pick = (r) => r.materials.filter((m) => m.moduleKey === key).map((m) => [m.part, m.w, m.h, m.qty, m.note]);
        expect(pick(one)).toEqual(pick(whole));
        expect(hingeOfTier(one, i).map((h) => [h.spec, h.qty, h.boring])).toEqual(hingeOfTier(whole, i).map((h) => [h.spec, h.qty, h.boring]));
      });
    });
  });
});

describe('(다) 합치지 않는 경우 — 값을 쓰지 않고 까닭을 알린다', () => {
  /** 합치지 않았으면 도어 · 목찬넬 · 경첩이 값 없는 것과 같다 */
  function expectUntouched(r, base) {
    const pick = (x) => x.materials.filter((m) => /^도어$|목찬넬|측판/.test(m.part)).map((m) => [m.moduleKey, m.part, m.w, m.h, m.qty, m.note]);
    expect(pick(r)).toEqual(pick(base));
    const hw = (x) => x.hardware.filter((h) => h.category === '경첩').map((h) => [h.moduleKey, h.spec, h.qty, h.note]);
    expect(hw(r)).toEqual(hw(base));
    expect(noticesOf(r, 'door-merge-hinge')).toEqual([]);
  }

  test('서랍 단이 낀 구간 — span 에 여닫이 도어 단이 아닌 단', () => {
    const over = { 1: { horizontalLayout: 'doorTopDrawerBottom', bottomType: 'drawer' } };
    const base = tall(null, { over });
    const r = tall([0, 2], { over, span: { 1: { kind: 'drawer', doors: 0, hinge: null } } });
    expect(r.materials.map((m) => [m.moduleKey, m.part, m.w, m.h, m.qty, m.note])).toEqual(base.materials.map((m) => [m.moduleKey, m.part, m.w, m.h, m.qty, m.note]));
    expect(r.hardware.map((h) => [h.category, h.spec, h.qty, h.note])).toEqual(base.hardware.map((h) => [h.category, h.spec, h.qty, h.note]));
    const says = noticesOf(r, 'door-merge-off');
    expect(says).toHaveLength(1);   // 단마다 같은 까닭 — 한 번만
    expect(says[0].message).toMatch(/도어를 합치지 않았습니다 — 여닫이 도어 단이 아닌 단\(drawer\)/);
  });

  test.each([
    ['오픈', 'open'], ['가전', 'appliance'], ['밥솥', 'rice'], ['플랩', 'flap'],
  ])('%s 단이 낀 구간 (span kind %s)', (_, kind) => {
    const r = tall([0, 1], { span: { 1: { kind } } });
    expectUntouched(r, tall(null));
    expect(noticesOf(r, 'door-merge-off')[0].message).toContain(`여닫이 도어 단이 아닌 단(${kind})`);
  });

  test('상자 단(오픈장)에 온 값 — 그 단도 까닭을 알린다', () => {
    const over = { 1: { moduleKind: 'open' } };
    const r = tall([0, 1], { over, span: { 1: { kind: 'open', doors: 0, hinge: null } } });
    expect(doorOfTier(r, 0).map((m) => m.h)).toEqual([771]);
    expect(noticesOf(r, 'door-merge-off').length).toBeGreaterThan(0);
  });

  test('도어 수가 다른 단', () => {
    const r = tall([0, 1], { span: { 1: { doors: 2, hinge: null } } });
    expectUntouched(r, tall(null));
    expect(noticesOf(r, 'door-merge-off')[0].message).toContain('단끼리 도어 수가 다릅니다');
  });

  test('경첩 방향이 다른 단', () => {
    const over = { 1: { areaDirections: ['right'] } };
    const r = tall([0, 1], { over, span: { 1: { hinge: 'right' } } });
    expectUntouched(r, tall(null, { over }));
    expect(noticesOf(r, 'door-merge-off')[0].message).toContain('단끼리 경첩 방향이 다릅니다');
  });

  test('합친 높이가 2420 을 넘으면 합치지 않는다 — 2420 까지는 합친다', () => {
    expect(X.BOM_DOOR_MERGE_MAX_H).toBe(2420);
    const over2420 = [{ H: 861, pedestalH: 60, moldingH: 0 }, { H: 1222, pedestalH: 0, moldingH: 0 }, { H: 460, pedestalH: 0, moldingH: 60 }];   // 801 + 1222 + 400 − 2 = 2421
    const r = tall([0, 2], { tiers: over2420 });
    expectUntouched(r, tall(null, { tiers: over2420 }));
    expect(noticesOf(r, 'door-merge-off')).toHaveLength(1);
    expect(noticesOf(r, 'door-merge-off')[0].message).toContain('합친 도어 높이 2421 가 2420 을 넘습니다');
    const at2420 = [over2420[0], { H: 1221, pedestalH: 0, moldingH: 0 }, over2420[2]];
    expect(doorOfTier(tall([0, 2], { tiers: at2420 }), 0).map((m) => m.h)).toEqual([2420]);
  });

  test('이 단이 값과 다르면 (몸통 높이 · 여닫이 아님) 그 단은 합치지 않는다', () => {
    const wrongH = tall([0, 1], { span: { 0: { h: 700 } }, only: 0 });
    expect(doorOfTier(wrongH, 0).map((m) => m.h)).toEqual([771]);
    expect(noticesOf(wrongH, 'door-merge-off')[0].message).toContain('이 단이 합치기 값(doorMerge)과 다릅니다');
    // 값은 도어 단이라 하지만 실제로는 서랍 단
    const over = { 1: { horizontalLayout: 'doorTopDrawerBottom', bottomType: 'drawer' } };
    const drawer = tall([0, 1], { over, only: 1 });
    expect(rowsOfTier(drawer, 1).map((m) => [m.part, m.w, m.h, m.qty])).toEqual(rowsOfTier(tall(null, { over, only: 1 }), 1).map((m) => [m.part, m.w, m.h, m.qty]));
    expect(noticesOf(drawer, 'door-merge-off')[0].message).toContain('이 단은 여닫이 도어 단이 아닙니다');
  });

  test('띄움 시공 키큰장 — 합치지 않는다 (단 도어 식이 다르다)', () => {
    const design = (merge) => {
      const specs = Object.assign({ layoutShape: 'I', bodyThickness: 15, upperH: 720, sinkLegHeight: 150, moldingH: 60, upperDoorOverlap: 15, handle: '찬넬 (목찬넬)' },
        X.BOM_SHOERACK_DEFAULTS);
      const span = [{ h: 1000, pedestalH: 0, kind: 'door', doors: 1, hinge: 'left' }, { h: 1040, pedestalH: 0, kind: 'door', doors: 1, hinge: 'left' }];
      const tier = (id, h, moldingH, role) => Object.assign({ id, type: 'tall', name: '키큰장', pos: 'lower', w: 450, h, d: 350, doorCount: 1, hingeSide: 'left',
        isDrawer: false, isEL: false, heightParts: { pedestalH: 0, moldingH } }, merge ? { doorMerge: { role, span } } : {});
      const item = { categoryId: 'shoerack', w: 450, h: 2310, d: 350, specs, modules: [tier('t0', 1000, 0, 'door'), tier('t1', 1040, 60, 'none')] };
      const { MaterialExtractor, HardwareExtractor } = loadExtractors();
      const mat = new MaterialExtractor().extract({ items: [item] });
      return { materials: mat.materials, notices: mat.notices, hardware: new HardwareExtractor().extract({ items: [item] }).hardware };
    };
    const base = design(false);
    const r = design(true);
    expect(X.BOM_SHOERACK_DEFAULTS.floatH).toBeGreaterThan(0);
    expect(r.materials.map((m) => [m.moduleKey, m.part, m.w, m.h, m.qty])).toEqual(base.materials.map((m) => [m.moduleKey, m.part, m.w, m.h, m.qty]));
    expect(r.hardware.map((h) => [h.category, h.spec, h.qty])).toEqual(base.hardware.map((h) => [h.category, h.spec, h.qty]));
    expect(noticesOf(r, 'door-merge-off')).toHaveLength(1);
    expect(noticesOf(r, 'door-merge-off')[0].message).toContain('띄움 시공');
  });

  test('브리지 — 모양이 다른 값 · 키큰장 단이 아닌 모듈의 값은 싣지 않고 경고', () => {
    const convert = (payload) => loadConverter()._convertPlannerModules(payload, Object.assign({}, LEDGER_SPECS));
    const bad = tallPayload(null, { over: { 0: { doorMerge: [0, 1] }, 1: { doorMerge: { role: 'top', span: [] } } } });
    const conv = convert(bad);
    expect(conv.modules.some((m) => 'doorMerge' in m)).toBe(false);
    expect(conv.warnings.filter((w) => /도어 합치기 값\(doorMerge\)을 읽지 못해/.test(w))).toHaveLength(2);
    const lower = convert({ hasStructures: true, modules: [{ id: 'l0', section: 'lower', W: 450, H: 870, D: 550, x: 0, y: 0 }],
      structures: { l0: { verticalCount: 1, areaTypes: ['door'], areaWidths: [450], areaIs2D: [false], areaDirections: ['left'], legH: 150,
        doorMerge: { role: 'door', span: factsOf(TIERS, { doors: 1, hinge: 'left' }).slice(0, 2) } } } });
    expect(lower.modules.some((m) => 'doorMerge' in m)).toBe(false);
    expect(lower.warnings.some((w) => /칸 하나짜리 키큰장 단만 받습니다/.test(w))).toBe(true);
  });

  test('브리지 — 읽은 값은 정리해 그대로 싣는다 (role · span)', () => {
    const conv = loadConverter()._convertPlannerModules(tallPayload([0, 1]), Object.assign({}, LEDGER_SPECS));
    const m = (i) => conv.modules.find((x) => x.id === `planner-tall-${i}-0`);
    const span = [{ h: 801, pedestalH: 60, kind: 'door', doors: 1, hinge: 'left' }, { h: 979, pedestalH: 0, kind: 'door', doors: 1, hinge: 'left' }];
    expect(m(0).doorMerge).toEqual({ role: 'door', span });
    expect(m(1).doorMerge).toEqual({ role: 'none', span });
    expect('doorMerge' in m(2)).toBe(false);
  });
});

// ────────────────────────────── 붙박이장 ──────────────────────────────
const WARDROBE_SPECS = { bodyThickness: 15, wardrobePedestal: 60, wardrobeMoldingH: 20, handleType: 'push' };
const WARDROBE_KEY = '0-planner-wardrobe-0-0';
/** 통 하나 900 × 2310 (몸통 2230) — 양문 */
function wardrobe(preset, o) {
  const opt = o || {};
  const specs = Object.assign({}, WARDROBE_SPECS, opt.specs || {});
  const structure = Object.assign({
    horizontalLayout: 'doorOnly', areaTypes: ['door'], areaWidths: [900], areaIs2D: [true], shelves: [],
    wardrobe: Object.assign({ preset }, opt.wardrobe || {}),
  }, opt.structure || {});
  return bomOf({ modules: [{ id: 'wardrobe-0', section: 'wardrobe', W: 900, H: 2310, D: 620, x: 0, y: 0 }], structures: { 'wardrobe-0': structure } },
    specs, { categoryId: 'wardrobe', w: 900, h: 2310, d: 620 });
}
const SPLIT = { structure: { doorSplit: true } };

describe('(라) 붙박이장 나눈 도어 — 몸통마다 한 장씩, 간격 4', () => {
  test.each([['short2'], ['shelf22'], ['rodTopSplitBottom']])('%s (몸통 둘) — 아래 = 좌대 + 아래 몸통 − 20 − 2 · 위 = 위 몸통 − 2, 아래 + 4 + 위 = 통 도어', (preset) => {
    const whole = wardrobe(preset);
    const r = wardrobe(preset, SPLIT);
    const mod = r.conv.modules[0];
    expect(mod.doorSplit).toBe(true);
    expect(mod.lowerH + mod.upperH).toBe(2230);
    const rows = doorRows(r);
    expect(rows.map((m) => [m.w, m.h, m.qty, m.note])).toEqual([
      [446, 60 + mod.lowerH - 20 - 2, 2, '나눈 도어 — 아래 도어'],
      [446, mod.upperH - 2, 2, '나눈 도어 — 위 도어'],
    ]);
    expect(WR.WARDROBE_RULES.DOOR_SPLIT_GAP).toBe(4);
    expect(rows[0].h + 4 + rows[1].h).toBe(doorRows(whole)[0].h);   // 위 · 아래 끝은 통 도어 그대로
    expect(new Set(rows.map((m) => m.partId)).size).toBe(2);
    // 도어 말고는 통 도어일 때와 같다
    const rest = (x) => x.materials.filter((m) => m.part !== '도어').map((m) => [m.moduleKey, m.part, m.w, m.h, m.qty, m.note]);
    expect(rest(r)).toEqual(rest(whole));
    // 경첩 — 도어 높이마다 한 행 (기존 규칙), doorSeq 0 아래 · 1 위
    //   2026-12-08 대표님: 자리는 경첩 자리 규칙 — 그 도어 뒤 선반 · 칸막이를 피한다 (판 = 통 배치, bomWardrobePanelsOf)
    const hinges = r.hardware.filter((h) => h.category === '경첩');
    const HX = new X.HardwareExtractor();
    const wp = X.bomWardrobePanelsOf(r.item, r.conv.modules[0]);
    const tops = [wp.lowerH - 2, wp.bodyH + wp.extra];
    expect(hinges.map((h) => [h.doorSeq, h.qty, h.boring])).toEqual(rows.map((m, seq) => {
      const n = HX.getHingeCount(m.h);
      const panels = wp.body.map((p) => ({ p0: tops[seq] - p.y1, p1: tops[seq] - p.y0, what: p.what }));
      return [seq, n * 2, X.bomHingeBoringOf(m.h, n, panels).boring];
    }));
    // 푸쉬 — 도어당 1
    expect(r.hardware.find((h) => h.category === '손잡이').qty).toBe(4);
    expect(whole.hardware.find((h) => h.category === '손잡이').qty).toBe(2);
    expect(noticesOf(r, 'door-split-off')).toEqual([]);
  });

  test('short2 숫자 — 몸통 1115 · 1115: 아래 1153 · 위 1113 (통 도어 2270)', () => {
    expect(doorRows(wardrobe('short2', SPLIT)).map((m) => m.h)).toEqual([1153, 1113]);
  });

  test('인몰딩 — 위 도어가 몰딩을 덮는 만큼 늘어난다 (통 도어와 같은 늘림)', () => {
    const specs = { wardrobeMoldingH: 60, wardrobeMoldingType: 'in' };
    const extra = WR.doorTopExtraOf(Object.assign({}, WARDROBE_SPECS, specs));
    expect(extra).toBe(40);
    const whole = wardrobe('short2', { specs });
    const r = wardrobe('short2', Object.assign({ specs }, SPLIT));
    const mod = r.conv.modules[0];
    expect(doorRows(r).map((m) => m.h)).toEqual([60 + mod.lowerH - 20 - 2, mod.upperH - 2 + extra]);
    expect(doorRows(r)[0].h + 4 + doorRows(r)[1].h).toBe(doorRows(whole)[0].h);
  });

  test('몸통이 하나인 통 — 나누지 않고 알린다', () => {
    ['longDrawer', 'halfSplit'].forEach((preset) => {
      const whole = wardrobe(preset);
      const r = wardrobe(preset, SPLIT);
      expect(r.materials.map((m) => [m.part, m.w, m.h, m.qty, m.note])).toEqual(whole.materials.map((m) => [m.part, m.w, m.h, m.qty, m.note]));
      expect(r.hardware.map((h) => [h.category, h.spec, h.qty, h.note, h.doorSeq])).toEqual(whole.hardware.map((h) => [h.category, h.spec, h.qty, h.note, h.doorSeq]));
      expect(noticesOf(r, 'door-split-off')).toHaveLength(1);
      expect(noticesOf(r, 'door-split-off')[0].message).toContain('몸통이 하나인 통');
    });
  });

  test('외부 서랍 통 — 나누지 않고 알린다 (식이 정해지지 않았다)', () => {
    const drawers = { wardrobe: { drawers: 2, externalDrawer: true } };
    const whole = wardrobe('short2', drawers);
    const r = wardrobe('short2', Object.assign({}, drawers, SPLIT));
    expect(r.conv.modules[0].isExternalDrawer && r.conv.modules[0].drawerCount).toBe(2);
    expect(r.materials.map((m) => [m.part, m.w, m.h, m.qty, m.note])).toEqual(whole.materials.map((m) => [m.part, m.w, m.h, m.qty, m.note]));
    expect(noticesOf(r, 'door-split-off')[0].message).toContain('외부 서랍 통');
  });
});

describe('(마) 조립 자리 — bom-assembly.js', () => {
  test.each([
    ['아래 + 가운데', [0, 1], 0, 1778],
    ['가운데 + 위', [1, 2], 2, 1377],
    ['셋 다', [0, 2], 0, 2178],
  ])('%s — 합친 도어는 맨 아래 단에 한 번만, 위 단들 앞까지 덮는다', (_, merge, y0, y1) => {
    const r = tall(merge);
    const base = tall(null);
    const mods = asmModules(r);
    const byKey = (i) => mods.find((m) => m.moduleKey === tierKey(i));
    TIERS.forEach((t, i) => {
      const doors = asmDoorsOf(byKey(i));
      const inSpan = i >= merge[0] && i <= merge[1];
      if (inSpan && i !== merge[0]) { expect(doors).toEqual([]); expect(hingesOf(byKey(i))).toEqual([]); return; }
      expect(doors).toHaveLength(1);
      if (i === merge[0]) expect([doors[0].box.min[1], doors[0].box.max[1]]).toEqual([y0, y1]);
      // 몸통 상자 · 자리는 그대로
      const baseMod = asmModules(base).find((m) => m.moduleKey === tierKey(i));
      expect(byKey(i).box).toEqual(baseMod.box);
      expect(byKey(i).frame).toEqual(baseMod.frame);
    });
    // 합친 도어 윗끝 = 구간 맨 위 단 도어 윗끝 (그 단 몸통 위에서 2)
    const bodyTop = TIERS.slice(merge[0], merge[1] + 1).reduce((a, t) => a + t.H - t.pedestalH - t.moldingH, 0);
    expect(y1).toBe(bodyTop - 2);
    // 경첩 — 행 수량만큼 그 도어에 (보류 없음)
    const carrier = byKey(merge[0]);
    const row = hingeOfTier(r, merge[0])[0];
    expect(hingesOf(carrier).filter((h) => h.at).length).toBe(row.qty);
    expect(hingesOf(carrier).every((h) => !h.pending && h.partId === asmDoorsOf(carrier)[0].id)).toBe(true);
    // 자리 미정 · 조립 검사 오류 없음
    expect(r.spec.unplaced.filter((u) => /도어/.test(u.part))).toEqual([]);
    expect(AsmCheck.check(r.spec).counts.error).toBe(0);
  });

  test('값이 없으면 단마다 도어 한 장 — 예전 자리 (목찬넬 단 0 ~ 771, 나머지 2 ~ H − 2)', () => {
    const mods = asmModules(tall(null));
    expect(mods.map((m) => asmDoorsOf(m).map((d) => [d.box.min[1], d.box.max[1]]))).toEqual([[[0, 771]], [[2, 977]], [[2, 398]]]);
  });

  test('붙박이장 나눈 도어 — 두 몸통 이음 선에서 위아래 2 씩, 아래 · 위 끝은 통 도어 자리', () => {
    const whole = asmModules(wardrobe('short2')).find((m) => m.moduleKey === WARDROBE_KEY);
    const r = wardrobe('short2', SPLIT);
    const m = asmModules(r).find((x) => x.moduleKey === WARDROBE_KEY);
    const ys = (doors) => doors.map((d) => [d.box.min[1], d.box.max[1]]);
    const wholeDoors = asmDoorsOf(whole);
    expect(ys(wholeDoors)).toEqual([[-40, 2230], [-40, 2230]]);
    const doors = asmDoorsOf(m);
    expect(doors.map((d) => [d.tags.doorSeq, d.tags.doorIdx])).toEqual([[0, 0], [0, 1], [1, 0], [1, 1]]);
    expect(ys(doors)).toEqual([[-40, 1113], [-40, 1113], [1117, 2230], [1117, 2230]]);   // 이음 선 1115 ∓ 2
    expect(doors.map((d) => d.box.min[0])).toEqual([wholeDoors[0].box.min[0], wholeDoors[1].box.min[0], wholeDoors[0].box.min[0], wholeDoors[1].box.min[0]]);
    expect(new Set(doors.map((d) => d.id)).size).toBe(4);
    // 경첩 — 행마다 제 도어에 (아래 도어 3구 × 2 · 위 도어 3구 × 2), 컵은 그 도어 안
    const hinges = hingesOf(m);
    expect(hinges.every((h) => h.at && !h.pending)).toBe(true);
    expect(hinges).toHaveLength(r.hardware.filter((h) => h.category === '경첩').reduce((a, h) => a + h.qty, 0));
    hinges.forEach((h) => {
      const d = doors.find((x) => x.id === h.partId);
      expect(h.at[1]).toBeGreaterThan(d.box.min[1]);
      expect(h.at[1]).toBeLessThan(d.box.max[1]);
    });
    doors.forEach((d) => expect(hinges.filter((h) => h.partId === d.id)).toHaveLength(3));
    expect(r.spec.unplaced.filter((u) => /도어/.test(u.part))).toEqual([]);
    expect(AsmCheck.check(r.spec).counts.error).toBe(0);
  });
});

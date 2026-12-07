/**
 * 퓨전 설치 계획 (src/fusion-plan.js, 2026-12-04 관문 2회차 「2-가 계획만」).
 *
 * 고정하는 것 (대표님 답 answers/round2):
 *   q1 품목은 현장 쪽에서 — 질의는 정해 준 품목 하나만 묻는다
 *   q2 같은 가구가 있으면 그 자리 · 그 모양 · 설비 자리 그대로 (mode replace)
 *   q3 빈 방은 창 · 문 없는 벽, 여럿이면 가장 넓게 보이는 벽 · 가려 달라고 한 창은 예외
 *   q4 놓을 자리가 없으면 그리지 않고 안내 (no_fit)
 *   자리가 창 · 문을 덮는지는 모델 말이 아니라 코드가 잰다
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAN_COMPOSITIONS,
  PLAN_ITEM_KEYS,
  PLAN_OPENING_OVERLAP,
  PLAN_SAME_KIND,
  compositionGroup,
  shuffledCompositions,
  SITE_PLAN_SCHEMA,
  buildSitePlanPrompt,
  checkPlan,
  coveredShare,
  parseSitePlan,
  planItemOf,
  pointInPoly,
} from '../src/fusion-plan.js';
import { CATEGORIES } from '../src/prompts.js';

const size = { width: 1000, height: 800 };
const rect = (x0, y0, x1, y1) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const px = (x0, y0, x1, y1) => [
  [x0 * 1000, y0 * 800],
  [x1 * 1000, y0 * 800],
  [x1 * 1000, y1 * 800],
  [x0 * 1000, y1 * 800],
];
const FP = {
  openings: [
    {
      id: 'w1',
      kind: 'window',
      wall: 'target',
      flag: 'visible',
      label: 'sliding window',
      quad: rect(0.6, 0.2, 0.8, 0.5),
    },
    {
      id: 'd1',
      kind: 'door',
      wall: 'left',
      flag: 'visible',
      label: 'white door',
      quad: rect(0.05, 0.15, 0.2, 0.9),
    },
  ],
  corners: [],
  camera: 'center',
};

test('품목마다 「같은 종류의 지금 가구」가 있다 — 연출컷 품목 열 가지 + TV장', () => {
  assert.deepEqual(Object.keys(PLAN_SAME_KIND).sort(), [...Object.keys(CATEGORIES), 'tv'].sort());
  assert.deepEqual([...PLAN_ITEM_KEYS].sort(), [...Object.keys(CATEGORIES), 'tv'].sort());
});

test('질의 — 정해 준 품목 하나만, 창 · 문 목록을 주고 피하게, 같은 가구면 그 자리 · 모양 그대로, 없으면 창 · 문 없는 가장 넓은 벽', () => {
  const p = buildSitePlanPrompt({ item: 'fridge', size, fingerprint: FP });
  assert.match(p, /1000 x 800 pixels/);
  assert.match(p, /냉장고장/);
  assert.match(p, /w1: window on the main wall/);
  assert.match(p, /d1: door on the left wall/);
  assert.match(p, /must never stand in front of them/);
  assert.match(p, /"fridge_cabinet"/);
  assert.match(p, /same footprint and the same shape/);
  assert.match(
    p,
    /no window or door listed above, and if several walls qualify, the one that shows the largest area/
  );
  assert.match(p, /fits: false when there is no suitable place/);
  assert.doesNotMatch(
    p,
    /may stand in front of them/i,
    '가려 달라고 한 창이 없으면 예외 줄도 없다'
  );
  // 아일랜드는 바닥 자리를 본다 · 세탁실 수납장은 세탁기 앞을 피한다
  assert.match(buildSitePlanPrompt({ item: 'island', size, fingerprint: FP }), /no_floor_space/);
  assert.match(
    buildSitePlanPrompt({ item: 'storage', size, fingerprint: FP }),
    /washing machine, dryer or other kept appliance stands on that wall, the storage goes only above and beside it/
  );
});

test('질의 — 고객이 가려 달라고 한 창은 「피할 것」에서 빼고 예외로 적는다', () => {
  const fp = { ...FP, openings: [{ ...FP.openings[0], cover: true }, FP.openings[1]] };
  const p = buildSitePlanPrompt({ item: 'wardrobe', size, fingerprint: fp });
  const [avoid, rest] = p.split('The customer asked for these windows to be covered');
  assert.doesNotMatch(avoid, /w1:/);
  assert.match(avoid, /d1:/);
  assert.match(rest, /w1:/);
});

test('답 모양 — 필수 칸', () => {
  assert.deepEqual(SITE_PLAN_SCHEMA.required, [
    'existing',
    'keep',
    'mode',
    'replace_id',
    'wall',
    'zone',
    'composition',
    'fits',
    'fit_code',
    'reason',
  ]);
});

// ─── 판 2 (2026-12-04 대표님 구성 답) ───

test('구성 보기 — TV장 넷 · 세탁실 셋 (그림 질문 페이지의 보기 그대로), 세탁실은 공간이 세탁실인 수납장만', () => {
  assert.deepEqual(Object.keys(PLAN_COMPOSITIONS.tv), ['low', 'low_tall', 'full', 'shelf']);
  assert.deepEqual(Object.keys(PLAN_COMPOSITIONS.laundry), ['above', 'above_tall', 'tall', 'base']);
  assert.equal(compositionGroup('tv', 'living'), 'tv');
  assert.equal(compositionGroup('storage', 'laundry'), 'laundry');
  assert.equal(compositionGroup('storage', 'living'), null);
  assert.equal(compositionGroup('wardrobe', 'laundry'), null);
});

test('구성 차례 — 사진마다 무작위 (빠짐 · 겹침 없이), 묶음이 없으면 빈 차례', () => {
  const seq = [0.9, 0.1, 0.5];
  let i = 0;
  const order = shuffledCompositions('tv', () => seq[i++ % seq.length]);
  // 판 4 (12-07 대표님 「키큰장 든 구성만」) — 낮은 장만 · 열린 선반은 내놓지 않는다
  assert.deepEqual([...order].sort(), ['full', 'low_tall']);
  const seen = new Set();
  for (let n = 0; n < 60; n++) {
    const l = shuffledCompositions('laundry');
    seen.add(l[0]);
    assert.equal(l[3], 'above', '위 상부장만은 맨 뒤 (나머지가 자리가 안 될 때만)');
  }
  assert.deepEqual([...seen].sort(), ['above_tall', 'base', 'tall'], '첫 구성은 키큰장 든 둘 · 옆 하부장 (12-07 s27 메모)');
  assert.deepEqual(shuffledCompositions(null), []);
});

test('질의 — TV장: 이름 · 지금 TV장 교체 · 구성 차례대로 「자리가 되는 첫 구성」', () => {
  const p = buildSitePlanPrompt({
    item: 'tv',
    size,
    fingerprint: FP,
    space: 'living',
    order: ['full', 'low', 'shelf', 'low_tall'],
  });
  assert.match(p, /TV장/);
  assert.match(p, /"tv_unit"/);
  assert.match(p, /use the first of these that fits/);
  assert.ok(p.indexOf('1. "full"') < p.indexOf('2. "low"'));
  assert.match(p, /leaving only the TV opening clear/);
  assert.doesNotMatch(p, /around the window/, 'TV장은 창 둘레 줄이 없다');
});

test('질의 — 세탁실 수납장은 세탁기 · 건조기 구성 보기, 창 둘레 줄은 없다 · 붙박이장은 창 둘레 줄, 구성 줄은 없다', () => {
  const l = buildSitePlanPrompt({
    item: 'storage',
    size,
    fingerprint: FP,
    space: 'laundry',
    order: ['tall', 'above', 'above_tall'],
  });
  assert.match(l, /1\. "tall": floor-to-ceiling cabinets filling all the free space/);
  assert.match(l, /Use the whole usable length of the chosen wall/);
  assert.doesNotMatch(l, /around the window/);
  const w = buildSitePlanPrompt({
    item: 'wardrobe',
    size,
    fingerprint: FP,
    space: 'bedroom_small',
  });
  assert.match(w, /place the furniture around the window — full-height units on both sides/);
  assert.match(w, /leave the window itself clear/);
  assert.match(w, /- composition: ""/);
  assert.doesNotMatch(
    buildSitePlanPrompt({ item: 'sink', size, fingerprint: FP }),
    /around the window/
  );
});

test('풀기 — 구성은 준 차례 안의 이름만', () => {
  const base = {
    existing: [],
    keep: [],
    mode: 'new',
    replace_id: '',
    wall: 'back',
    zone: [],
    fits: false,
    fit_code: 'no_free_wall',
    reason: '',
  };
  assert.equal(
    parseSitePlan({ ...base, composition: 'above' }, size, { compositions: ['above', 'tall'] })
      .composition,
    'above'
  );
  assert.equal(
    parseSitePlan({ ...base, composition: 'giant' }, size, { compositions: ['above', 'tall'] })
      .composition,
    null
  );
  assert.equal(parseSitePlan({ ...base, composition: 'above' }, size).composition, null);
});

test('풀기 — 픽셀 → 0 ~ 1, 모르는 값 · 엉터리 점은 버리고, 없는 가구를 replace_id 로 대면 버린다', () => {
  const plan = parseSitePlan(
    {
      existing: [
        {
          id: 'e1',
          kind: 'kitchen',
          shape: 'corner',
          wall: 'back',
          outline: px(0.2, 0.3, 0.7, 0.8),
          sink: [400, 480],
          cooktop: [],
          hood: [600, 300],
        },
        {
          id: 'e1',
          kind: 'kitchen',
          shape: 'corner',
          wall: 'back',
          outline: px(0.2, 0.3, 0.7, 0.8),
          sink: [],
          cooktop: [],
          hood: [],
        },
        {
          id: 'bad id!',
          kind: 'kitchen',
          shape: 'straight',
          wall: 'back',
          outline: px(0.1, 0.1, 0.2, 0.2),
          sink: [],
          cooktop: [],
          hood: [],
        },
        {
          id: 'e2',
          kind: 'sofa',
          shape: 'wavy',
          wall: 'up',
          outline: [[1, 1]],
          sink: [],
          cooktop: [],
          hood: [],
        },
      ],
      keep: [{ id: 'k1', kind: 'refrigerator<script>', outline: px(0.72, 0.25, 0.82, 0.85) }],
      mode: 'replace',
      replace_id: 'e9',
      wall: 'back',
      zone: [
        { name: 'base run', outline: px(0.2, 0.55, 0.7, 0.8) },
        {
          name: 'dot',
          outline: [
            [1, 1],
            [2, 1],
            [2, 2],
          ],
        },
      ],
      fits: true,
      fit_code: 'ok',
      reason: 'Replace the L-shaped kitchen in place.',
    },
    size
  );
  assert.equal(plan.existing.length, 1);
  assert.equal(plan.existing[0].shape, 'corner');
  assert.deepEqual(plan.existing[0].sink, { x: 0.4, y: 0.6 });
  assert.equal(plan.existing[0].cooktop, null);
  assert.equal(plan.keep[0].kind, 'refrigerator script');
  assert.equal(plan.replace_id, null, '없는 가구 번호는 버린다');
  assert.equal(plan.zone.length, 1);
  assert.deepEqual(plan.zone[0].poly.map((p) => [p.x, p.y]).sort(), [
    [0.2, 0.55],
    [0.2, 0.8],
    [0.7, 0.55],
    [0.7, 0.8],
  ]);
  assert.equal(parseSitePlan('not json', size), null);
  // 사진을 거의 다 덮는 자리는 잘못 읽은 것 — 자리를 비운다
  const huge = parseSitePlan(
    {
      existing: [],
      keep: [],
      mode: 'new',
      replace_id: '',
      wall: 'back',
      zone: [{ name: 'all', outline: px(0, 0, 1, 1) }],
      fits: true,
      fit_code: 'ok',
      reason: '',
    },
    size
  );
  assert.deepEqual(huge.zone, []);
  assert.equal(checkPlan(huge, FP).code, 'no_zone');
});

test('덮는 몫 — 점 안팎 · 다각형이 다른 다각형에 든 몫', () => {
  assert.ok(pointInPoly({ x: 0.5, y: 0.5 }, rect(0, 0, 1, 1)));
  assert.ok(!pointInPoly({ x: 1.5, y: 0.5 }, rect(0, 0, 1, 1)));
  assert.equal(coveredShare(rect(0, 0, 1, 1), [rect(0, 0, 1, 1)]), 1);
  const half = coveredShare(rect(0, 0, 1, 1), [rect(0, 0, 0.5, 1)]);
  assert.ok(half > 0.45 && half < 0.55, String(half));
  assert.equal(coveredShare(rect(0, 0, 1, 1), []), 0);
});

test('점검 — 자리가 창 · 문을 덮으면 blocked, 가려 달라고 한 창은 빼고, 자리가 없으면 no_fit', () => {
  const plan = (zone, extra = {}) => ({
    existing: [],
    keep: [],
    mode: 'new',
    replace_id: null,
    wall: 'back',
    zone: zone.map((poly) => ({ name: 'b', poly })),
    fits: true,
    fit_code: 'ok',
    reason: '',
    ...extra,
  });
  // 창 옆 벽에만 — 통과
  const ok = checkPlan(plan([rect(0.25, 0.1, 0.55, 0.95)]), FP);
  assert.deepEqual([ok.verdict, ok.on_openings], ['ok', []]);
  // 창 앞까지 — blocked
  const bl = checkPlan(plan([rect(0.25, 0.1, 0.75, 0.95)]), FP);
  assert.equal(bl.verdict, 'blocked');
  assert.deepEqual(
    bl.on_openings.map((o) => o.id),
    ['w1']
  );
  assert.ok(bl.on_openings[0].share > PLAN_OPENING_OVERLAP);
  // 창 아래 하부장만 — 창과 거의 안 겹친다
  assert.equal(checkPlan(plan([rect(0.25, 0.55, 0.9, 0.9)]), FP).verdict, 'ok');
  // 고객이 가려 달라고 한 창은 덮어도 된다
  const fpCover = { ...FP, openings: [{ ...FP.openings[0], cover: true }, FP.openings[1]] };
  assert.equal(checkPlan(plan([rect(0.25, 0.1, 0.75, 0.95)]), fpCover).verdict, 'ok');
  // 놓을 자리 없음 · 읽지 못함
  assert.deepEqual(
    checkPlan(plan([], { fits: false, fit_code: 'no_free_wall' }), FP).code,
    'no_free_wall'
  );
  assert.equal(
    checkPlan(plan([rect(0.25, 0.1, 0.55, 0.95)], { fits: false, fit_code: 'no_floor_space' }), FP)
      .verdict,
    'no_fit'
  );
  assert.deepEqual(checkPlan(null, FP), {
    verdict: 'no_fit',
    code: 'unreadable',
    on_openings: [],
    kept: [],
    zone_area: 0,
  });
  // 자리 안의 그대로 둘 것 (냉장고장의 냉장고) — 기록
  const kept = checkPlan(
    plan([rect(0.25, 0.1, 0.55, 0.95)], {
      keep: [{ id: 'k1', kind: 'refrigerator', poly: rect(0.3, 0.2, 0.45, 0.9) }],
    }),
    FP
  );
  assert.deepEqual(
    kept.kept.map((k) => k.id),
    ['k1']
  );
});

test('사진의 품목 — item 이 먼저, 없으면 categories 첫 것, 모르는 값은 null', () => {
  assert.equal(planItemOf({ item: 'fridge', categories: ['sink'] }), 'fridge');
  assert.equal(planItemOf({ categories: ['wardrobe', 'storage'] }), 'wardrobe');
  assert.equal(planItemOf({ item: 'tv', categories: ['storage'] }), 'tv');
  assert.equal(planItemOf({ item: 'sofa' }), null);
  assert.equal(planItemOf(null), null);
});

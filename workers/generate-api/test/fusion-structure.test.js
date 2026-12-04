/**
 * 퓨전 — 구조 지문 (src/fusion-structure.js, 세간AI 공간 연출컷 계획 1단계).
 *
 * 고정하는 것:
 *   1) parseFingerprint: 픽셀 → 비율, 틀린 요소는 그것만 버린다, 개수 상한, id 겹침
 *   2) parseStructureCheck: 찾았다면서 자리가 없는 답은 「답 없음」
 *   3) compareStructure:
 *      같으면 pass · 창이 옮겨지면 moved · 커지면 resized · 사라지면 removed · 새로 생기면 added_opening
 *      결과 그림이 통째로 조금 잘린 것(벽 모서리로 맞춰짐)은 pass, 크게 벗어나면 frame_shift
 *      가구에 가린 것은 불통과(covered, 2026-12-02 대표님 창문 규칙) — 고객이 가려 달라고 한 창만 예외 · 원본에서 가려 있던 것은 보지 않는다
 *      모델 답이 없으면 pass 가 아니라 unchecked
 *   4) readSpread: 같은 사진을 두 번 읽은 흔들림 (관문 0회차)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_OPENINGS,
  STRUCTURE_FAIL_CODES,
  STRUCTURE_TOL,
  boxOf,
  compareStructure,
  describeOpening,
  parseFingerprint,
  parseStructureCheck,
  readSpread,
} from '../src/fusion-structure.js';

const SIZE = { width: 1000, height: 800 };
const rect = (x0, y0, x1, y1) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
/** 창 하나(오른쪽 벽) · 문 하나(왼쪽 벽) · 벽 모서리 둘 */
const SITE = {
  openings: [
    { id: 'w1', kind: 'window', wall: 'right', flag: 'visible', label: 'tall sliding window', quad: rect(620, 160, 780, 440) },
    { id: 'd1', kind: 'door', wall: 'left', flag: 'visible', label: 'white door', quad: rect(40, 200, 130, 700) },
  ],
  corners: [
    { id: 'c1', top: [180, 100], bottom: [180, 640] },
    { id: 'c2', top: [820, 100], bottom: [820, 640] },
  ],
  camera: 'center',
};
const fp = () => parseFingerprint(SITE, SIZE);
/** 결과 답 — 기본은 원본과 같은 자리. patch 로 요소를 바꾼다 */
const answer = (patch = {}) => ({
  openings: [
    { id: 'w1', status: 'found', quad: rect(620, 160, 780, 440) },
    { id: 'd1', status: 'found', quad: rect(40, 200, 130, 700) },
  ],
  corners: [
    { id: 'c1', status: 'found', top: [180, 100], bottom: [180, 640] },
    { id: 'c2', status: 'found', top: [820, 100], bottom: [820, 640] },
  ],
  extra_openings: [],
  ...patch,
});
const check = (patch, size = SIZE) => compareStructure(fp(), parseStructureCheck(answer(patch), size));
const codes = (r) => r.issues.map((i) => i.code);

// ─── 1) parseFingerprint ───

test('parseFingerprint: 픽셀 좌표를 그림 비율로 바꾸고 종류 · 벽 · 보임을 그대로 둔다', () => {
  const f = fp();
  assert.equal(f.v, 3);
  assert.deepEqual(f.openings.map((o) => [o.id, o.kind, o.wall, o.flag]), [
    ['w1', 'window', 'right', 'visible'],
    ['d1', 'door', 'left', 'visible'],
  ]);
  assert.deepEqual(f.openings[0].quad[0], { x: 0.62, y: 0.2 });
  assert.deepEqual(f.corners[0], { id: 'c1', top: { x: 0.18, y: 0.125 }, bottom: { x: 0.18, y: 0.8 } });
  assert.equal(f.camera, 'center');
  const b = boxOf(f.openings[0].quad);
  assert.ok(Math.abs(b.w - 0.16) < 1e-9 && Math.abs(b.cx - 0.7) < 1e-9);
});

test('parseFingerprint: 틀린 요소는 그것만 버린다 — 점 수 · 숫자 아님 · 그림 밖 · 넓이 없음 · 모르는 종류 · id 겹침', () => {
  const f = parseFingerprint(
    {
      openings: [
        { id: 'w1', kind: 'window', wall: 'right', flag: 'visible', label: 'ok', quad: rect(100, 100, 300, 300) },
        { id: 'w2', kind: 'window', wall: 'right', flag: 'visible', label: '', quad: [[1, 2], [3, 4], [5, 6]] },
        { id: 'w3', kind: 'window', wall: 'right', flag: 'visible', label: '', quad: rect(100, 'x', 300, 300) },
        { id: 'w4', kind: 'window', wall: 'right', flag: 'visible', label: '', quad: rect(5000, 100, 5300, 300) },
        { id: 'w5', kind: 'window', wall: 'right', flag: 'visible', label: '', quad: rect(100, 100, 100, 100) },
        { id: 'm1', kind: 'mirror', wall: 'right', flag: 'visible', label: '', quad: rect(400, 100, 500, 300) },
        { id: 'w1', kind: 'window', wall: 'left', flag: 'visible', label: 'dup', quad: rect(600, 100, 700, 300) },
        { id: 'bad id!', kind: 'door', wall: 'left', flag: 'visible', label: '', quad: rect(600, 100, 700, 300) },
        // 모르는 벽 · 보임은 기본값으로
        { id: 'd9', kind: 'door', wall: 'ceiling', flag: 'huge', label: 'a "quoted" <b>label</b>', quad: rect(600, 100, 700, 300) },
      ],
      corners: [
        { id: 'c1', top: [200, 50], bottom: [] },
        { id: 'c2', top: [], bottom: [200, 600] },
      ],
      camera: 'above',
    },
    SIZE
  );
  assert.deepEqual(f.openings.map((o) => o.id), ['w1', 'd9']);
  assert.deepEqual([f.openings[1].wall, f.openings[1].flag, f.openings[1].label], ['other', 'visible', 'a quoted b label /b']);
  assert.deepEqual(f.corners, [{ id: 'c1', top: { x: 0.2, y: 0.0625 }, bottom: null }]);
  assert.equal(f.camera, null);
});

test('parseFingerprint: 창 · 문은 상한까지만, 읽을 수 없는 답 · 크기 없음은 null, 글로 온 JSON 도 읽는다', () => {
  const many = { openings: Array.from({ length: 12 }, (_, i) => ({ id: `w${i + 1}`, kind: 'window', wall: 'other', flag: 'visible', label: '', quad: rect(10 + i * 50, 10, 40 + i * 50, 200) })), corners: [], camera: 'left' };
  assert.equal(parseFingerprint(many, SIZE).openings.length, MAX_OPENINGS);
  assert.equal(parseFingerprint(`답: ${JSON.stringify(SITE)}`, SIZE).openings.length, 2);
  for (const bad of [null, 'no json', 42]) assert.equal(parseFingerprint(bad, SIZE), null);
  assert.equal(parseFingerprint(SITE, null), null);
  assert.equal(parseFingerprint(SITE, { width: 0, height: 10 }), null);
});

// ─── 2) parseStructureCheck ───

test('parseStructureCheck: 찾았다면서 자리가 없는 답은 넣지 않는다 (답 없음), 모르는 상태는 버린다', () => {
  const c = parseStructureCheck(
    {
      openings: [
        { id: 'w1', status: 'found', quad: [] },
        { id: 'd1', status: 'missing', quad: [] },
        { id: 'o1', status: 'gone', quad: [] },
      ],
      corners: [
        { id: 'c1', status: 'found', top: [], bottom: [] },
        { id: 'c2', status: 'hidden_by_furniture', top: [], bottom: [] },
      ],
      extra_openings: [{ kind: 'window', quad: rect(10, 10, 100, 100) }, { kind: 'poster', quad: rect(10, 10, 100, 100) }],
    },
    SIZE
  );
  assert.deepEqual(Object.keys(c.openings), ['d1']);
  assert.deepEqual(c.corners, { c2: { status: 'hidden_by_furniture', top: null, bottom: null } });
  assert.equal(c.extra.length, 1);
  assert.equal(parseStructureCheck({ note: 'x' }, SIZE), null);
  assert.equal(parseStructureCheck(null, SIZE), null);
});

// ─── 3) compareStructure ───

test('같은 자리면 pass — 창 · 문 둘, 벽 모서리 둘을 견줬다', () => {
  const r = check();
  assert.equal(r.verdict, 'pass');
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.checked, { openings: 2, corners: 2 });
  assert.equal(r.fit.basis, 'corners');
  assert.deepEqual(r.tol, STRUCTURE_TOL);
});

test('창이 옮겨지면 moved, 커지면 resized, 사라지면 removed — 불통과 · 새로 생긴 창은 기록만(added_opening, v3)', () => {
  const moved = check({ openings: [{ id: 'w1', status: 'found', quad: rect(540, 160, 700, 440) }, answer().openings[1]] });
  assert.deepEqual(codes(moved), ['moved']);
  assert.equal(moved.issues[0].id, 'w1');
  assert.ok(moved.issues[0].d > STRUCTURE_TOL.move);

  // 중심은 그대로, 폭 · 높이가 1.4배
  const resized = check({ openings: [{ id: 'w1', status: 'found', quad: rect(588, 104, 812, 496) }, answer().openings[1]] });
  assert.deepEqual(codes(resized), ['resized']);

  const removed = check({ openings: [{ id: 'w1', status: 'missing', quad: [] }, answer().openings[1]] });
  assert.deepEqual(codes(removed), ['removed']);

  for (const r of [moved, resized, removed]) {
    assert.equal(r.verdict, 'fail');
    assert.ok(r.issues.every((i) => STRUCTURE_FAIL_CODES.includes(i.code)));
  }

  // 2026-12-04 관문 0회차 → 대표님 「추천대로」: 개수 어긋남은 기록만 — 통과는 그대로
  const added = check({ extra_openings: [{ kind: 'window', quad: rect(300, 150, 450, 400) }] });
  assert.deepEqual(codes(added), []);
  assert.equal(added.verdict, 'pass');
  assert.deepEqual(added.warns.map((w) => w.code), ['added_opening']);
  assert.ok(!STRUCTURE_FAIL_CODES.includes('added_opening'));
});

test('조금 흔들린 답(허용 오차 안)은 pass — 읽을 때마다 몇 픽셀씩 다르다', () => {
  const r = check({
    openings: [
      { id: 'w1', status: 'found', quad: rect(628, 166, 786, 436) },
      { id: 'd1', status: 'found', quad: rect(36, 205, 128, 694) },
    ],
    corners: [
      { id: 'c1', status: 'found', top: [184, 104], bottom: [178, 636] },
      { id: 'c2', status: 'found', top: [817, 97], bottom: [823, 644] },
    ],
  });
  assert.equal(r.verdict, 'pass');
});

test('결과 그림이 통째로 조금 잘린 것은 구조 변화가 아니다 — 벽 모서리로 이동 · 배율을 맞춘다', () => {
  // 원본 1000 × 800 을 위아래 4 % 씩 자른 그림(1000 × 736): y' = (y − 32) / 736, x 는 그대로
  const size = { width: 1000, height: 736 };
  const cy = (y) => y - 32;
  const cropped = parseStructureCheck(
      {
        openings: [
          { id: 'w1', status: 'found', quad: rect(620, cy(160), 780, cy(440)) },
          { id: 'd1', status: 'found', quad: rect(40, cy(200), 130, cy(700)) },
        ],
        corners: [
          { id: 'c1', status: 'found', top: [180, cy(100)], bottom: [180, cy(640)] },
          { id: 'c2', status: 'found', top: [820, cy(100)], bottom: [820, cy(640)] },
        ],
        extra_openings: [],
      },
      size
    );
  const r = compareStructure(fp(), cropped, {}, { srcAspect: 1000 / 800, outAspect: 1000 / 736 });
  assert.equal(r.verdict, 'pass', JSON.stringify(r.issues));
  assert.ok(r.fit.sy > 1.05 && r.fit.sy < 1.12, `세로 배율 ${r.fit.sy}`);
  // 비율을 알려 주지 않으면(같은 비율이라면) 이만큼의 배율은 찍은 자리가 바뀐 것이다
  assert.deepEqual(codes(compareStructure(fp(), cropped)), ['frame_shift']);
});

test('찍은 자리가 크게 바뀌면 frame_shift — 모든 것이 한쪽으로 12 % 밀렸다', () => {
  const sh = (q) => q.map(([x, y]) => [x + 120, y]);
  const r = check({
    openings: [
      { id: 'w1', status: 'found', quad: sh(rect(620, 160, 780, 440)) },
      { id: 'd1', status: 'found', quad: sh(rect(40, 200, 130, 700)) },
    ],
    corners: [
      { id: 'c1', status: 'found', top: [300, 100], bottom: [300, 640] },
      { id: 'c2', status: 'found', top: [940, 100], bottom: [940, 640] },
    ],
  });
  assert.equal(r.verdict, 'fail');
  assert.deepEqual(codes(r), ['frame_shift']);
});

test('벽 모서리 하나만 옮겨지면 wall_moved, 모서리가 사라졌다고 하면 기록만(corner_missing, v3)', () => {
  const one = check({
    corners: [
      { id: 'c1', status: 'found', top: [180, 100], bottom: [180, 640] },
      { id: 'c2', status: 'found', top: [700, 100], bottom: [700, 640] },
    ],
  });
  assert.equal(one.verdict, 'fail');
  assert.ok(codes(one).includes('wall_moved') || codes(one).includes('frame_shift'), codes(one).join(','));
  const gone = check({ corners: [answer().corners[0], { id: 'c2', status: 'missing', top: [], bottom: [] }] });
  assert.deepEqual(codes(gone), []);
  assert.equal(gone.verdict, 'pass');
  assert.deepEqual(gone.warns, [{ code: 'corner_missing', id: 'c2' }]);
});

test('가구에 가린 창 · 문은 불통과(covered), 원본에서 가려 있던 것 · 잘린 것의 크기는 보지 않는다', () => {
  const covered = check({ openings: [{ id: 'w1', status: 'hidden_by_furniture', quad: [] }, answer().openings[1]] });
  assert.equal(covered.verdict, 'fail');
  assert.deepEqual(covered.issues, [{ code: 'covered', id: 'w1', kind: 'window', wall: 'right' }]);
  assert.ok(STRUCTURE_FAIL_CODES.includes('covered'));

  const site = JSON.parse(JSON.stringify(SITE));
  site.openings[0].flag = 'occluded'; // 원본에서 가려 있던 창 — 사라져도 판정하지 않는다
  site.openings[1].flag = 'clipped'; // 가장자리에 잘린 문 — 크기는 보지 않는다
  const r = compareStructure(
    parseFingerprint(site, SIZE),
    parseStructureCheck(answer({ openings: [{ id: 'w1', status: 'missing', quad: [] }, { id: 'd1', status: 'found', quad: rect(0, 200, 200, 780) }] }), SIZE)
  );
  assert.equal(r.verdict, 'pass');
  assert.equal(r.checked.openings, 1);
  // 잘린 문도 사라지면 removed
  const lost = compareStructure(
    parseFingerprint(site, SIZE),
    parseStructureCheck(answer({ openings: [{ id: 'd1', status: 'missing', quad: [] }] }), SIZE)
  );
  assert.deepEqual(codes(lost), ['removed']);
});

test('결과에만 있다고 한 창이 원본의 창과 겹치면 같은 것을 다시 센 것 — added_opening 이 아니다', () => {
  const r = check({ extra_openings: [{ kind: 'window', quad: rect(630, 170, 790, 450) }] });
  assert.equal(r.verdict, 'pass');
});

test('벽 모서리 답이 없으면 맞추지 않고 그대로 견준다 (identity)', () => {
  const r = check({ corners: [] });
  assert.equal(r.verdict, 'pass');
  assert.equal(r.fit.basis, 'identity');
  assert.deepEqual(r.checked, { openings: 2, corners: 0 });
  const moved = check({ corners: [], openings: [{ id: 'w1', status: 'found', quad: rect(540, 160, 700, 440) }, answer().openings[1]] });
  assert.deepEqual(codes(moved), ['moved']);
});

test('모델 답이 없거나 견줄 것이 없으면 pass 가 아니라 unchecked', () => {
  assert.deepEqual([compareStructure(null, parseStructureCheck(answer(), SIZE)).verdict, compareStructure(null, null).reason], ['unchecked', 'no_fingerprint']);
  assert.equal(compareStructure(fp(), null).reason, 'no_check');
  // 지문에 창 · 문 · 모서리가 하나도 없다
  const empty = parseFingerprint({ openings: [], corners: [], camera: 'center' }, SIZE);
  assert.deepEqual([compareStructure(empty, parseStructureCheck(answer(), SIZE)).verdict, compareStructure(empty, parseStructureCheck(answer(), SIZE)).reason], ['unchecked', 'no_landmarks']);
  // 답이 왔지만 아는 id 가 하나도 없다
  const r = compareStructure(fp(), parseStructureCheck({ openings: [{ id: 'x9', status: 'found', quad: rect(1, 1, 50, 50) }], corners: [], extra_openings: [] }, SIZE));
  assert.deepEqual([r.verdict, r.reason], ['unchecked', 'no_answers']);
});

test('허용 오차는 회차마다 바꿔 줄 수 있다 — 모르는 키 · 0 이하는 무시', () => {
  const tight = compareStructure(fp(), parseStructureCheck(answer({ openings: [{ id: 'w1', status: 'found', quad: rect(635, 160, 795, 440) }, answer().openings[1]] }), SIZE), { move: 0.01, nope: 9, size: -1 });
  assert.deepEqual(codes(tight), ['moved']);
  assert.deepEqual(tight.tol, { ...STRUCTURE_TOL, move: 0.01 });
});

// ─── 4) readSpread · describeOpening ───

test('readSpread: 같은 사진을 두 번 읽은 흔들림 — id 가 달라도 종류와 자리로 짝짓는다', () => {
  const second = parseFingerprint(
    {
      openings: [
        { id: 'd1', kind: 'door', wall: 'left', flag: 'visible', label: '', quad: rect(44, 204, 134, 704) },
        { id: 'w7', kind: 'window', wall: 'right', flag: 'visible', label: '', quad: rect(630, 160, 790, 440) },
        { id: 'w8', kind: 'window', wall: 'other', flag: 'visible', label: '', quad: rect(300, 100, 380, 200) },
      ],
      corners: [{ id: 'c1', top: [186, 100], bottom: [180, 640] }],
      camera: 'center',
    },
    SIZE
  );
  const s = readSpread(fp(), second);
  assert.deepEqual(s.pairs.map((p) => p.kind), ['window', 'door']);
  assert.equal(s.pairs[0].d, 0.01);
  assert.equal(s.unmatched, 1);
  assert.deepEqual(s.cornerD, [0.006]);
  assert.deepEqual(readSpread(null, second), { pairs: [], cornerD: [], unmatched: 0 });
});

test('describeOpening: 지시문에 넣을 한 줄 — 이름 · 종류 · 벽 · 자리(%)', () => {
  assert.equal(describeOpening(fp().openings[0]), 'w1: window on the right wall (tall sliding window), about 62–78 % across and 20–55 % down the frame');
});

// ─── 창문 규칙 (2026-12-02 대표님) ───

test('가려 달라고 한 창(cover)은 요청 글이 있을 때만, 창만 받는다', () => {
  const site = { ...JSON.parse(JSON.stringify(SITE)), cover: ['w1', 'd1', 'zz', 7] };
  // 요청 글이 없었으면 모델이 cover 를 내도 버린다
  assert.ok(parseFingerprint(site, SIZE).openings.every((o) => !o.cover));
  const fp = parseFingerprint(site, SIZE, { cover: true });
  assert.deepEqual(
    fp.openings.map((o) => [o.id, o.cover === true]),
    [
      ['w1', true],
      ['d1', false], // 방 문은 요청이 있어도 가리지 않는다
    ]
  );
});

test('가려 달라고 한 창은 가려져도 통과 — 알림 covered_ok, 그대로 보이면 알림 cover_missed', () => {
  const site = { ...JSON.parse(JSON.stringify(SITE)), cover: ['w1'] };
  const fp = parseFingerprint(site, SIZE, { cover: true });
  const run = (w1) => compareStructure(fp, parseStructureCheck(answer({ openings: [w1, answer().openings[1]] }), SIZE));
  for (const status of ['hidden_by_furniture', 'missing']) {
    const r = run({ id: 'w1', status, quad: [] });
    assert.equal(r.verdict, 'pass', status);
    assert.deepEqual(r.warns, [{ code: 'covered_ok', id: 'w1', kind: 'window', wall: 'right' }]);
  }
  // 가려지지 않았어도 불통과는 아니다 (자리 · 크기도 보지 않는다) — 알림만
  const seen = run({ id: 'w1', status: 'found', quad: rect(100, 100, 200, 200) });
  assert.equal(seen.verdict, 'pass');
  assert.deepEqual(seen.warns.map((w) => w.code), ['cover_missed']);
  // 다른 창 · 문은 그대로 지켜야 한다
  const door = compareStructure(fp, parseStructureCheck(answer({ openings: [{ id: 'w1', status: 'hidden_by_furniture', quad: [] }, { id: 'd1', status: 'hidden_by_furniture', quad: [] }] }), SIZE));
  assert.deepEqual(door.issues.map((i) => [i.code, i.id]), [['covered', 'd1']]);
});

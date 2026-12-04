/**
 * 퓨전 — 구조 지문 (2026-12-02, 세간AI 공간 연출컷 계획 1단계 「관문」).
 *
 * 대표님 계획: 「현장 사진은 뼈대 — 창 · 문 · 벽 위치는 그대로」, 자동 검수는 「창 · 문 위치가 원본과 같은지
 * 비교, 틀어지면 재생성」. 느낌으로 묻지 않고 자리 좌표로 견준다:
 *   ① 원본 사진에서 창 · 문 · 벽 모서리의 자리를 읽어 둔다 (지문, parseFingerprint)
 *   ② 결과 그림에서 같은 것을 다시 찾게 한다 (parseStructureCheck)
 *   ③ 코드가 견준다 (compareStructure) — 벽 모서리로 전체 이동 · 배율을 먼저 맞추고, 창 · 문마다 옮겨짐 · 크기 · 사라짐 · 새로 생김
 *
 * 이 파일은 계산만 한다 (모델 호출 없음). 질의 문장 · 스키마는 fusion-prompts.js.
 * 좌표는 모두 그림의 0 ~ 1 비율 (왼쪽 위가 0, 0). 모델은 줄인 그림의 픽셀 [x, y] 로 답하고 여기서 비율로 바꾼다.
 *
 * 허용 오차(STRUCTURE_TOL)는 잠정값이다 — 관문 0회차(같은 사진을 두 번 읽은 흔들림, readSpread)로 정하고
 * 회차마다 fusion_gate_runs 에 얼려 둔다. 가구 치수 · 설계 규칙이 아니라 검수의 눈금이다.
 */

/**
 * 2 (2026-12-02): 가구에 가려진 창 · 문은 불통과(covered). 고객이 가려 달라고 한 창(cover)만 예외
 * 3 (2026-12-04 관문 0회차 → 대표님 「추천대로」): 창 · 문 이동 허용 0.03 → 0.06,
 *   개수 어긋남(결과에만 있는 창 · 문 · 사라졌다는 벽 모서리)은 불통과 말고 기록(warns)만
 */
export const STRUCTURE_VERSION = 3;

/** 창 · 문 종류 */
export const OPENING_KINDS = ['window', 'door', 'opening'];
/** 어느 벽에 있나 — target = 가구를 놓을 벽 */
export const OPENING_WALLS = ['target', 'left', 'right', 'other'];
/** 원본에서 얼마나 보이나 — clipped = 사진 가장자리에 잘림, occluded = 다른 것에 가림 */
export const OPENING_FLAGS = ['visible', 'clipped', 'occluded'];
/** 결과 그림에서 다시 찾은 상태 */
export const CHECK_STATUSES = ['found', 'missing', 'hidden_by_furniture'];
export const MAX_OPENINGS = 8;
export const MAX_CORNERS = 6;

/**
 * 허용 오차 (그림 크기 대비 비율).
 *   move 는 관문 0회차로 정했다 (2026-12-04, 현장 30장을 Fable 로 두 번씩 읽은 흔들림: 창 · 문 최대 5.9 % · 95 % 2.9 %
 *   → 최대치를 덮는 0.06, 대표님 「추천대로」). 나머지는 잠정.
 *   move  — 창 · 문 중심이 이만큼 넘게 옮겨지면 moved
 *   size  — 폭이나 높이가 이 비율(자연로그) 넘게 달라지면 resized (0.22 ≈ 25 %)
 *   wall  — 맞춘 뒤에도 벽 모서리가 이만큼 넘게 어긋나면 wall_moved
 *   frame — 전체 이동이 이만큼, 배율이 1 에서 이만큼 넘게 벗어나면 frame_shift (찍은 자리가 바뀜)
 */
export const STRUCTURE_TOL = Object.freeze({ move: 0.06, size: 0.22, wall: 0.035, frame: 0.06 });

/**
 * 불통과로 치는 코드.
 * covered (2026-12-02 대표님 「창문이 있으면 창문의 외곽선을 기준으로 창문을 무시하지 않고 결과물 생성」) — 가구가 창 · 문을 가렸다.
 * 고객이 가려 달라고 한 창(지문의 cover)은 가려져도 불통과가 아니다 — 알림 covered_ok, 가려지지 않았으면 알림 cover_missed.
 */
export const STRUCTURE_FAIL_CODES = Object.freeze(['removed', 'moved', 'resized', 'wall_moved', 'frame_shift', 'covered']);

/**
 * 기록만 하는 개수 어긋남 (2026-12-04 관문 0회차: 같은 사진을 두 번 읽어도 30장 중 4장은 창 · 문 · 모서리 수가 달랐다).
 *   added_opening  — 결과에만 있다고 읽은 창 · 문
 *   corner_missing — 결과에서 사라졌다고 읽은 벽 모서리
 * 원본의 창 · 문이 사라졌다는 답(removed)은 그대로 불통과다 — 관문이 잡아야 할 것.
 */
export const STRUCTURE_COUNT_WARNS = Object.freeze(['added_opening', 'corner_missing']);

const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN);

/** [x, y] 픽셀 → {x, y} 비율. 숫자가 아니거나 그림에서 너무 벗어나면(±10 %) null */
function pointOf(v, size) {
  if (!Array.isArray(v) || v.length !== 2 || !size) return null;
  const x = num(v[0]) / size.width;
  const y = num(v[1]) / size.height;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < -0.1 || x > 1.1 || y < -0.1 || y > 1.1) return null;
  return { x, y };
}

/** 네 점 → {x, y}[4]. 하나라도 틀리면 null. 넓이가 거의 없으면(선 · 점) null */
function quadOf(v, size) {
  if (!Array.isArray(v) || v.length !== 4) return null;
  const pts = v.map((p) => pointOf(p, size));
  if (pts.some((p) => !p)) return null;
  const b = boxOf(pts);
  return b.w > 0.004 && b.h > 0.004 ? pts : null;
}

/** 점들의 바깥 상자 — 중심 · 폭 · 높이 (점 순서와 무관) */
export function boxOf(pts) {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

const asObject = (input) => {
  if (input && typeof input === 'object') return input;
  const m = typeof input === 'string' && input.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
};

const cleanId = (v) => (typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,11}$/.test(v) ? v : null);
const cleanLabel = (v) =>
  typeof v === 'string'
    ? v
        .replace(/[^\p{L}\p{N} ,.\-/()]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60)
    : '';

/**
 * 원본 사진의 구조 지문. 읽을 수 없으면 null.
 * @param {object|string} input 모델 답 (SITE_STRUCTURE_SCHEMA)
 * @param {{width:number,height:number}} size 모델에 보낸 그림의 픽셀 크기
 * @param {{cover?:boolean}} [opts] cover = 고객 요청 글이 있었다 — 그때만 답의 cover(가려 달라고 한 창의 id)를 받는다.
 *   글이 없는데 모델이 cover 를 냈으면 버린다. 창(window)만 가릴 수 있다 — 방 문 · 통로는 요청이 있어도 가리지 않는다.
 * @returns {{v:number, openings:{id,kind,wall,flag,label,quad,cover?:true}[], corners:{id,top,bottom}[], camera:string|null}|null}
 */
export function parseFingerprint(input, size, opts = {}) {
  const j = asObject(input);
  if (!j || !size || !(size.width > 0) || !(size.height > 0)) return null;
  const cover = new Set(opts && opts.cover === true && Array.isArray(j.cover) ? j.cover.map((v) => cleanId(v)).filter(Boolean) : []);
  const seen = new Set();
  const openings = [];
  for (const o of Array.isArray(j.openings) ? j.openings : []) {
    if (openings.length >= MAX_OPENINGS) break;
    const id = o && cleanId(o.id);
    const quad = o && quadOf(o.quad, size);
    if (!id || seen.has(id) || !quad || !OPENING_KINDS.includes(o.kind)) continue;
    seen.add(id);
    openings.push({
      id,
      kind: o.kind,
      wall: OPENING_WALLS.includes(o.wall) ? o.wall : 'other',
      flag: OPENING_FLAGS.includes(o.flag) ? o.flag : 'visible',
      label: cleanLabel(o.label),
      quad,
      ...(o.kind === 'window' && cover.has(id) ? { cover: true } : {}),
    });
  }
  const corners = [];
  for (const c of Array.isArray(j.corners) ? j.corners : []) {
    if (corners.length >= MAX_CORNERS) break;
    const id = c && cleanId(c.id);
    const top = c && pointOf(c.top, size);
    if (!id || seen.has(id) || !top) continue;
    seen.add(id);
    corners.push({ id, top, bottom: pointOf(c.bottom, size) });
  }
  return {
    v: STRUCTURE_VERSION,
    openings,
    corners,
    camera: ['left', 'center', 'right'].includes(j.camera) ? j.camera : null,
  };
}

/**
 * 결과 그림에서 다시 찾은 것. 읽을 수 없으면 null.
 * @param {object|string} input 모델 답 (STRUCTURE_CHECK_SCHEMA)
 * @param {{width:number,height:number}} size 결과 그림(줄인 것)의 픽셀 크기
 */
export function parseStructureCheck(input, size) {
  const j = asObject(input);
  if (!j || !size || !(size.width > 0) || !(size.height > 0)) return null;
  if (!Array.isArray(j.openings) && !Array.isArray(j.corners)) return null;
  const openings = {};
  for (const o of Array.isArray(j.openings) ? j.openings : []) {
    const id = o && cleanId(o.id);
    if (!id || openings[id] || !CHECK_STATUSES.includes(o.status)) continue;
    const quad = o.status === 'found' ? quadOf(o.quad, size) : null;
    // 찾았다면서 자리를 못 준 답은 쓸 수 없다 — 없는 것으로 두지 않고 건너뛴다 (그 요소는 「답 없음」)
    if (o.status === 'found' && !quad) continue;
    openings[id] = { status: o.status, quad };
  }
  const corners = {};
  for (const c of Array.isArray(j.corners) ? j.corners : []) {
    const id = c && cleanId(c.id);
    if (!id || corners[id] || !CHECK_STATUSES.includes(c.status)) continue;
    const top = c.status === 'found' ? pointOf(c.top, size) : null;
    if (c.status === 'found' && !top) continue;
    corners[id] = { status: c.status, top, bottom: c.status === 'found' ? pointOf(c.bottom, size) : null };
  }
  const extra = [];
  for (const e of Array.isArray(j.extra_openings) ? j.extra_openings : []) {
    if (extra.length >= MAX_OPENINGS) break;
    const quad = e && quadOf(e.quad, size);
    if (quad && OPENING_KINDS.includes(e.kind)) extra.push({ kind: e.kind, quad });
  }
  return { openings, corners, extra };
}

/** 한 축의 최소제곱 x' = a·x + b. 점이 모자라거나 한 줄에 몰려 있으면 배율 1 에 이동만 (그것도 없으면 그대로) */
function fitAxis(src, dst) {
  const n = src.length;
  if (!n) return { a: 1, b: 0 };
  const ms = src.reduce((s, v) => s + v, 0) / n;
  const md = dst.reduce((s, v) => s + v, 0) / n;
  const varS = src.reduce((s, v) => s + (v - ms) ** 2, 0) / n;
  if (n < 3 || varS < 0.01) return { a: 1, b: md - ms };
  const cov = src.reduce((s, v, i) => s + (v - ms) * (dst[i] - md), 0) / n;
  const a = cov / varS;
  return { a, b: md - a * ms };
}

function overlap(a, b) {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.w * a.h + b.w * b.h - inter);
}

const r4 = (v) => Math.round(v * 10000) / 10000;

/**
 * 원본 지문과 결과에서 다시 찾은 것을 견준다.
 *
 *   벽 모서리(찾은 것)로 전체 이동 · 배율을 맞춘다 — 결과 그림이 비율에 맞춰 조금 잘리는 것은 구조 변화가 아니다.
 *   모서리가 모자라면 맞추지 않고 그대로 견준다 (fit.basis 'identity').
 *   원본에서 다 보이던(visible) 창 · 문만 옮겨짐 · 크기를 본다. 잘린(clipped) 것은 사라졌는지만, 가린(occluded) 것은 보지 않는다.
 *   가구에 가렸다는 답(hidden_by_furniture)은 불통과(covered) — 2026-12-02 대표님: 창문은 외곽선을 기준으로 피해서 그린다.
 *   고객이 가려 달라고 한 창(o.cover)은 자리 · 크기를 보지 않는다: 가려졌거나 사라졌으면 알림 covered_ok, 그대로 보이면 알림 cover_missed.
 *   결과에만 있는 창 · 문(extra)은 알림 added_opening, 사라졌다는 벽 모서리는 알림 corner_missing — 개수 어긋남은 기록만 (v3).
 *   결과에만 있는 창 · 문이 원본의 어느 창 · 문과 겹치면 같은 것을 다시 센 것으로 보고 넘긴다.
 *
 * @param {object|null} orig parseFingerprint 결과
 * @param {object|null} found parseStructureCheck 결과
 * @param {{move?:number,size?:number,wall?:number,frame?:number}} [tol]
 * @param {{srcAspect?:number, outAspect?:number}} [ctx] 원본 · 결과 그림의 가로/세로 비 — 그림 모델은 정해진 비율로만 그려
 *   결과가 조금 잘리거나 늘어난다. 그 비율 차이로 설명되는 만큼은 frame_shift 로 치지 않는다 (없으면 같은 비율로 본다)
 * @returns {{v:number, verdict:'pass'|'fail'|'unchecked', reason?:string, issues:object[], warns:object[], fit:object, checked:object, tol:object}}
 */
export function compareStructure(orig, found, tol = {}, ctx = {}) {
  const T = { ...STRUCTURE_TOL, ...Object.fromEntries(Object.entries(tol || {}).filter(([k, v]) => k in STRUCTURE_TOL && Number(v) > 0)) };
  const out = (verdict, extra = {}) => ({
    v: STRUCTURE_VERSION,
    verdict,
    issues: [],
    warns: [],
    fit: { basis: 'identity', sx: 1, sy: 1, tx: 0, ty: 0, n: 0 },
    checked: { openings: 0, corners: 0 },
    tol: T,
    ...extra,
  });
  if (!orig || !Array.isArray(orig.openings) || !Array.isArray(orig.corners)) return out('unchecked', { reason: 'no_fingerprint' });
  if (!found || !found.openings || !found.corners) return out('unchecked', { reason: 'no_check' });
  const watch = orig.openings.filter((o) => o.flag !== 'occluded');
  if (!watch.length && !orig.corners.length) return out('unchecked', { reason: 'no_landmarks' });

  // 1) 벽 모서리로 전체 이동 · 배율 맞추기
  const sx = [];
  const dx = [];
  const sy = [];
  const dy = [];
  const anchors = [];
  for (const c of orig.corners) {
    const f = found.corners[c.id];
    if (!f || f.status !== 'found' || !f.top) continue;
    const pairs = [[c.top, f.top]];
    if (c.bottom && f.bottom) pairs.push([c.bottom, f.bottom]);
    for (const [a, b] of pairs) {
      sx.push(a.x);
      dx.push(b.x);
      sy.push(a.y);
      dy.push(b.y);
    }
    anchors.push({ id: c.id, pairs });
  }
  const useFit = sx.length >= 2;
  const fx = useFit ? fitAxis(sx, dx) : { a: 1, b: 0 };
  const fy = useFit ? fitAxis(sy, dy) : { a: 1, b: 0 };
  const map = (p) => ({ x: fx.a * p.x + fx.b, y: fy.a * p.y + fy.b });
  const fit = { basis: useFit ? 'corners' : 'identity', sx: r4(fx.a), sy: r4(fy.a), tx: r4(fx.b), ty: r4(fy.b), n: sx.length };

  const issues = [];
  const warns = [];
  // 비율 차이로 설명되는 배율 · 이동은 봐준다: 가로/세로 비가 r 배 달라지면 한 축이 최대 r 배 늘고 그 절반만큼 밀린다
  const ar = Number(ctx && ctx.srcAspect) > 0 && Number(ctx.outAspect) > 0 ? Math.abs(Math.log(ctx.outAspect / ctx.srcAspect)) : 0;
  const slack = Math.expm1(ar);
  const scaleTol = T.frame + slack;
  const shiftTol = T.frame + slack / 2;
  if (Math.abs(fx.a - 1) > scaleTol || Math.abs(fy.a - 1) > scaleTol || Math.abs(fx.b) > shiftTol || Math.abs(fy.b) > shiftTol) {
    issues.push({ code: 'frame_shift', sx: fit.sx, sy: fit.sy, tx: fit.tx, ty: fit.ty });
  }

  // 2) 벽 모서리 — 맞춘 뒤에도 어긋나는가
  let cornersChecked = 0;
  for (const c of orig.corners) {
    const f = found.corners[c.id];
    if (!f) continue; // 답 없음 — 판정에 넣지 않는다
    if (f.status === 'hidden_by_furniture') continue;
    if (f.status === 'missing') {
      // 개수 어긋남 — 기록만 (0회차 흔들림)
      warns.push({ code: 'corner_missing', id: c.id });
      continue;
    }
    cornersChecked += 1;
    const a = anchors.find((x) => x.id === c.id);
    const d = Math.max(...a.pairs.map(([p, q]) => Math.hypot(map(p).x - q.x, map(p).y - q.y)));
    if (d > T.wall) issues.push({ code: 'wall_moved', id: c.id, d: r4(d) });
  }

  // 3) 창 · 문
  let openingsChecked = 0;
  const expected = [];
  for (const o of orig.openings) {
    const eb = boxOf(o.quad.map(map));
    expected.push(eb);
    if (o.flag === 'occluded') continue;
    const f = found.openings[o.id];
    if (!f) continue; // 답 없음
    openingsChecked += 1;
    if (o.cover) {
      // 고객이 가려 달라고 한 창 — 가려졌으면 된 것이다. 그대로 보이면 요청대로 되지 않았다는 알림만 (불통과로 치지 않는다)
      warns.push({ code: f.status === 'found' ? 'cover_missed' : 'covered_ok', id: o.id, kind: o.kind, wall: o.wall });
      continue;
    }
    if (f.status === 'missing') {
      issues.push({ code: 'removed', id: o.id, kind: o.kind });
      continue;
    }
    if (f.status === 'hidden_by_furniture') {
      issues.push({ code: 'covered', id: o.id, kind: o.kind, wall: o.wall });
      continue;
    }
    if (o.flag !== 'visible') continue; // 잘린 것은 사라졌는지만
    const fb = boxOf(f.quad);
    const d = Math.hypot(eb.cx - fb.cx, eb.cy - fb.cy);
    if (d > T.move) {
      issues.push({ code: 'moved', id: o.id, kind: o.kind, d: r4(d) });
      continue;
    }
    const rw = Math.abs(Math.log(fb.w / eb.w));
    const rh = Math.abs(Math.log(fb.h / eb.h));
    if (rw > T.size || rh > T.size) issues.push({ code: 'resized', id: o.id, kind: o.kind, w: r4(fb.w / eb.w), h: r4(fb.h / eb.h) });
  }

  // 4) 결과에만 있는 창 · 문
  for (const e of found.extra || []) {
    const b = boxOf(e.quad);
    if (expected.some((x) => overlap(x, b) > 0.2)) continue; // 원본에 있던 것을 다시 센 것
    warns.push({ code: 'added_opening', kind: e.kind, at: [r4(b.cx), r4(b.cy)] }); // 개수 어긋남 — 기록만
  }

  const checked = { openings: openingsChecked, corners: cornersChecked };
  // 견줄 것을 하나도 못 받았으면 통과가 아니라 「확인 못 함」
  if (!openingsChecked && !cornersChecked && !issues.length) return out('unchecked', { reason: 'no_answers', fit, checked });
  return { v: STRUCTURE_VERSION, verdict: issues.length ? 'fail' : 'pass', issues, warns, fit, checked, tol: T };
}

/**
 * 같은 사진을 두 번 읽은 지문의 흔들림 (관문 0회차). id 는 읽을 때마다 달라질 수 있어 종류가 같은 것끼리 가장 가까운 것을 짝짓는다.
 * @returns {{pairs:{kind:string, d:number, w:number, h:number}[], cornerD:number[], unmatched:number}}
 *   d = 중심 거리, w · h = 폭 · 높이 비의 자연로그 절댓값, cornerD = 모서리 윗점 거리, unmatched = 한쪽에만 있는 창 · 문 수
 */
export function readSpread(a, b) {
  const res = { pairs: [], cornerD: [], unmatched: 0 };
  if (!a || !b) return res;
  const rest = b.openings.map((o) => ({ o, box: boxOf(o.quad), used: false }));
  for (const o of a.openings) {
    const ab = boxOf(o.quad);
    let best = null;
    for (const r of rest) {
      if (r.used || r.o.kind !== o.kind) continue;
      const d = Math.hypot(ab.cx - r.box.cx, ab.cy - r.box.cy);
      if (!best || d < best.d) best = { r, d };
    }
    // 반 뼘(그림의 15 %)보다 멀면 같은 것이 아니다
    if (!best || best.d > 0.15) {
      res.unmatched += 1;
      continue;
    }
    best.r.used = true;
    res.pairs.push({ kind: o.kind, d: r4(best.d), w: r4(Math.abs(Math.log(best.r.box.w / ab.w))), h: r4(Math.abs(Math.log(best.r.box.h / ab.h))) });
  }
  res.unmatched += rest.filter((r) => !r.used).length;
  const tops = b.corners.map((c) => ({ c, used: false }));
  for (const c of a.corners) {
    let best = null;
    for (const t of tops) {
      if (t.used) continue;
      const d = Math.hypot(c.top.x - t.c.top.x, c.top.y - t.c.top.y);
      if (!best || d < best.d) best = { t, d };
    }
    if (!best || best.d > 0.15) continue;
    best.t.used = true;
    res.cornerD.push(r4(best.d));
  }
  return res;
}

/** 지문 한 요소를 지시문 · 검수 질의에 쓸 한 줄로 — 「w1: window on the right wall, about 62–78 % across, 20–55 % down」 */
export function describeOpening(o) {
  const b = boxOf(o.quad);
  const pct = (v) => Math.max(0, Math.min(100, Math.round(v * 100)));
  const wall = o.wall === 'target' ? 'on the main wall' : o.wall === 'other' ? '' : `on the ${o.wall} wall`;
  return `${o.id}: ${o.kind}${wall ? ` ${wall}` : ''}${o.label ? ` (${o.label})` : ''}, about ${pct(b.x0)}–${pct(b.x1)} % across and ${pct(b.y0)}–${pct(b.y1)} % down the frame`;
}

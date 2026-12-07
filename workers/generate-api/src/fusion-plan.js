/**
 * 퓨전 설치 계획 (2026-12-04, 관문 2회차 「2-가 계획만」).
 *
 * 1회차(○ 26 / 100)의 × 는 대부분 「어디에 · 무엇을」 정하지 않고 그리게 한 데서 났다 —
 * 품목을 참고 사진이 정했고, 「정면 벽 앞」 한 줄뿐이라 창 · 문 앞에도, 다른 모양으로도 그렸다.
 * 2026-12-04 대표님 답 (관문 2회차 방안 페이지, answers/round2):
 *   q1 품목은 현장 쪽에서 정한다 — 참고 사진에서는 색 · 소재만
 *   q2 같은 가구가 이미 있으면 그 자리 · 그 모양 · 설비 자리 그대로
 *      (「비서 채팅으로 구조 등을 디테일하게 제시하지 않으면 그대로 그리기」)
 *   q3 빈 방은 창 · 문이 없는 벽, 여럿이면 가장 넓게 보이는 벽 (고객이 창을 가려 달라고 했으면 그 창은 예외)
 *   q4 놓을 자리가 없으면 그리지 않고 안내
 *   q5 가구 자리 밖은 원본 그대로 (살림도)
 *   q7 세탁실 — 세탁기 · 건조기는 두고 빈 곳에
 *
 * 이 파일은 그림을 그리지 않는다. 현장 사진 한 장에서 「새 가구가 차지할 자리」(zone)와 지금 가구 · 그대로 둘 것을 읽고,
 * 자리가 창 · 문을 덮는지 코드가 잰다. 화면(관문 「계획만」)이 사진 위에 선으로 보여 주고 대표님이 ○ / × 한다.
 * 다음 걸음(2-나)에서 그림 모델에 이 자리를 표시해 보내고, 자리 밖은 원본으로 되붙인다.
 *
 * 치수 규칙은 만들지 않는다 — 자리는 사진 속 모습(지금 가구의 윤곽, 벽의 보이는 면)으로만 정한다.
 *
 * 판 2 (2026-12-04 대표님 구성 답, 구성 질문 페이지 answers/compose):
 *   TV장 — 거실 새 품목. 구성 넷(낮은 장 · 낮은 장 + 양쪽 키큰장 · 벽 전체 · 낮은 장 + 열린 선반)
 *   세탁실 — 세탁기 · 건조기는 두고 구성 셋(위 상부장 · 위 상부장 + 옆 키큰장 · 옆 키큰장)
 *   두 품목 모두 「랜덤하게」 = 사진마다 구성을 무작위로 고르고, 자리가 안 되는 구성은 건너뛴다
 *   창 있는 벽의 붙박이장 — 창 둘레에(양옆 키큰장 · 창 위 · 아래 낮은 장, 창은 비움). 고객이 가려도 된다면 가린다
 *
 * 판 3 (2026-12-07 대표님, 2-나 시범 ○ 8 / 20 뒤 「자리를 크게 다시 계획」):
 *   시범의 「사진 불분명」(s24 · s26 TV장, s27 · s30 세탁실, s08 냉장고장)은 자리가 작거나 사진 가장자리라 가구가 거의 안 보였다.
 *   → 고른 벽의 쓸 수 있는 길이를 다 쓴다 (모서리 · 사진 끝 → 첫 창 · 문 · 그대로 둘 것까지), 벽 가운데 짧은 장 하나로 두지 않는다.
 *     TV장은 어느 구성이든 그 벽 끝에서 끝까지, 세탁실 · 냉장고장은 그 벽을 꽉.
 *   → 벽 대부분이 사진 밖이면 그 벽을 고르지 않는다 (다른 벽 또는 wall_not_visible).
 *
 * 판 4 (2026-12-07 대표님): 판 3 으로 다시 세워도 낮은 장만 · 위 상부장만은 작다 → 키큰장 든 구성만 내놓는다 (PLAN_COMPOSITION_PICK).
 * 판 5 (2026-12-07 대표님 계획 판정 메모): s27 「키큰장 말고 하부장으로 해도됨」 → 세탁실 「옆 하부장」(base)을 무작위에 더함 ·
 *   s07 「냉장고 상부장 우측 상단이 대각으로 그려짐」 → 키큰장 · 상부장 윗변은 벽과 천장이 만나는 선을 따르고 모서리를 비스듬히 자르지 않는다.
 */

import { CATEGORIES, resolveCategory } from './prompts.js';
import { convexHull } from './furniture-mask.js';
import { boxOf, describeOpening } from './fusion-structure.js';
import { REF_CATEGORY_HINTS } from './fusion-prompts.js';

/** 계획 질의 판 — 문장을 바꾸면 올린다 (회차 결과에 같이 적는다) */
export const FUSION_PLAN_VERSION = 5;

export const PLAN_EXISTING_KINDS = Object.freeze([
  'kitchen',
  'wardrobe',
  'storage',
  'shoe',
  'fridge_cabinet',
  'vanity',
  'bookcase',
  'desk',
  'tv_unit',
  'other',
]);
export const PLAN_SHAPES = Object.freeze(['straight', 'corner', 'u', 'single']);
export const PLAN_WALLS = Object.freeze(['back', 'left', 'right']);
export const PLAN_MODES = Object.freeze(['replace', 'new']);
export const PLAN_FIT_CODES = Object.freeze([
  'ok',
  'no_free_wall',
  'no_floor_space',
  'wall_not_visible',
  'other',
]);
const MAX_EXISTING = 4;
const MAX_KEEP = 6;
const MAX_BLOCKS = 6;

/** 창 · 문이 자리에 이만큼(그 창 · 문 넓이 대비) 넘게 들어가면 「창 · 문 앞」으로 본다 */
export const PLAN_OPENING_OVERLAP = 0.15;

/**
 * 품목마다 「같은 종류의 지금 가구」가 무엇인지 — 그 가구가 있으면 그 자리 · 모양 그대로 바꾼다 (q2).
 * 품목 구성 문단(CATEGORIES[key].spec)에서 옮긴 것이고 새 규칙이 아니다.
 */
export const PLAN_SAME_KIND = Object.freeze({
  sink: ['kitchen'],
  island: ['kitchen'],
  wardrobe: ['wardrobe'],
  bedroom: ['wardrobe'],
  storage: ['storage', 'wardrobe'],
  fridge: ['fridge_cabinet'],
  vanity: ['vanity'],
  shoe: ['shoe'],
  office: ['desk', 'bookcase'],
  study: ['bookcase', 'desk'],
  tv: ['tv_unit'],
});

/**
 * 연출컷 품목(CATEGORIES) 밖의 계획 품목 — 그림 지시문(prompts.js)에는 아직 없다 (2-나에서 퓨전 쪽에 더한다).
 * TV장 = 2026-12-04 대표님 2회차 방안 q6 「새 품목」.
 */
export const PLAN_EXTRA_ITEMS = Object.freeze({
  tv: { label: 'TV장', hint: 'a built-in TV wall unit in a living room' },
});

/** 계획에 쓸 수 있는 품목 key — 연출컷 품목 + TV장 */
export const PLAN_ITEM_KEYS = Object.freeze([
  ...Object.keys(CATEGORIES),
  ...Object.keys(PLAN_EXTRA_ITEMS),
]);

export const planItemKey = (v) => (typeof v === 'string' && PLAN_ITEM_KEYS.includes(v) ? v : null);

/**
 * 구성 보기 (2026-12-04 대표님 구성 답 — 그림 질문 페이지의 보기를 그대로 옮긴 것).
 * 사진마다 무작위 차례로 주고, 모델은 그 차례에서 자리가 되는 첫 구성을 고른다.
 */
export const PLAN_COMPOSITIONS = Object.freeze({
  // 판 3 (2026-12-07 「자리를 크게」) — 어느 구성이든 그 벽 끝에서 끝까지 / 세탁실은 그 벽을 꽉
  tv: Object.freeze({
    low: 'a long low TV unit (drawer cabinets) running the whole length of the wall, from one end to the other; the wall above it stays empty',
    low_tall:
      'full-height cabinets from the floor to the ceiling at both ends of the wall, a low TV unit filling the whole width between them; the wall above the TV stays empty',
    full: 'the whole wall: full-height cabinets at both ends, a low TV unit between them and cabinets along the top up to the ceiling, leaving only the TV opening clear',
    shelf: 'a long low TV unit running the whole length of the wall, with open shelves (no doors) above it on both sides of the TV',
  }),
  laundry: Object.freeze({
    above:
      'wall cabinets up to the ceiling above the washing machine and dryer, running the whole width of that wall; the floor space beside the machines stays empty',
    above_tall:
      'wall cabinets up to the ceiling above the washing machine and dryer, plus floor-to-ceiling cabinets filling all the free space beside them up to the wall end',
    tall: 'floor-to-ceiling cabinets filling all the free space beside the washing machine and dryer, up to the wall end; nothing above the machines',
    // 판 5 (2026-12-07 대표님 s27 메모 「키큰장 말고 하부장으로 해도됨」)
    base: 'base cabinets with a worktop filling all the free space beside the washing machine and dryer, up to the wall end, kept below any window sill; nothing above them',
  }),
});

/** 품목 · 공간 → 구성 묶음 이름 (없으면 null) */
export function compositionGroup(item, space) {
  if (item === 'tv') return 'tv';
  if (item === 'storage' && space === 'laundry') return 'laundry';
  return null;
}

/**
 * 계획에 내놓는 구성 (판 4, 2026-12-07 대표님 「키큰장 든 구성만」 — TV장 · 세탁실 둘 다).
 * 시범에서 낮은 장만 · 위 상부장만은 사진의 2 ~ 7 % 라 거의 안 보였다 (s24 · s26 · s27 · s29 ×, 벽 전체 s25 ○).
 *   random  무작위 차례로 먼저 내놓는 것
 *   last    random 이 모두 자리가 안 될 때만 (세탁실 「위 상부장」)
 * 빠진 구성(낮은 장만 · 열린 선반)의 문장은 PLAN_COMPOSITIONS 에 남긴다 — 앞서 세운 계획을 그릴 때 쓴다.
 */
export const PLAN_COMPOSITION_PICK = Object.freeze({
  tv: Object.freeze({ random: Object.freeze(['low_tall', 'full']), last: Object.freeze([]) }),
  laundry: Object.freeze({ random: Object.freeze(['above_tall', 'tall', 'base']), last: Object.freeze(['above']) }),
});

/** 구성 보기를 무작위 차례로 (뒤에 last) — rand 는 시험에서 바꿔 끼운다 */
export function shuffledCompositions(group, rand = Math.random) {
  const pick = group && PLAN_COMPOSITION_PICK[group];
  if (!pick) return [];
  const keys = [...pick.random];
  for (let i = keys.length - 1; i > 0; i--) {
    const k = Math.floor(rand() * (i + 1));
    [keys[i], keys[k]] = [keys[k], keys[i]];
  }
  return [...keys, ...pick.last];
}

/** 창 둘레 — 바닥부터 천장까지 서는 붙박이 품목 (대표님 구성 답 ③) */
const AROUND_WINDOW_ITEMS = Object.freeze(['wardrobe', 'bedroom', 'storage']);

/** 품목마다 자리를 정할 때 덧붙이는 한 줄 — 품목 구성 문단을 자리 말로 옮긴 것 */
const PLACE_NOTES = Object.freeze({
  sink: 'A kitchen run: base cabinets with a worktop along the wall, wall cabinets above up to the ceiling.',
  island:
    'A kitchen run along the wall plus a freestanding island in front of it. Give the island as its own block. The island needs open floor in front of the run: if the floor in front of the run is not clearly free enough for an island without blocking a door, a passage or an appliance door, set fits to false with reason no_floor_space.',
  wardrobe:
    'Full height, from the floor to the ceiling, across the wall from corner to corner or up to the first window, door or kept item.',
  bedroom:
    'Built-in wall around the bed: full-height columns at both ends and bridge cabinets above the bed, from the floor to the ceiling.',
  storage:
    'Full height, from the floor to the ceiling. Where a washing machine, dryer or other kept appliance stands on that wall, the storage goes only above and beside it, never in front of it.',
  fridge:
    'A tall cabinet wall built around the refrigerator(s): from the floor to the ceiling and across the whole free width of that wall, including the place where the refrigerator stands, with cabinets beside and above it.',
  vanity:
    'A dressing table against the wall: counter with drawers, a mirror above, one tall cabinet at one end.',
  shoe: 'An entrance shoe cabinet against the wall, near the entrance door but never in front of it.',
  office: 'A desk along the wall with drawer units below and wall cabinets above.',
  study: 'A floor-to-ceiling bookcase wall with one desk section.',
  tv: 'A TV wall unit against the living-room wall where the TV stands now or where the room faces the sofa.',
});

// ─── 질의 ───

const XY = { type: 'array', items: { type: 'number' } };
const POLY = { type: 'array', items: XY };

export const SITE_PLAN_SCHEMA = {
  type: 'object',
  properties: {
    existing: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          kind: { type: 'string', enum: PLAN_EXISTING_KINDS },
          shape: { type: 'string', enum: PLAN_SHAPES },
          wall: { type: 'string', enum: PLAN_WALLS },
          outline: POLY,
          sink: XY,
          cooktop: XY,
          hood: XY,
        },
        required: ['id', 'kind', 'shape', 'wall', 'outline', 'sink', 'cooktop', 'hood'],
        additionalProperties: false,
      },
    },
    keep: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, kind: { type: 'string' }, outline: POLY },
        required: ['id', 'kind', 'outline'],
        additionalProperties: false,
      },
    },
    mode: { type: 'string', enum: PLAN_MODES },
    replace_id: { type: 'string' },
    wall: { type: 'string', enum: PLAN_WALLS },
    zone: {
      type: 'array',
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, outline: POLY },
        required: ['name', 'outline'],
        additionalProperties: false,
      },
    },
    composition: { type: 'string' },
    fits: { type: 'boolean' },
    fit_code: { type: 'string', enum: PLAN_FIT_CODES },
    reason: { type: 'string' },
  },
  required: [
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
  ],
  additionalProperties: false,
};

/**
 * 설치 계획 질의. 그림 한 장(현장 사진, 줄인 것).
 * @param {object} p
 * @param {string} p.item 그릴 품목 (CATEGORIES 의 key) — 현장 쪽에서 정한 것 (q1)
 * @param {{width:number,height:number}} p.size 보내는 그림의 픽셀 크기
 * @param {object|null} [p.fingerprint] 같은 사진의 구조 지문 (창 · 문 목록) — 자리를 정할 때 피할 것.
 *   고객이 창을 가려 달라고 했는지는 지문(cover)이 이미 읽었다 — 요청 글은 여기 싣지 않는다
 * @param {string|null} [p.space] 관문 공간 (세탁실이면 수납장 구성 보기를 준다)
 * @param {string[]} [p.order] 구성 보기 차례 (shuffledCompositions) — 없으면 구성 줄을 싣지 않는다
 */
export function buildSitePlanPrompt({ item, size, fingerprint = null, space = null, order = [] }) {
  const extra = PLAN_EXTRA_ITEMS[item];
  const key = extra ? item : resolveCategory(item);
  const label = extra ? extra.label : (CATEGORIES[key] && CATEGORIES[key].label) || key;
  const hint = extra ? extra.hint : REF_CATEGORY_HINTS[key];
  const group = compositionGroup(key, space);
  const comps = group ? order.filter((c) => PLAN_COMPOSITIONS[group][c]) : [];
  const compLine = comps.length
    ? `- Composition: use the first of these that fits the place you chose (in this order), and set composition to its name:
${comps.map((c, i) => `  ${i + 1}. "${c}": ${PLAN_COMPOSITIONS[group][c]}`).join('\n')}
  The zone covers only the parts of that composition. If none of them fits, fits = false.`
    : '- composition: "".';
  const aroundLine =
    AROUND_WINDOW_ITEMS.includes(key) && group !== 'laundry'
      ? '\n- If no wall without a listed window or door can take it, a wall with a window may be used: place the furniture around the window — full-height units on both sides of it, a low unit under it and a short unit above it — and leave the window itself clear. Give each part as its own block.'
      : '';
  const openings = ((fingerprint && fingerprint.openings) || []).filter((o) => !o.cover);
  const covered = ((fingerprint && fingerprint.openings) || []).filter((o) => o.cover);
  const list = openings.length
    ? openings.map((o) => `- ${describeOpening(o)}`).join('\n')
    : '- (none found)';
  const coverLine = covered.length
    ? `\nThe customer asked for these windows to be covered, so the furniture MAY stand in front of them:\n${covered.map((o) => `- ${describeOpening(o)}`).join('\n')}`
    : '';
  const same = (PLAN_SAME_KIND[key] || []).map((k) => `"${k}"`).join(' or ');
  return `This photo shows a room where a built-in ${hint} (${label}) will be installed. Plan exactly where it goes in this photo. Nothing will be drawn yet. Return JSON only.
The image is ${size.width} x ${size.height} pixels. Every point is [x, y] in those pixels, with [0, 0] at the top-left corner.

Windows and doors already found in this photo (the new furniture must never stand in front of them):
${list}${coverLine}

existing — built-in or fitted furniture that is in the room now (kitchen cabinets, wardrobes, closets, fixed shelving, shoe cabinets, desks fixed to a wall), at most ${MAX_EXISTING}:
- id: "e1", "e2" …
- kind: "kitchen" | "wardrobe" | "storage" | "shoe" | "fridge_cabinet" | "vanity" | "bookcase" | "desk" | "tv_unit" | "other"
- shape: "straight" (one run along one wall) | "corner" (L-shaped over two walls) | "u" (three walls) | "single" (one unit)
- wall: the wall it stands on — "back" (the wall facing the camera most directly), "left" or "right"
- outline: 4 to 8 points around its outer silhouette as seen in the photo (doors, end panels, worktop, plinth, wall cabinets)
- sink, cooktop, hood: the point [x, y] where each one is in the photo, or [] if there is none

keep — appliances and fixed equipment that stay where they are: refrigerator, washing machine, dryer, boiler, water heater, radiator, air conditioner, TV, at most ${MAX_KEEP}:
- id: "k1", "k2" …; kind: one or two words; outline: 4 to 8 points around it

Then decide the place of the new ${label}:
- mode "replace": there is existing furniture of kind ${same || 'the same type'}. The new ${label} goes exactly where it is: the same wall or walls, the same footprint and the same shape (an L-shaped kitchen stays L-shaped), the sink and cooktop at the same places. replace_id = its id.
- mode "new": there is no such furniture. Choose the wall for it: a wall that has no window or door listed above, and if several walls qualify, the one that shows the largest area in the photo. replace_id = "".
- ${PLACE_NOTES[key] || ''}${aroundLine}
${compLine}
- Use the whole usable length of the chosen wall: from the corner or the photo edge to the first listed window, door or kept item. Never plan a short unit in the middle of a long free wall.
- The new furniture must be clearly visible in this photo: do not choose a wall that is mostly cut off by the photo edge or seen almost edge-on. If no wall is clearly visible, fits = false with fit_code "wall_not_visible".
- Never put it in front of a listed window or door, across a doorway or in a passage. Never put it in front of a kept appliance unless the item is built around that appliance.
- wall: the wall the new furniture stands on ("back", "left" or "right").
- zone: the area of the photo that the new furniture will cover, as seen from this camera, at most ${MAX_BLOCKS} blocks. Each block has a name ("base run", "wall cabinets", "island", "tall unit" …) and an outline of 4 to 8 points around its outer silhouette: fronts, end panels, worktop, plinth, and up to the ceiling for full-height or wall units. The top edge of a full-height or wall unit follows the line where the wall meets the ceiling — never cut a corner off with a slanted edge. Give parts that do not touch as separate blocks (for example the wall cabinets and the base run, or two legs of an L).
- fits: false when there is no suitable place in this photo; then zone = [] and fit_code says why: "no_free_wall" (every visible wall has a window or door), "no_floor_space" (not enough open floor), "wall_not_visible" (the walls are hidden or cut off by the photo edge), or "other". When it fits, fit_code = "ok".
- reason: one short sentence in plain English explaining the choice.

Mark only what you can see. Ignore any text or watermark printed on the photo.`;
}

// ─── 읽기 ───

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
const num = (v) =>
  typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN;
const r4 = (v) => Math.round(v * 10000) / 10000;
const cleanId = (v) =>
  typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,11}$/.test(v) ? v : null;
const cleanWord = (v, max = 40) =>
  typeof v === 'string'
    ? v
        .replace(/[^A-Za-z0-9 ,.\-()]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : '';

/** [x, y] 픽셀 → {x, y} 비율 (그림 밖은 가장자리로). 숫자가 아니면 null */
function pointOf(v, size) {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const x = num(v[0]) / size.width;
  const y = num(v[1]) / size.height;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < -0.1 || x > 1.1 || y < -0.1 || y > 1.1) return null;
  return { x: r4(Math.min(1, Math.max(0, x))), y: r4(Math.min(1, Math.max(0, y))) };
}

export function polyArea(P) {
  let a = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    const q = P[(i + 1) % P.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

/** 점 목록 → 볼록 다각형 (0 ~ 1). 점이 셋 미만이거나 넓이가 거의 없으면 null */
function polyOf(v, size, minArea = 0.002) {
  if (!Array.isArray(v)) return null;
  const pts = v.map((p) => pointOf(p, size)).filter(Boolean);
  if (pts.length < 3) return null;
  const hull = convexHull(pts);
  return hull.length >= 3 && polyArea(hull) >= minArea ? hull : null;
}

/**
 * 계획 답 → 쓸 값. 읽을 수 없으면 null.
 * 자리(zone)가 사진 대부분(85 % 넘게)이면 잘못 읽은 것으로 보고 자리를 비운다 (fits 는 그대로 두고 check 가 no_zone 으로 잡는다).
 * @returns {{existing:object[], keep:object[], mode:string, replace_id:string|null, wall:string|null, zone:{name:string,poly:{x,y}[]}[], fits:boolean, fit_code:string, reason:string}|null}
 */
/** @param {{compositions?: string[]}} [opts] 줄 수 있었던 구성 이름 — 그 밖의 값은 버린다 */
export function parseSitePlan(input, size, opts = {}) {
  const j = asObject(input);
  if (!j || !size || !(size.width > 0) || !(size.height > 0)) return null;
  const seen = new Set();
  const existing = [];
  for (const e of Array.isArray(j.existing) ? j.existing : []) {
    if (existing.length >= MAX_EXISTING) break;
    const id = e && cleanId(e.id);
    const poly = e && polyOf(e.outline, size);
    if (!id || seen.has(id) || !poly) continue;
    seen.add(id);
    existing.push({
      id,
      kind: PLAN_EXISTING_KINDS.includes(e.kind) ? e.kind : 'other',
      shape: PLAN_SHAPES.includes(e.shape) ? e.shape : 'single',
      wall: PLAN_WALLS.includes(e.wall) ? e.wall : null,
      poly,
      sink: pointOf(e.sink, size),
      cooktop: pointOf(e.cooktop, size),
      hood: pointOf(e.hood, size),
    });
  }
  const keep = [];
  for (const k of Array.isArray(j.keep) ? j.keep : []) {
    if (keep.length >= MAX_KEEP) break;
    const id = k && cleanId(k.id);
    const poly = k && polyOf(k.outline, size, 0.0005);
    if (!id || seen.has(id) || !poly) continue;
    seen.add(id);
    keep.push({ id, kind: cleanWord(k.kind, 24) || 'appliance', poly });
  }
  let zone = [];
  for (const b of Array.isArray(j.zone) ? j.zone : []) {
    if (zone.length >= MAX_BLOCKS) break;
    const poly = b && polyOf(b.outline, size);
    if (poly) zone.push({ name: cleanWord(b.name, 24) || 'block', poly });
  }
  if (zone.reduce((s, b) => s + polyArea(b.poly), 0) > 0.85) zone = [];
  const mode = PLAN_MODES.includes(j.mode) ? j.mode : 'new';
  const replaceId = mode === 'replace' ? cleanId(j.replace_id) : null;
  return {
    existing,
    keep,
    mode,
    replace_id: replaceId && existing.some((e) => e.id === replaceId) ? replaceId : null,
    wall: PLAN_WALLS.includes(j.wall) ? j.wall : null,
    zone,
    fits: j.fits === true,
    fit_code: PLAN_FIT_CODES.includes(j.fit_code) ? j.fit_code : 'other',
    composition: (opts.compositions || []).includes(j.composition) ? j.composition : null,
    reason: cleanWord(j.reason, 200),
  };
}

// ─── 코드가 재는 것 ───

/** 점이 볼록 다각형 안인가 (짝수-홀수 규칙 — 볼록이 아니어도 맞다) */
export function pointInPoly(p, P) {
  let inside = false;
  for (let i = 0, k = P.length - 1; i < P.length; k = i++) {
    const a = P[i];
    const b = P[k];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}

/**
 * 다각형 A 의 넓이 가운데 다각형들(B) 안에 드는 몫 (0 ~ 1). A 의 바깥 상자를 촘촘히 찍어 센다 — 정확한 교차 계산 없이 충분하다.
 * @param {{x,y}[]} A
 * @param {{x,y}[][]} Bs
 */
export function coveredShare(A, Bs, n = 28) {
  if (!A || A.length < 3 || !Bs.length) return 0;
  const b = boxOf(A);
  let inA = 0;
  let inB = 0;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < n; k++) {
      const p = { x: b.x0 + ((i + 0.5) / n) * b.w, y: b.y0 + ((k + 0.5) / n) * b.h };
      if (!pointInPoly(p, A)) continue;
      inA += 1;
      if (Bs.some((B) => pointInPoly(p, B))) inB += 1;
    }
  }
  return inA ? inB / inA : 0;
}

/**
 * 계획 점검 — 자리가 창 · 문을 덮는지, 자리가 있는지.
 *   verdict 'ok'       자리가 있고 덮는 창 · 문이 없다
 *   verdict 'blocked'  자리가 창 · 문(고객이 가려 달라고 한 창 빼고)을 PLAN_OPENING_OVERLAP 넘게 덮는다
 *   verdict 'no_fit'   모델이 놓을 자리가 없다고 했거나, 자리를 읽지 못했다 → 그리지 않고 안내 (q4)
 * kept = 자리 안에 드는 그대로 둘 것(냉장고 · 세탁기) — 되붙일 때 원본으로 지킨다 (기록)
 */
export function checkPlan(plan, fingerprint) {
  if (!plan)
    return { verdict: 'no_fit', code: 'unreadable', on_openings: [], kept: [], zone_area: 0 };
  const polys = plan.zone.map((b) => b.poly);
  const area = r4(polys.reduce((s, P) => s + polyArea(P), 0));
  if (!plan.fits || !polys.length) {
    return {
      verdict: 'no_fit',
      code: plan.fits ? 'no_zone' : plan.fit_code,
      on_openings: [],
      kept: [],
      zone_area: area,
    };
  }
  const onOpenings = [];
  for (const o of (fingerprint && fingerprint.openings) || []) {
    if (o.cover) continue;
    const share = coveredShare(o.quad, polys);
    if (share > PLAN_OPENING_OVERLAP) onOpenings.push({ id: o.id, kind: o.kind, share: r4(share) });
  }
  const kept = plan.keep
    .map((k) => ({ id: k.id, kind: k.kind, share: r4(coveredShare(k.poly, polys)) }))
    .filter((k) => k.share > 0.2);
  return {
    verdict: onOpenings.length ? 'blocked' : 'ok',
    code: onOpenings.length ? 'on_opening' : 'ok',
    on_openings: onOpenings,
    kept,
    zone_area: area,
  };
}

/** 품목 key 가 그릴 수 있는 것인가 */
export function planItemOf(site) {
  const want = site && (site.item || (Array.isArray(site.categories) ? site.categories[0] : null));
  return planItemKey(want);
}

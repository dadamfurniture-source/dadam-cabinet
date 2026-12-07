/**
 * 퓨전 2-나 — 대표님이 ○ 를 준 설치 계획(fusion-plan.js)대로 그리기 (2026-12-07, 세간AI 공간 연출컷 계획 「관문」 2회차).
 *
 * 2회차 방안 답 (2026-12-04 대표님, answers/round2):
 *   q1 품목은 현장 쪽 — 참고 사진은 색 · 소재만 준다 (참고 사진이 품목을 정하던 1회차의 원인을 뺐다)
 *   q2 지금 가구가 있으면 같은 자리 · 같은 모양으로 바꾼다
 *   q5 가구 자리 밖은 원본 — 그림 모델이 사진 전체를 새로 그려도 자리 밖은 원본 픽셀로 되붙인다
 *   q6 TV장 · q7 세탁실 — 구성 보기(PLAN_COMPOSITIONS)를 사진마다 무작위로 고른 계획의 composition 을 그린다
 *   방안 「다시 그리기 1번 · 자동 검수는 기록만」 — 자동 구조 검수는 판정을 바꾸지 않고 기록만 남긴다
 * 2026-12-07 대표님 2-가 판정 ○ 30 / 30 (창 · 문을 덮는 계획 s04 · s06 · s19 도 ○) — 덮음 검사는 막지 않는다.
 *
 * 차례:
 *   1 읽기   방 크기(Gemini, 지금 연출컷과 같은 질의) — 구조 지문은 계획 때 읽은 것을, 참고 사진 색은 관문이 회차에 캐시한 것을 쓴다
 *   2 그리기 현장 사진 + 같은 사진에 자리를 자홍 선으로 그린 안내 그림 → Gemini
 *   3 맞추기 결과와 원본의 자리 밖을 견줘 어긋남(옮김 · 배율)을 찾고, 원본을 결과 틀에 맞춰 놓은 뒤
 *            자리 안만 결과로, 그대로 둘 것(세탁기 등)은 다시 원본으로 덮는다
 *   4 기록   구조 검수(Claude)는 기록만
 * 2 · 3안(색 바꿈)은 아직 그리지 않는다 — 시범 20장은 1안만 본다.
 *
 * 고객용 길에는 아직 없다 — 관문(fusion-gate.js startPairs)이 ○ 받은 계획이 있는 사진에만 options.plan 을 싣는다.
 *
 * 판 4 (2026-12-07 대표님, 2-나 시범 ○ 8 / 20 뒤 고칠 방향 답):
 *   ① 「사진 짤림」(s07 · s09 · s18 · s19) — 되붙이기가 자리 선을 넘은 가구를 선에서 잘랐다.
 *      → 자리 안 가구에서 이어져 바뀐 곳(천장 · 벽 끝까지)은 결과를 살린다. 창 · 문 · 그대로 둘 것은 계속 원본.
 *      사진 가장자리에 닿은 자리 선은 안내 그림에 그리지 않는다 (s09 왼쪽 끝 — 그림 모델이 따라 그린 선을 지우며 번졌다).
 *   ③ 「유리도어는 요청 사항에 있지 않으면 하지마」(s14 · s19, 참고 r07) — 고객 요청 글에 유리 · 거울이 없으면 막힌 도어만.
 *   ④ 「모자이크 표시는 하지마」(s02) — 원본의 가림 흐림 · 모자이크 자리를 읽어, 그 자리는 원본으로 되붙이지 않고 새로 그린다.
 */

import decodeJpeg from 'jpeg-js/lib/decoder.js';
import { aspectRatioOf, callGemini, imageDimensions, imageModel } from './gemini.js';
import { CATEGORIES, buildAnalysisPrompt, clampWall, cleanCustomerRequest, depthPhrase, parseAnalysis, resolveCategory } from './prompts.js';
import { buildQuote } from './quote.js';
import { COLLECTION_PLACE_LABEL } from './collection-post.js';
import { extOf, fetchObjectBase64, updateById, uploadObject } from './supabase.js';
import { callClaudeJson, claudeModel } from './claude.js';
import { b64ToBytes, bytesToB64, downscale, drawSegment, encodeJpeg, encodePng, prepareGuideCanvas } from './guide.js';
import { boxOf, describeOpening } from './fusion-structure.js';
import { FUSION_CLOSING_LINE, FUSION_HANDLES_LINE, REF_CATEGORY_HINTS, buildRefStylePrompt, parseRefStyle, refStyleSchema } from './fusion-prompts.js';
import { PLAN_COMPOSITIONS, PLAN_EXTRA_ITEMS, compositionGroup, pointInPoly, polyArea } from './fusion-plan.js';
import { convexHull } from './furniture-mask.js';
import { FusionRejected, canvasOf, checkStructure, structureModel } from './fusion.js';

/** 지시문 판 — 1회차 지시문(fusion-prompts.js 판 2)과 다른 갈래라 따로 센다 */
export const PLACE_PROMPT_VERSION = 4;
/** 그림 횟수 상한 — 처음 한 번 + 다시 한 번 (그림이 안 나왔거나 되붙이기를 못 했을 때만) */
export const PLACE_MAX_DRAWS = 2;
/** 다시 그리려면 잡 마감까지 남아 있어야 하는 시간 */
const PLACE_REDRAW_NEEDS_MS = 4 * 60_000;
const JOB_TIMEOUT_MS = 10 * 60_000;
const PLACE_TEMPERATURE = 0.2;
/** 되붙이기 — 자리 선 바깥으로 넓혀 받는 폭(그림 너비 비) · 섞는 폭. 장 윗몰딩 · 걸레받이가 선을 조금 넘는다 */
export const PLACE_ZONE_GROW = 0.02;
export const PLACE_ZONE_FEATHER = 0.01;
const PLACE_KEEP_GROW = 0.004;
const PLACE_KEEP_FEATHER = 0.004;
/**
 * ① 이어 받기 (판 4) — 자리 안에서 시작해 바뀐 곳을 따라 이어진 부분은 결과를 살린다.
 *   REACH  자리 상자에서 사방으로 이만큼(그림 비)까지만 — 천장 · 벽 끝까지 닿은 몰딩 · 장 윗면 · 끝판
 *   CHANGE 원본과 결과의 색 차(0~255, 작은 칸 평균)가 이만큼 넘으면 「바뀐 곳」
 *   MAX    이어 받은 넓이가 자리 넓이의 이 배를 넘으면 그림 모델이 사진 전체를 다시 그린 것으로 보고 이어 받지 않는다
 * 세 값은 시범 사진을 보고 둔 잠정값이다 (2-나 다시 시범에서 확인).
 */
export const PLACE_EXTEND_REACH = 0.2;
export const PLACE_EXTEND_CHANGE = 40;
export const PLACE_EXTEND_MAX = 1;
const EXTEND_GRID = 256;
/** ④ 가림 흐림 자리 — 되붙이기에서 결과를 쓰는 폭 */
const PLACE_BLUR_GROW = 0.006;
const PLACE_BLUR_FEATHER = 0.006;
const MAX_BLUR = 6;
/** ③ 고객 요청 글에 이 말이 있으면 유리 · 거울 도어를 막지 않는다 */
const GLASS_WORDS = /유리|거울|글라스|미러|glass|mirror/i;

const MAGENTA = [255, 0, 255];
/** 맞추기 — 옮긴 뒤 차이가 처음의 이만큼 아래로 떨어져야 옮긴다 (기록용 판단이 아니라 되붙이기를 망치지 않기 위한 문턱) */
const ALIGN_MIN_GAIN = 0.9;
const short = (e) => String((e && e.message) || e).slice(0, 160);
const r4 = (v) => Math.round(v * 10000) / 10000;
const pct = (v) => Math.max(0, Math.min(100, Math.round(v * 100)));

// ─── 1. 계획 → 잡 옵션 ───

const okPoly = (P) => Array.isArray(P) && P.length >= 3 && P.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));

/**
 * 회차 결과의 계획 한 건(result.plans[site_key]) → 잡에 실을 값. 자리가 없거나(no_fit) 계획이 없으면 null.
 * @param {object} entry   runPlan 이 적은 { item, plan, fingerprint, check }
 * @param {string|null} space 관문 공간
 */
export function planForJob(entry, space = null) {
  const plan = entry && entry.plan;
  if (!plan || !entry.item || !plan.fits) return null;
  if (entry.check && entry.check.verdict === 'no_fit') return null;
  const zone = (plan.zone || []).filter((b) => b && okPoly(b.poly)).map((b) => ({ name: String(b.name || 'block').slice(0, 24), poly: b.poly }));
  if (!zone.length) return null;
  const rep = plan.mode === 'replace' && plan.replace_id ? (plan.existing || []).find((e) => e.id === plan.replace_id) || null : null;
  return {
    item: entry.item,
    space: space || null,
    mode: rep ? 'replace' : 'new',
    wall: plan.wall || null,
    replace: rep ? { kind: rep.kind, shape: rep.shape, sink: rep.sink || null, cooktop: rep.cooktop || null, hood: rep.hood || null } : null,
    keep: (plan.keep || []).filter((k) => k && okPoly(k.poly)).map((k) => ({ kind: String(k.kind || 'appliance').slice(0, 24), poly: k.poly })),
    zone,
    composition: plan.composition || null,
    fingerprint: entry.fingerprint || null,
  };
}

// ─── 2. 지시문 ───

const SHAPE_WORDS = Object.freeze({
  straight: 'a straight run along one wall',
  corner: 'an L-shaped run around the corner',
  u: 'a U-shaped run on three walls',
  single: 'a single unit',
});
const KIND_WORDS = Object.freeze({
  kitchen: 'kitchen',
  wardrobe: 'wardrobe',
  storage: 'storage cabinet',
  shoe: 'shoe cabinet',
  fridge_cabinet: 'refrigerator cabinet',
  vanity: 'dressing table',
  bookcase: 'bookcase',
  desk: 'desk',
  tv_unit: 'TV unit',
  other: 'furniture',
});
const WALL_WORDS = Object.freeze({ back: 'the wall facing the camera', left: 'the left wall', right: 'the right wall' });

/** 사진 속 자리 — 「가로 a–b %, 세로 c–d %」 */
export function whereInFrame(poly) {
  const b = boxOf(poly);
  return `about ${pct(b.x0)}–${pct(b.x1)} % across and ${pct(b.y0)}–${pct(b.y1)} % down the frame`;
}
const atX = (p) => `about ${pct(p.x)} % across`;

/** 계획 품목의 이름 · 설명 · 구성 문장 */
export function placeItem(plan) {
  const extra = PLAN_EXTRA_ITEMS[plan.item];
  const key = extra ? plan.item : resolveCategory(plan.item);
  const cat = extra ? null : CATEGORIES[key];
  const group = compositionGroup(plan.item, plan.space);
  const comp = group && plan.composition && PLAN_COMPOSITIONS[group][plan.composition] ? PLAN_COMPOSITIONS[group][plan.composition] : null;
  return {
    key,
    cat,
    label: extra ? extra.label : cat.label,
    hint: extra ? extra.hint : REF_CATEGORY_HINTS[key] || cat.label,
    composition: comp,
  };
}

/**
 * 계획대로 그리는 1안 지시문. 그림 모델에는 현장 사진과, 같은 사진에 자리를 자홍 선으로 그린 안내 그림 두 장이 간다.
 * @param {object} c    방 분석(parseAnalysis) + { style, fingerprint, site, siteNotes, cameraSide }
 * @param {object} plan planForJob 결과
 */
export function buildPlacePrompt(c, plan) {
  const it = placeItem(plan);
  const style = c.style || {};
  const blocks = plan.zone.map((b) => `- ${b.name}: ${whereInFrame(b.poly)}`).join('\n');
  const rep = plan.replace;
  const fixtures = rep
    ? [rep.sink ? `the sink stays ${atX(rep.sink)}` : '', rep.cooktop ? `the cooktop stays ${atX(rep.cooktop)}` : '', rep.hood ? `the hood stays above the cooktop, ${atX(rep.hood)}` : '']
        .filter(Boolean)
        .join(', ')
    : '';
  const place = rep
    ? `REPLACE: the existing ${KIND_WORDS[rep.kind] || 'furniture'} inside the outlined area is removed and the new furniture takes exactly its place — ${SHAPE_WORDS[rep.shape] || SHAPE_WORDS.single}, with the same footprint, length and height${fixtures ? `; ${fixtures}` : ''}. Replace it cleanly with no demolition marks, patched walls or ghost outlines.`
    : `NEW: the new furniture stands against ${WALL_WORDS[plan.wall] || 'the wall'} inside the outlined area. Any furniture already standing inside the outline is removed cleanly with no demolition marks.`;
  const keep = plan.keep.length
    ? `\nKEEP AS THEY ARE: these stay exactly as photographed — not moved, covered, redrawn or replaced:\n- ${plan.keep.map((k) => `${k.kind}: ${whereInFrame(k.poly)}`).join('\n- ')}`
    : '';
  // 창문 규칙 (2026-12-02 대표님) — 1회차 지시문과 같은 뜻: 창 · 문은 외곽선을 기준으로 피하고, 고객이 가려 달라고 한 창만 가린다
  const seen = ((c.fingerprint && c.fingerprint.openings) || []).filter((o) => o.flag !== 'occluded');
  const openings = seen.filter((o) => !o.cover);
  const covered = seen.filter((o) => o.cover);
  const structure = openings.length
    ? `\nSTRUCTURE — these stay exactly where they are, the same size and shape, never moved, resized, removed or duplicated:\n- ${openings.map(describeOpening).join('\n- ')}` +
      `\nKEEP CLEAR: the outer frame of each window and door listed above is a boundary for the new furniture. The furniture stops at that frame and never stands in front of it, so the whole frame and glass stay visible. Beside a window the furniture may be full height; directly below a window it stays lower than the sill; nothing is built across a window or a door.`
    : '';
  const cover = covered.length
    ? `\nCOVER (the customer asked for this): treat ${covered.length > 1 ? 'these windows' : 'this window'} as plain wall; the new furniture stands in front of ${covered.length > 1 ? 'them and hides them' : 'it and hides it'} completely.\n- ${covered.map(describeOpening).join('\n- ')}`
    : '';
  const site =
    c.site === 'construction'
      ? `\nSITE: the photo shows an unfinished construction site${c.siteNotes ? ` (${c.siteNotes})` : ''}. Inside the outlined area, render the furniture fully finished and clean; keep the room geometry, window positions and camera unchanged.`
      : `\nSURFACES: keep the existing floor, wall and ceiling finishes exactly as they are in the photo.`;
  const furniture = it.composition ? `${it.hint}: ${it.composition}.` : it.cat ? it.cat.spec(c) : `${it.hint}.`;
  const depth = it.cat ? `\n${depthPhrase({ ...c, category: it.key })}` : '';
  const finish =
    `FINISH (taken from the customer's style reference and applied to the new furniture only): ${style.fronts} flat-panel fronts, consistent on every panel.` +
    (style.worktop ? ` Countertop and worktop surfaces: ${style.worktop}.` : '') +
    (style.accent ? ` Open shelves and niches, only where the furniture has any: ${style.accent}.` : '') +
    // ③ 2026-12-07 대표님 「유리도어는 요청 사항에 있지 않으면 하지마」
    (GLASS_WORDS.test(c.request || '')
      ? ''
      : `\nDOORS: every door and front is a solid, opaque panel in that finish — no glass, mirror, see-through or reflective doors, even if the style reference shows them.`);
  // ④ 2026-12-07 대표님 「모자이크 표시는 하지마」 — 원본의 가림 흐림 자리는 새로 그린다 (되붙이기도 그 자리는 결과를 쓴다)
  const blurs = Array.isArray(c.blur) ? c.blur.filter(okPoly) : [];
  const blurLine = blurs.length
    ? `\nBLURRED PATCHES: these parts of the photo were blurred or pixelated to hide something. Redraw each of them sharp and natural — the wall, furniture or ordinary object that would be there — with no blur, mosaic or smudge left:\n- ${blurs.map(whereInFrame).join('\n- ')}`
    : '';
  return `Edit the first photo: build a built-in ${it.hint} (${it.label}) exactly inside the area outlined in magenta in the second image.
The second image is the same photo with that area outlined. It is only a guide: the magenta outline must not appear in the result — draw no lines, outlines or markings of any colour.
Keep these as photographed: camera position and lens, perspective, walls, ceiling, floor, windows, doors, lighting and everything outside the outlined area.
AREA — the parts of the new furniture, in the same photo:
${blocks}
${place}${keep}${structure}${cover}
WALL: about ${c.wallW} x ${c.wallH} mm.
FURNITURE: ${furniture}${depth}
${finish}
Add only this built-in furniture. Add no sofa, table, chair, lamp, rug, plant or decoration that is not already in the photo.
${FUSION_HANDLES_LINE}${site}${blurLine}
${FUSION_CLOSING_LINE}`;
}

// ─── 2-1. 가림 흐림 읽기 (④) ───

const XY = { type: 'array', items: { type: 'number' } };
export const BLUR_SCHEMA = {
  type: 'object',
  properties: {
    patches: {
      type: 'array',
      items: { type: 'object', properties: { outline: { type: 'array', items: XY } }, required: ['outline'], additionalProperties: false },
    },
  },
  required: ['patches'],
  additionalProperties: false,
};

export function buildBlurPrompt(size) {
  return `This photo of a room may contain patches that were blurred or pixelated on purpose to hide something (a privacy blur or mosaic): smooth smeared blobs or coarse square blocks in a photo that is otherwise sharp.
Mark each such patch, at most ${MAX_BLUR}. Do not mark normal out-of-focus areas, glare, reflections, frosted glass, plain walls, or text and watermarks printed over the photo. If there are none, return an empty list.
The image is ${size.width} x ${size.height} pixels. Every point is [x, y] in those pixels, with [0, 0] at the top-left corner.
patches: each with an outline of 4 to 8 points around the blurred patch.
Return JSON only.`;
}

/**
 * 흐림 답 → 볼록 다각형(0~1) 목록. 다 합쳐 사진의 40 % 를 넘으면 사진이 원래 흐린 것으로 보고 비운다.
 * @returns {{x:number,y:number}[][]}
 */
export function parseBlur(json, size) {
  const j = json && typeof json === 'object' ? json : null;
  if (!j || !Array.isArray(j.patches) || !size || !(size.width > 0) || !(size.height > 0)) return [];
  const out = [];
  for (const p of j.patches) {
    if (out.length >= MAX_BLUR) break;
    const pts = (p && Array.isArray(p.outline) ? p.outline : [])
      .filter((q) => Array.isArray(q) && q.length === 2 && Number.isFinite(Number(q[0])) && Number.isFinite(Number(q[1])))
      .map((q) => ({ x: r4(Math.min(1, Math.max(0, Number(q[0]) / size.width))), y: r4(Math.min(1, Math.max(0, Number(q[1]) / size.height))) }));
    if (pts.length < 3) continue;
    const hull = convexHull(pts);
    if (hull.length >= 3 && polyArea(hull) >= 0.0005) out.push(hull);
  }
  return out.reduce((s, P) => s + polyArea(P), 0) > 0.4 ? [] : out;
}

// ─── 3. 안내 그림 · 맞추기 · 되붙이기 ───

const EDGE = 0.005;
/** 두 점(0~1)이 같은 사진 가장자리 위에 있는가 */
export const onFrameEdge = (a, c) =>
  (a.x <= EDGE && c.x <= EDGE) || (a.x >= 1 - EDGE && c.x >= 1 - EDGE) || (a.y <= EDGE && c.y <= EDGE) || (a.y >= 1 - EDGE && c.y >= 1 - EDGE);

/**
 * 안내 그림 — prepareGuideCanvas 바탕 사본에 자리 다각형을 자홍 선으로. 바탕은 건드리지 않는다.
 * @returns {Promise<{base64:string, mimeType:'image/png'}|null>}
 */
export async function drawZoneGuide(canvas, zone) {
  if (!canvas || !Array.isArray(zone) || !zone.length) return null;
  const img = { width: canvas.width, height: canvas.height, rgb: canvas.img.rgb.slice() };
  const thick = Math.max(3, Math.round(Math.max(img.width, img.height) / 220));
  for (const b of zone) {
    for (let i = 0; i < b.poly.length; i++) {
      const a = b.poly[i];
      const c = b.poly[(i + 1) % b.poly.length];
      // 사진 가장자리를 따라가는 변은 그리지 않는다 — 사진 끝이 곧 경계다 (12-07 s09 왼쪽 끝)
      if (onFrameEdge(a, c)) continue;
      drawSegment(img, { x: a.x * img.width, y: a.y * img.height }, { x: c.x * img.width, y: c.y * img.height }, thick, MAGENTA);
    }
  }
  return { base64: bytesToB64(await encodePng(img)), mimeType: 'image/png' };
}

/** RGB(3) 그림을 회색 Float32 로 */
function grayOf(img) {
  const n = img.width * img.height;
  const g = new Float32Array(n);
  for (let k = 0; k < n; k++) g[k] = 0.299 * img.rgb[k * 3] + 0.587 * img.rgb[k * 3 + 1] + 0.114 * img.rgb[k * 3 + 2];
  return g;
}

/** 점이 볼록 다각형(0~1) 안인가 — 감는 방향과 무관 */
function insideConvex(x, y, P) {
  let sign = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i];
    const b = P[(i + 1) % P.length];
    const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (c !== 0) {
      const s = c > 0 ? 1 : -1;
      if (sign && s !== sign) return false;
      sign = s;
    }
  }
  return true;
}

/** 다각형 상자를 사방으로 넓힌 것 안인가 (견주기에서 뺄 곳 — 자리 근처는 그림이 바뀌는 곳이다) */
const nearPolys = (x, y, boxes) => boxes.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);

/**
 * 결과 틀의 점(u,v) → 원본의 점: 가운데를 기준으로 배율 s, 옮김 t (모두 0~1 비).
 *   u' = (u − 0.5) · sx + 0.5 + tx
 */
const mapPt = (T, u, v) => ({ x: (u - 0.5) * T.sx + 0.5 + T.tx, y: (v - 0.5) * T.sy + 0.5 + T.ty });

/** 원본 회색(A) · 결과 회색(B) — 결과 틀의 표본 점마다 원본을 T 로 찾아 견준 평균 차 */
function diffAt(A, B, T, skip) {
  let sum = 0;
  let n = 0;
  for (let y = 0; y < B.height; y++) {
    const v = (y + 0.5) / B.height;
    for (let x = 0; x < B.width; x++) {
      const u = (x + 0.5) / B.width;
      const p = mapPt(T, u, v);
      if (p.x < 0 || p.x >= 1 || p.y < 0 || p.y >= 1 || nearPolys(p.x, p.y, skip)) continue;
      const ax = Math.min(A.width - 1, Math.floor(p.x * A.width));
      const ay = Math.min(A.height - 1, Math.floor(p.y * A.height));
      sum += Math.abs(A.g[ay * A.width + ax] - B.g[y * B.width + x]);
      n += 1;
    }
  }
  // 겹치는 곳이 너무 적으면 고르지 않는다
  return n >= (B.width * B.height) / 4 ? sum / n : Infinity;
}

/**
 * 어긋남 찾기 — 자리 밖에서 원본과 결과가 가장 잘 맞는 옮김 · 배율. 거칠게 → 곱게 세 번.
 * @param {{width,height,rgb}} room 원본(RGB) · @param {{width,height,rgb}} out 결과(RGB)
 * @param {{x0,x1,y0,y1}[]} skip 견주지 않을 상자(원본 좌표 0~1)
 */
export function findAlignment(room, out, skip) {
  const at = (img, edge) => {
    const d = downscale({ width: img.width, height: img.height, data: rgbaOf(img) }, edge);
    return { width: d.width, height: d.height, g: grayOf(d) };
  };
  let T = { sx: 1, sy: 1, tx: 0, ty: 0 };
  const stages = [
    { edge: 96, s: [0], t: [-0.04, -0.03, -0.02, -0.01, 0, 0.01, 0.02, 0.03, 0.04] },
    { edge: 96, s: [-0.02, -0.01, 0, 0.01, 0.02], t: [-0.01, -0.005, 0, 0.005, 0.01] },
    { edge: 192, s: [-0.005, 0, 0.005], t: [-0.0025, 0, 0.0025] },
  ];
  let A = null;
  let B = null;
  let edgeNow = 0;
  let before = null;
  let best = Infinity;
  for (const st of stages) {
    if (st.edge !== edgeNow) {
      A = at(room, st.edge);
      B = at(out, st.edge);
      edgeNow = st.edge;
      best = diffAt(A, B, T, skip);
      if (before === null) before = best;
    }
    const base = { ...T };
    for (const dsx of st.s) {
      for (const dsy of st.s) {
        for (const dtx of st.t) {
          for (const dty of st.t) {
            const C = { sx: base.sx + dsx, sy: base.sy + dsy, tx: base.tx + dtx, ty: base.ty + dty };
            const d = diffAt(A, B, C, skip);
            if (d < best) {
              best = d;
              T = C;
            }
          }
        }
      }
    }
  }
  // 옮겨도 별로 나아지지 않으면(자리 밖도 다시 그려 견줄 것이 없을 때) 옮기지 않는다
  const used = Number.isFinite(best) && Number.isFinite(before) && best <= before * ALIGN_MIN_GAIN ? T : { sx: 1, sy: 1, tx: 0, ty: 0 };
  return {
    sx: r4(used.sx),
    sy: r4(used.sy),
    tx: r4(used.tx),
    ty: r4(used.ty),
    diff_before: Number.isFinite(before) ? Math.round(before * 10) / 10 : null,
    diff_after: Number.isFinite(best) ? Math.round(best * 10) / 10 : null,
    moved: used === T && !(T.sx === 1 && T.sy === 1 && T.tx === 0 && T.ty === 0),
  };
}

/** RGB(3) → RGBA(4) — downscale 은 RGBA 를 받는다 */
function rgbaOf(img) {
  if (img.data) return img.data;
  const n = img.width * img.height;
  const d = new Uint8Array(n * 4);
  for (let k = 0; k < n; k++) {
    d[k * 4] = img.rgb[k * 3];
    d[k * 4 + 1] = img.rgb[k * 3 + 1];
    d[k * 4 + 2] = img.rgb[k * 3 + 2];
    d[k * 4 + 3] = 255;
  }
  return d;
}

/**
 * 다각형 여러 개의 섞음 값(0~1) — 안 = 1, 선에서 grow 까지 1, 그 뒤 feather 동안 0 으로.
 * 다각형은 결과 틀 좌표(0~1)의 볼록 다각형이다.
 */
function polyAlpha(W, H, polys, grow, feather) {
  const alpha = new Float32Array(W * H);
  const g = grow * W;
  const f = Math.max(1, feather * W);
  const reach = g + f;
  for (const poly of polys) {
    const P = poly.map((p) => ({ x: p.x * W, y: p.y * H }));
    let area = 0;
    for (let i = 0; i < P.length; i++) area += P[i].x * P[(i + 1) % P.length].y - P[(i + 1) % P.length].x * P[i].y;
    const sgn = area >= 0 ? 1 : -1;
    const xs = P.map((p) => p.x);
    const ys = P.map((p) => p.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - reach));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(...xs) + reach));
    const y0 = Math.max(0, Math.floor(Math.min(...ys) - reach));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(...ys) + reach));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        let inside = true;
        let dmin = Infinity;
        for (let i = 0; i < P.length; i++) {
          const a = P[i];
          const b = P[(i + 1) % P.length];
          const ex = b.x - a.x;
          const ey = b.y - a.y;
          if (sgn * (ex * (py - a.y) - ey * (px - a.x)) < 0) inside = false;
          const L2 = ex * ex + ey * ey || 1;
          const t = Math.max(0, Math.min(1, ((px - a.x) * ex + (py - a.y) * ey) / L2));
          dmin = Math.min(dmin, Math.hypot(px - (a.x + t * ex), py - (a.y + t * ey)));
        }
        const d = inside ? 0 : dmin;
        const al = d <= g ? 1 : d >= reach ? 0 : 1 - (d - g) / f;
        const k = y * W + x;
        if (al > alpha[k]) alpha[k] = al;
      }
    }
  }
  return alpha;
}

/**
 * 안내 선 색(자홍)인가 — 진한 자홍(어두운 장 위에 섞인 것 포함)과, 흰 벽 위에 번진 옅은 자홍.
 * 12-07 시범 s24 결과에서 잰 색: 224,0,224 · 160,32,160 · 96,32,96 · 192,64,128 같은 것들.
 */
export const isGuideMagenta = (r, g, b) => {
  const m = Math.min(r, b);
  return (m >= 60 && g <= m * 0.5 && Math.abs(r - b) <= 0.45 * Math.max(r, b)) || (m >= 170 && m - g >= 45 && Math.abs(r - b) <= 40);
};
/** 지울 점이 살핀 칸의 이만큼을 넘으면 선이 아니라 원래 그런 색(자홍 가구 · 벽지)으로 보고 손대지 않는다 */
const MAGENTA_MAX_SHARE = 0.08;

/**
 * 결과(RGBA)에서 안내 선 자홍 점을 지운다 — 자리 상자(0~1, 넓혀서) 안만 살피고, 찾은 점을 2px 넓혀
 * 둘레의 지우지 않을 점 평균으로 바깥부터 한 겹씩 채운다.
 * @param {{width:number,height:number,data:Uint8Array}} img
 * @param {{x0:number,x1:number,y0:number,y1:number}[]} boxes
 * @returns {number} 지운 점 수 (원래 색으로 보고 건너뛰면 -1)
 */
export function eraseGuideLines(img, boxes) {
  const { width: W, height: H, data } = img;
  const look = new Uint8Array(W * H);
  let looked = 0;
  for (const b of boxes || []) {
    const x0 = Math.max(0, Math.floor(b.x0 * W)), x1 = Math.min(W - 1, Math.ceil(b.x1 * W));
    const y0 = Math.max(0, Math.floor(b.y0 * H)), y1 = Math.min(H - 1, Math.ceil(b.y1 * H));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!look[y * W + x]) { look[y * W + x] = 1; looked++; }
  }
  let bad = new Uint8Array(W * H);
  let found = 0;
  for (let k = 0; k < W * H; k++) {
    if (look[k] && isGuideMagenta(data[k * 4], data[k * 4 + 1], data[k * 4 + 2])) { bad[k] = 1; found++; }
  }
  if (!found) return 0;
  if (found > looked * MAGENTA_MAX_SHARE) return -1;
  // 2px 넓히기 — 선 가장자리의 섞인 점까지
  for (let it = 0; it < 2; it++) {
    const g = bad.slice();
    for (let k = 0; k < W * H; k++) {
      if (!bad[k]) continue;
      const x = k % W, y = (k - x) / W;
      if (x > 0) g[k - 1] = 1;
      if (x < W - 1) g[k + 1] = 1;
      if (y > 0) g[k - W] = 1;
      if (y < H - 1) g[k + W] = 1;
    }
    bad = g;
  }
  let todo = [];
  for (let k = 0; k < W * H; k++) if (bad[k]) todo.push(k);
  const total = todo.length;
  for (let pass = 0; pass < 64 && todo.length; pass++) {
    const next = [];
    const fill = [];
    for (const k of todo) {
      const x = k % W;
      const y = (k - x) / W;
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if ((dx || dy) && xx >= 0 && xx < W && yy >= 0 && yy < H && !bad[yy * W + xx]) {
            const j = (yy * W + xx) * 4;
            r += data[j]; g += data[j + 1]; b += data[j + 2]; n++;
          }
        }
      }
      if (n) fill.push([k, r / n, g / n, b / n]);
      else next.push(k);
    }
    // 한 겹을 다 셈한 뒤에 채운다 (같은 겹끼리 서로 번지지 않게)
    for (const [k, r, g, b] of fill) {
      data[k * 4] = r; data[k * 4 + 1] = g; data[k * 4 + 2] = b;
      bad[k] = 0;
    }
    todo = next;
  }
  return total;
}

/** 원본 좌표 다각형 → 결과 틀 좌표 (mapPt 의 거꾸로) */
const toOutPoly = (T, P) => P.map((p) => ({ x: (p.x - 0.5 - T.tx) / T.sx + 0.5, y: (p.y - 0.5 - T.ty) / T.sy + 0.5 }));

/** 작은 칸 RGB 를 3×3 평균으로 (잡티를 줄여 「바뀐 곳」을 고르게) */
function boxBlur3(rgb, W, H) {
  const out = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          const j = (yy * W + xx) * 3;
          r += rgb[j]; g += rgb[j + 1]; b += rgb[j + 2]; n++;
        }
      }
      const o = (y * W + x) * 3;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n;
    }
  }
  return out;
}

/**
 * ① 이어 받을 곳 — 결과 틀의 작은 칸(EXTEND_GRID)에서, 자리 안(zoneA = 1)에서 시작해 「바뀐 칸」을 따라 이어진 칸.
 * 창 · 문(고객이 가려 달라고 한 창 빼고) · 그대로 둘 것 안으로는 가지 않고, 자리 상자를 REACH 만큼 넓힌 곳 밖으로도 가지 않는다.
 * @param {{width,height,data}} O 결과(RGBA) · @param {{width,height,rgb}} R 원본(RGB, 결과 크기 안)
 * @param {Float32Array} zoneA 결과 틀 섞음 값 · @param {object} T 어긋남
 * @param {{zone:{x,y}[][], stop:{x,y}[][]}} polys 결과 틀 좌표(0~1)
 * @returns {{mask:Float32Array|null, gw:number, gh:number, share:number, skipped?:string}}
 */
export function extendMask(O, R, zoneA, T, polys) {
  const W = O.width;
  const H = O.height;
  const small = downscale({ width: W, height: H, data: O.data }, EXTEND_GRID);
  const gw = small.width;
  const gh = small.height;
  // 원본을 결과 틀에 맞춰 같은 칸으로 — 원본도 같은 크기의 칸 평균으로 줄인 뒤 옮긴 자리를 읽는다
  // (한 점만 읽으면 무늬 있는 벽 · 타일에서 칸 평균과 달라 「바뀐 곳」으로 잘못 잡힌다)
  const Rs = downscale({ width: R.width, height: R.height, data: rgbaOf(R) }, EXTEND_GRID);
  const orig = new Uint8Array(gw * gh * 3);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const p = mapPt(T, (x + 0.5) / gw, (y + 0.5) / gh);
      const ox = Math.max(0, Math.min(Rs.width - 1, Math.floor(p.x * Rs.width)));
      const oy = Math.max(0, Math.min(Rs.height - 1, Math.floor(p.y * Rs.height)));
      for (let ch = 0; ch < 3; ch++) orig[(y * gw + x) * 3 + ch] = Rs.rgb[(oy * Rs.width + ox) * 3 + ch];
    }
  }
  const A = boxBlur3(small.rgb, gw, gh);
  const B = boxBlur3(orig, gw, gh);
  const boxes = polys.zone.map((P) => {
    const b = boxOf(P);
    return { x0: b.x0 - PLACE_EXTEND_REACH, x1: b.x1 + PLACE_EXTEND_REACH, y0: b.y0 - PLACE_EXTEND_REACH, y1: b.y1 + PLACE_EXTEND_REACH };
  });
  const stops = polys.stop.map((P) => ({ P, b: boxOf(P) }));
  const n = gw * gh;
  const state = new Uint8Array(n); // 0 아직 · 1 자리 안(씨앗) · 2 이어 받음 · 3 못 감
  const queue = [];
  let zoneCells = 0;
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const k = y * gw + x;
      const u = (x + 0.5) / gw;
      const v = (y + 0.5) / gh;
      const fx = Math.min(W - 1, Math.floor(u * W));
      const fy = Math.min(H - 1, Math.floor(v * H));
      if (zoneA[fy * W + fx] >= 1) {
        state[k] = 1;
        zoneCells += 1;
        queue.push(k);
        continue;
      }
      const inBox = boxes.some((b) => u >= b.x0 && u <= b.x1 && v >= b.y0 && v <= b.y1);
      const stopped = stops.some((s) => u >= s.b.x0 && u <= s.b.x1 && v >= s.b.y0 && v <= s.b.y1 && pointInPoly({ x: u, y: v }, s.P));
      let d = 0;
      for (let ch = 0; ch < 3; ch++) d = Math.max(d, Math.abs(A[k * 3 + ch] - B[k * 3 + ch]));
      if (!inBox || stopped || d <= PLACE_EXTEND_CHANGE) state[k] = 3;
    }
  }
  let added = 0;
  for (let qi = 0; qi < queue.length; qi++) {
    const k = queue[qi];
    const x = k % gw;
    const y = (k - x) / gw;
    const nb = [x > 0 ? k - 1 : -1, x < gw - 1 ? k + 1 : -1, y > 0 ? k - gw : -1, y < gh - 1 ? k + gw : -1];
    for (const j of nb) {
      if (j < 0 || state[j] !== 0) continue;
      state[j] = 2;
      added += 1;
      queue.push(j);
    }
  }
  const share = zoneCells ? added / zoneCells : 0;
  if (!added) return { mask: null, gw, gh, share: 0 };
  if (share > PLACE_EXTEND_MAX) return { mask: null, gw, gh, share: r4(share), skipped: 'too_much' };
  const mask = new Float32Array(n);
  for (let k = 0; k < n; k++) if (state[k] === 2) mask[k] = 1;
  return { mask, gw, gh, share: r4(share) };
}

/** 작은 칸 값을 결과 틀 한 점에서 이중선형으로 */
function sampleGrid(mask, gw, gh, u, v) {
  const fx = u * gw - 0.5;
  const fy = v * gh - 0.5;
  const x0 = Math.max(0, Math.min(gw - 1, Math.floor(fx)));
  const y0 = Math.max(0, Math.min(gh - 1, Math.floor(fy)));
  const x1 = Math.min(gw - 1, x0 + 1);
  const y1 = Math.min(gh - 1, y0 + 1);
  const wx = Math.max(0, Math.min(1, fx - x0));
  const wy = Math.max(0, Math.min(1, fy - y0));
  return mask[y0 * gw + x0] * (1 - wx) * (1 - wy) + mask[y0 * gw + x1] * wx * (1 - wy) + mask[y1 * gw + x0] * (1 - wx) * wy + mask[y1 * gw + x1] * wx * wy;
}

/**
 * 맞추고 되붙이기 — 결과 틀(크기 그대로) 위에 원본을 어긋남만큼 옮겨 깔고, 자리 안만 결과, 그대로 둘 것은 다시 원본.
 * 둘 다 JPEG 여야 한다 (아니면 null).
 * @returns {Promise<{image:{base64:string,mimeType:'image/jpeg'}, align:object}|null>}
 */
export async function placeResult(room, out, plan, extra = {}) {
  if (!room || !out || room.mimeType !== 'image/jpeg' || out.mimeType !== 'image/jpeg' || !plan || !plan.zone.length) return null;
  const blur = (Array.isArray(extra.blur) ? extra.blur : []).filter(okPoly);
  // 이어 받기가 넘지 않을 곳 — 창 · 문(고객이 가려 달라고 한 창 빼고)
  const openings = ((plan.fingerprint && plan.fingerprint.openings) || []).filter((o) => !o.cover && okPoly(o.quad)).map((o) => convexHull(o.quad));
  const O = decodeJpeg(b64ToBytes(out.base64), { useTArray: true, formatAsRGBA: true });
  const W = O.width;
  const H = O.height;
  // 원본은 결과 크기 안으로 줄여 둔다 (휴대폰 원본을 RGBA 로 둘 메모리를 아낀다)
  const Rfull = decodeJpeg(b64ToBytes(room.base64), { useTArray: true, formatAsRGBA: true });
  const R = downscale(Rfull, Math.max(W, H));
  const skip = [...plan.zone.map((b) => b.poly), ...plan.keep.map((k) => k.poly), ...blur].map((P) => {
    const b = boxOf(P);
    return { x0: b.x0 - 0.04, x1: b.x1 + 0.04, y0: b.y0 - 0.04, y1: b.y1 + 0.04 };
  });
  const T = findAlignment(R, { width: W, height: H, data: O.data }, skip);
  // 안내 그림의 자홍 선을 그림 모델이 따라 그렸으면 지운다 (12-07 시범 s24 TV장)
  const magentaPx = eraseGuideLines(O, plan.zone.map((b) => {
    const x = boxOf(b.poly);
    return { x0: x.x0 - 0.04, x1: x.x1 + 0.04, y0: x.y0 - 0.04, y1: x.y1 + 0.04 };
  }));
  // 섞음 값 — 자리(넓혀서) = 결과, 그대로 둘 것 = 원본
  const zoneA = polyAlpha(W, H, plan.zone.map((b) => toOutPoly(T, b.poly)), PLACE_ZONE_GROW, PLACE_ZONE_FEATHER);
  const keepOut = plan.keep.map((k) => toOutPoly(T, k.poly));
  const keepA = keepOut.length ? polyAlpha(W, H, keepOut, PLACE_KEEP_GROW, PLACE_KEEP_FEATHER) : null;
  // ① 자리 안 가구에서 이어져 바뀐 곳 — 결과를 살린다 (창 · 문 · 그대로 둘 것 안으로는 가지 않는다)
  const ext = extendMask(O, R, zoneA, T, {
    zone: plan.zone.map((b) => toOutPoly(T, b.poly)),
    stop: [...openings.map((P) => toOutPoly(T, P)), ...keepOut],
  });
  // ④ 가림 흐림 자리 — 그대로 둘 것 위라도 결과 (원본의 흐림을 되살리지 않는다)
  const blurA = blur.length ? polyAlpha(W, H, blur.map((P) => toOutPoly(T, P)), PLACE_BLUR_GROW, PLACE_BLUR_FEATHER) : null;
  let outside = 0;
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const z = ext.mask ? Math.max(zoneA[k], sampleGrid(ext.mask, ext.gw, ext.gh, (x + 0.5) / W, v)) : zoneA[k];
      let a = keepA ? z * (1 - keepA[k]) : z;
      if (blurA && blurA[k] > a) a = blurA[k];
      if (a >= 1) continue;
      const p = mapPt(T, (x + 0.5) / W, v);
      // 원본 틀 밖(옮겨서 비는 가장자리)은 결과를 그대로 둔다
      if (p.x < 0 || p.x >= 1 || p.y < 0 || p.y >= 1) {
        outside += 1;
        continue;
      }
      // 원본 이중선형 표본
      const fx = p.x * R.width - 0.5;
      const fy = p.y * R.height - 0.5;
      const x0 = Math.max(0, Math.min(R.width - 1, Math.floor(fx)));
      const y0 = Math.max(0, Math.min(R.height - 1, Math.floor(fy)));
      const x1 = Math.min(R.width - 1, x0 + 1);
      const y1 = Math.min(R.height - 1, y0 + 1);
      const wx = Math.max(0, Math.min(1, fx - x0));
      const wy = Math.max(0, Math.min(1, fy - y0));
      const i4 = k * 4;
      for (let ch = 0; ch < 3; ch++) {
        const s =
          R.rgb[(y0 * R.width + x0) * 3 + ch] * (1 - wx) * (1 - wy) +
          R.rgb[(y0 * R.width + x1) * 3 + ch] * wx * (1 - wy) +
          R.rgb[(y1 * R.width + x0) * 3 + ch] * (1 - wx) * wy +
          R.rgb[(y1 * R.width + x1) * 3 + ch] * wx * wy;
        O.data[i4 + ch] = O.data[i4 + ch] * a + s * (1 - a);
      }
    }
  }
  return {
    image: { base64: bytesToB64(encodeJpeg(O)), mimeType: 'image/jpeg' },
    align: {
      ...T,
      edge_px: r4(outside / (W * H)),
      magenta_px: magentaPx,
      extend: ext.skipped ? { skipped: ext.skipped, share: ext.share } : { share: ext.share },
      blur: blur.length,
    },
  };
}

// ─── 4. 잡 ───

/**
 * 진행 단계 — status 는 generations_status_check 가 받는 값만 (queued · analyzing · rendering · qc · variants · done · failed).
 * 2026-12-07 시범 20장이 「placing」 을 적다 막혀 모두 실패했다 — 되붙이기는 rendering 의 다른 글로 적는다.
 */
export const PLACE_STEPS = Object.freeze({
  analyzing: { status: 'analyzing', progress: 10, label: '공간과 참고 사진을 읽는 중' },
  rendering: { status: 'rendering', progress: 35, label: '계획한 자리에 그리는 중' },
  placing: { status: 'rendering', progress: 60, label: '자리 밖을 원본으로 맞추는 중' },
  qc: { status: 'qc', progress: 75, label: '방 구조를 확인하는 중' },
});

/**
 * options.plan 이 있는 퓨전 잡 (fusion.js runFusionPipeline 이 넘긴다). 체크포인트 · 마감 · 환불은 job.js 그대로.
 */
export async function runPlacedPipeline(env, job, ck, save) {
  const opts = job.options || {};
  const inputs = job.inputs || {};
  const plan = opts.plan;
  const startedAt = job.startedAt || Date.now();
  const remaining = () => JOB_TIMEOUT_MS - (Date.now() - startedAt);
  const prefix = `${job.userId}/${job.id}`;
  const params = (opts.gate === true && opts.gate_params) || {};
  const model = structureModel(env, opts);
  const imageSize = env.GEMINI_IMAGE_SIZE || '2K';
  const it = placeItem(plan);
  const category = CATEGORIES[it.key] ? it.key : null; // TV장은 연출컷 품목 밖 — 견적 없이
  const labelOf = (category && COLLECTION_PLACE_LABEL[category]) || it.label;

  const setStep = async (step, extra = {}) => {
    ck.step = step;
    const s = PLACE_STEPS[step];
    await updateById(env, 'generations', job.id, { status: s.status, progress: s.progress, step_label: s.label, ...extra });
  };

  const room = await fetchObjectBase64(env, inputs.room.path);
  const aspectRatio = aspectRatioOf(room);
  const srcAspect = (() => {
    const d = imageDimensions(room && room.base64);
    return d && d.width > 0 && d.height > 0 ? d.width / d.height : null;
  })();
  const origCanvas = await canvasOf(room);

  // ═══ 1. 읽기 — 방 크기 + (캐시가 없을 때만) 참고 사진 색 ═══
  if (!ck.wall) {
    await setStep('analyzing');
    const cached = opts.ref_style && typeof opts.ref_style.fronts === 'string' && opts.ref_style.fronts ? opts.ref_style : null;
    const readRef = async () => {
      const refIn = (inputs.refs || [])[0];
      if (!refIn || !refIn.path) return null;
      const ref = await fetchObjectBase64(env, refIn.path);
      const rc = await canvasOf(ref);
      if (!rc) return null;
      const all = Object.keys(CATEGORIES);
      const { json } = await callClaudeJson(env, { prompt: buildRefStylePrompt({ categories: all }), image: rc.image, schema: refStyleSchema(all), model: claudeModel(env), maxTokens: 4000 });
      return parseRefStyle(json, all);
    };
    // ④ 가림 흐림 자리 — 못 읽으면 없는 것으로 (그리기를 막지 않는다)
    const readBlur = async () => {
      if (!origCanvas) return { patches: [], error: 'no_canvas' };
      const guideModel = env.GUIDE_MODEL || 'claude-haiku-5-5';
      const { json } = await callClaudeJson(env, { prompt: buildBlurPrompt(origCanvas.size), image: origCanvas.image, schema: BLUR_SCHEMA, model: guideModel, fallbacks: false, maxTokens: 1500 });
      return { patches: parseBlur(json, origCanvas.size) };
    };
    const [roomR, refR, blurR] = await Promise.all([
      callGemini(env, { prompt: buildAnalysisPrompt(), images: [room], want: 'text' }).then((v) => ({ ok: true, v }), (e) => ({ ok: false, e })),
      cached ? Promise.resolve({ ok: true, v: cached }) : readRef().then((v) => ({ ok: true, v }), (e) => ({ ok: false, e })),
      readBlur().catch((e) => ({ patches: [], error: short(e) })),
    ]);
    let wall;
    if (roomR.ok) wall = parseAnalysis(roomR.v.text);
    else {
      console.warn(`[Place ${job.id}] room analysis failed, defaults:`, short(roomR.e));
      wall = { ...parseAnalysis(''), analysisFailed: true };
    }
    const manualW = Number(opts.wall_width_override);
    if (manualW >= 1000 && manualW <= 6000) {
      wall.wallW = clampWall(manualW);
      wall.confidence = 'user';
    }
    if (!refR.ok) throw new Error(`reference analysis failed: ${short(refR.e)}`);
    const style = refR.v;
    if (!style) throw new FusionRejected('참고 사진의 색을 읽지 못했습니다. 다른 참고 사진을 골라 주세요.', 'no_reference');
    const request = cleanCustomerRequest(opts.customer_request);
    const fingerprint = plan.fingerprint || null;
    wall.fusion = {
      v: PLACE_PROMPT_VERSION,
      placed: true,
      space: plan.space,
      item: plan.item,
      category: category || plan.item,
      category_from: 'plan',
      composition: plan.composition,
      mode: plan.mode,
      style,
      style_from: cached ? 'run_cache' : 'read',
      fingerprint,
      cover: fingerprint ? fingerprint.openings.filter((o) => o.cover).map((o) => o.id) : [],
      structure_model: model,
      blur: blurR.patches,
      ...(blurR.error ? { blur_error: blurR.error } : {}),
      ...(request ? { request: true } : {}),
    };
    ck.wall = wall;
    await save({ wall });
    await updateById(env, 'generations', job.id, { wall_analysis: wall, ...(category ? { category } : {}) });
  }
  const wall = ck.wall;
  const F = wall.fusion;
  const blur = Array.isArray(F.blur) ? F.blur : [];
  const ctx = { ...wall, category: it.key, style: F.style, fingerprint: F.fingerprint, request: cleanCustomerRequest(opts.customer_request), blur };

  // ═══ 2 · 3 · 4. 그리기 → 맞추고 되붙이기 → 구조 검수(기록만) ═══
  if (!ck.images.base) {
    const attempts = (ck.fusion && Array.isArray(ck.fusion.attempts) ? ck.fusion.attempts : []).slice();
    let chosen = attempts.find((a) => a.path) || null;
    const guide = await drawZoneGuide(await prepareGuideCanvas(room), plan.zone);
    if (!guide) throw new FusionRejected('자리 안내 그림을 만들지 못했습니다.', 'no_guide');
    const prompt = buildPlacePrompt(ctx, plan);
    while (!chosen && attempts.length < PLACE_MAX_DRAWS) {
      if (attempts.length && remaining() < PLACE_REDRAW_NEEDS_MS) break;
      const n = attempts.length + 1;
      await setStep('rendering', n > 1 ? { step_label: '다시 그리는 중' } : {});
      const a = { n };
      try {
        const r = await callGemini(env, {
          prompt,
          images: [room, guide],
          imageSize,
          aspectRatio,
          temperature: Number(params.temperature) >= 0 && Number(params.temperature) <= 1 ? Number(params.temperature) : PLACE_TEMPERATURE,
        });
        if (!r.image) throw new Error('no image in response');
        const raw = { base64: r.image, mimeType: r.imageMime || 'image/jpeg' };
        const upRaw = await uploadObject(env, `${prefix}/a${n}-raw.${extOf(raw.mimeType)}`, raw.base64, raw.mimeType);
        a.raw_path = upRaw.path;
        await setStep('placing');
        const placed = await placeResult(room, raw, plan, { blur });
        if (!placed) throw new Error(`paste-back failed (${raw.mimeType})`);
        const up = await uploadObject(env, `${prefix}/a${n}.jpg`, placed.image.base64, 'image/jpeg');
        Object.assign(a, { path: up.path, url: up.url, mime: 'image/jpeg', align: placed.align });
        // 자동 구조 검수 — 기록만 (2회차 방안: 판정 · 다시 그리기에 쓰지 않는다)
        await setStep('qc');
        const c = await checkStructure(env, { origCanvas, result: placed.image, fingerprint: F.fingerprint, tol: params.tol, srcAspect, model });
        Object.assign(a, { structure: c.structure, rules: c.rules, check_by: c.by, check_ms: c.ms });
        chosen = a;
      } catch (e) {
        if (e instanceof FusionRejected) throw e;
        a.error = short(e);
        console.warn(`[Place ${job.id}] draw ${n} failed:`, a.error);
      }
      attempts.push(a);
      ck.fusion = { ...(ck.fusion || {}), attempts };
      await save({ fusion: ck.fusion });
    }
    if (!chosen) {
      // 왜 못 그렸는지 행에 남긴다 (12-07 시범: 까닭이 체크포인트에만 있어 행에서 볼 수 없었다)
      await updateById(env, 'generations', job.id, { wall_analysis: { ...wall, fusion: { ...F, attempts: attempts.map((a) => ({ n: a.n, error: a.error || null })) } } }).catch(() => {});
      throw new FusionRejected('그림을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 'draw_failed');
    }
    ck.images.base = {
      label: `${labelOf} · 1안`,
      path: chosen.path,
      url: chosen.url,
      raw_path: chosen.raw_path,
      structure: chosen.structure,
      ...(chosen.rules && chosen.rules.length ? { rules: chosen.rules } : {}),
      // 자동 검수는 기록만 — 통과 여부를 가르지 않는다
      passed: true,
      auto_record_only: true,
      align: chosen.align,
      draws: attempts.length,
      attempts: attempts.map((a) => ({ n: a.n, path: a.path || a.raw_path || null, verdict: a.structure ? a.structure.verdict : 'error', codes: [], ...(a.error ? { error: a.error } : {}) })),
    };
    await save({ images: ck.images });
  }

  if (remaining() <= 0) throw new Error('fusion: past the job deadline');
  const b = ck.images.base;
  await updateById(env, 'generations', job.id, {
    status: 'done',
    progress: 100,
    step_label: '완료',
    error: null,
    images: [{ slot: 'base', ...b }],
    quote: category ? buildQuote(category, wall.wallW) : null,
    model: imageModel(env),
    elapsed_ms: Date.now() - startedAt,
    completed_at: new Date().toISOString(),
  });
  console.log(`[Place ${job.id}] done: ${plan.item}${plan.composition ? `/${plan.composition}` : ''} draws ${b.draws} align ${JSON.stringify(b.align)} ${Date.now() - startedAt}ms`);
}

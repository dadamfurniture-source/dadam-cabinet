/**
 * 퓨전 2-나 — 대표님 ○ 받은 설치 계획대로 그리기 (src/fusion-place.js).
 *
 * 고정하는 것:
 *   1) 계획 → 잡 값: 자리 · 바꿀 가구 · 그대로 둘 것 · 구성만, 자리가 없으면(안내) 그리지 않는다
 *   2) 지시문: 자리 안내 그림(둘째 그림) · 자리 목록 · 같은 자리 바꾸기(개수대 · 가스대 자리) · 그대로 둘 것 · 구성 문장 · 손잡이 · 맺음
 *   3) 안내 그림은 자홍 선, 맞추기는 옮긴 만큼을 찾고, 되붙이기는 자리 안만 결과 · 밖과 그대로 둘 것은 원본
 *   4) 잡: 구조 지문 · 참고 사진을 다시 읽지 않고(계획 · 회차 캐시), 그림 모델에는 두 장, 자동 검수는 기록만,
 *      그림이 안 나오면 한 번만 다시
 *   5) 판 4 (12-07 시범 ○ 8 / 20 뒤): 자리 선을 넘어 이어진 가구는 살림(창 · 문 · 그대로 둘 것은 원본) · 사진 가장자리 선은 안 그림 ·
 *      유리 · 거울 도어는 요청 글에 있을 때만 · 가림 흐림 자리는 새로 그림
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { GenerateJob } from '../src/job.js';
import { FUSION_CLOSING_LINE, FUSION_HANDLES_LINE } from '../src/fusion-prompts.js';
import { PLAN_COMPOSITIONS } from '../src/fusion-plan.js';
import { PLACE_EXTEND_MAX, PLACE_MAX_DRAWS, PLACE_PROMPT_VERSION, buildBlurPrompt, buildPlacePrompt, drawZoneGuide, eraseGuideLines, findAlignment, isGuideMagenta, onFrameEdge, parseBlur, placeResult, planForJob } from '../src/fusion-place.js';
import { prepareGuideCanvas } from '../src/guide.js';

const box = (x0, y0, x1, y1) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const FP = {
  v: 1,
  openings: [{ id: 'w1', kind: 'window', wall: 'target', flag: 'visible', label: 'tall window', quad: box(0.65, 0.2, 0.8, 0.55) }],
  corners: [],
  camera: 'center',
};
const ENTRY = {
  v: 2,
  item: 'sink',
  fingerprint: FP,
  plan: {
    existing: [{ id: 'e1', kind: 'kitchen', shape: 'straight', wall: 'back', poly: box(0.1, 0.4, 0.6, 0.8), sink: { x: 0.3, y: 0.55 }, cooktop: { x: 0.5, y: 0.55 }, hood: null }],
    keep: [{ id: 'k1', kind: 'refrigerator', poly: box(0.02, 0.2, 0.1, 0.85) }],
    mode: 'replace',
    replace_id: 'e1',
    wall: 'back',
    zone: [
      { name: 'base run', poly: box(0.1, 0.5, 0.6, 0.8) },
      { name: 'wall cabinets', poly: box(0.1, 0.15, 0.6, 0.35) },
    ],
    fits: true,
    fit_code: 'ok',
    composition: null,
    reason: 'Same place as the old kitchen.',
  },
  check: { verdict: 'ok', code: 'ok', on_openings: [], kept: [], zone_area: 0.25 },
};
const WALL = { wallW: 3200, wallH: 2400, waterPct: 30, exhaustPct: 50, site: 'finished' };
const STYLE = { category: null, fronts: 'matte warm white', accent: 'light oak', worktop: 'white quartz', nearest_finish: 'matte-white', seen_other: ['velvet armchair'], lighting: 'soft daylight' };

// ─── 1) 계획 → 잡 값 ───

test('planForJob — 자리 · 바꿀 가구 · 그대로 둘 것 · 구성만 싣고, 안내로 끝난 계획은 null', () => {
  const p = planForJob(ENTRY, 'kitchen');
  assert.equal(p.item, 'sink');
  assert.equal(p.space, 'kitchen');
  assert.equal(p.mode, 'replace');
  assert.deepEqual(p.replace, { kind: 'kitchen', shape: 'straight', sink: { x: 0.3, y: 0.55 }, cooktop: { x: 0.5, y: 0.55 }, hood: null });
  assert.deepEqual(p.zone.map((b) => b.name), ['base run', 'wall cabinets']);
  assert.deepEqual(p.keep, [{ kind: 'refrigerator', poly: box(0.02, 0.2, 0.1, 0.85) }]);
  assert.equal(p.fingerprint, FP);
  assert.equal(planForJob({ ...ENTRY, check: { verdict: 'no_fit' } }), null);
  assert.equal(planForJob({ ...ENTRY, plan: { ...ENTRY.plan, fits: false } }), null);
  assert.equal(planForJob({ ...ENTRY, plan: { ...ENTRY.plan, zone: [] } }), null);
  assert.equal(planForJob(null), null);
  // 바꿀 가구를 못 찾으면 새 자리로
  assert.equal(planForJob({ ...ENTRY, plan: { ...ENTRY.plan, replace_id: 'zz' } }).mode, 'new');
});

// ─── 2) 지시문 ───

test('지시문 — 안내 그림 · 자리 목록 · 같은 자리 바꾸기 · 그대로 둘 것 · 창 · 손잡이 · 맺음, 참고 사진의 다른 가구 · 조명은 없다', () => {
  const p = planForJob(ENTRY, 'kitchen');
  const s = buildPlacePrompt({ ...WALL, style: STYLE, fingerprint: FP }, p);
  assert.ok(s.startsWith('Edit the first photo: build a built-in '));
  assert.ok(s.includes('exactly inside the area outlined in magenta in the second image'));
  assert.ok(s.includes('the magenta outline must not appear in the result'));
  assert.ok(s.includes('- base run: about 10–60 % across and 50–80 % down the frame'));
  assert.ok(s.includes('- wall cabinets: about 10–60 % across and 15–35 % down the frame'));
  assert.ok(s.includes('REPLACE: the existing kitchen inside the outlined area is removed'));
  assert.ok(s.includes('a straight run along one wall'));
  assert.ok(s.includes('the sink stays about 30 % across, the cooktop stays about 50 % across'));
  assert.ok(s.includes('KEEP AS THEY ARE'));
  assert.ok(s.includes('- refrigerator: about 2–10 % across'));
  assert.ok(s.includes('- w1: window on the main wall (tall window)'));
  assert.ok(s.includes('KEEP CLEAR'));
  assert.ok(s.includes('matte warm white flat-panel fronts'));
  assert.ok(s.includes('Countertop and worktop surfaces: white quartz.'));
  assert.ok(s.includes(FUSION_HANDLES_LINE));
  assert.ok(s.trimEnd().endsWith(FUSION_CLOSING_LINE));
  assert.ok(!s.includes('velvet') && !s.includes('soft daylight'));
  assert.ok(!/undefined|null/.test(s), s);
});

test('지시문 — TV장은 계획의 구성 문장, 세탁실 수납장도 구성 문장 · 세탁기는 그대로 둘 것', () => {
  const tv = planForJob(
    { ...ENTRY, item: 'tv', plan: { ...ENTRY.plan, mode: 'new', replace_id: null, keep: [], existing: [], composition: 'full', zone: [{ name: 'tv wall', poly: box(0.2, 0.1, 0.8, 0.9) }] } },
    'living'
  );
  const s = buildPlacePrompt({ ...WALL, style: STYLE, fingerprint: null }, tv);
  assert.ok(s.includes('a built-in TV wall unit in a living room (TV장)'));
  assert.ok(s.includes(`FURNITURE: a built-in TV wall unit in a living room: ${PLAN_COMPOSITIONS.tv.full}.`));
  assert.ok(s.includes('NEW: the new furniture stands against the wall facing the camera'));
  assert.ok(!s.includes('DEPTH:'), 'TV장은 연출컷 품목 밖이라 깊이 문장이 없다');

  const laundry = planForJob(
    { ...ENTRY, item: 'storage', plan: { ...ENTRY.plan, mode: 'new', replace_id: null, existing: [], keep: [{ id: 'k1', kind: 'washing machine', poly: box(0.3, 0.55, 0.5, 0.9) }], composition: 'above' } },
    'laundry'
  );
  const t = buildPlacePrompt({ ...WALL, style: STYLE, fingerprint: null }, laundry);
  assert.ok(t.includes(PLAN_COMPOSITIONS.laundry.above));
  assert.ok(t.includes('- washing machine: about 30–50 % across'));
  // 세탁실이 아닌 수납장은 구성 없이 품목 문단
  const plain = buildPlacePrompt({ ...WALL, style: STYLE, fingerprint: null }, { ...laundry, space: 'kids', composition: null });
  assert.ok(!plain.includes(PLAN_COMPOSITIONS.laundry.above));
});

// ─── 3) 안내 그림 · 맞추기 · 되붙이기 ───

/** 무늬 있는 그림 (맞추기가 잡을 수 있게) — x 를 dx(픽셀)만큼 민 것 */
function pattern(W, H, dx = 0, fill = null) {
  const d = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx = x - dx;
      const v = ((Math.floor(sx / 23) + Math.floor(y / 17)) % 2 ? 200 : 60) + ((sx * 3 + y * 5) % 40);
      const i = (y * W + x) * 4;
      const f = fill && fill(x, y);
      d[i] = f ? f[0] : v;
      d[i + 1] = f ? f[1] : v;
      d[i + 2] = f ? f[2] : v;
      d[i + 3] = 255;
    }
  }
  return { width: W, height: H, data: d };
}
const toJpeg = (img) => ({ base64: Buffer.from(jpeg.encode(img, 92).data).toString('base64'), mimeType: 'image/jpeg' });
const px = (j, x, y) => {
  const d = jpeg.decode(Buffer.from(j.base64, 'base64'), { useTArray: true });
  const i = (y * d.width + x) * 4;
  return [d.data[i], d.data[i + 1], d.data[i + 2]];
};

test('안내 그림 — 자리 다각형을 자홍 선으로, 바탕은 그대로', async () => {
  const room = toJpeg(pattern(400, 300));
  const canvas = await prepareGuideCanvas(room);
  const before = canvas.img.rgb.slice();
  const g = await drawZoneGuide(canvas, [{ name: 'a', poly: box(0.25, 0.25, 0.75, 0.75) }]);
  assert.equal(g.mimeType, 'image/png');
  assert.ok(g.base64.length > 100);
  assert.deepEqual(canvas.img.rgb, before, '바탕은 건드리지 않는다');
  assert.equal(await drawZoneGuide(canvas, []), null);
});

test('맞추기 — 결과가 옆으로 밀려 있으면 그만큼을 찾는다', () => {
  const W = 400;
  const H = 300;
  const room = pattern(W, H);
  const out = pattern(W, H, 8); // 결과가 오른쪽으로 8px(2 %) 밀림
  const R = { width: W, height: H, rgb: rgbOf(room) };
  const T = findAlignment(R, out, []);
  assert.ok(Math.abs(T.tx + 0.02) <= 0.006, JSON.stringify(T));
  assert.ok(Math.abs(T.sx - 1) <= 0.011 && Math.abs(T.ty) <= 0.006, JSON.stringify(T));
  assert.ok(T.diff_after < T.diff_before);
  const same = findAlignment(R, room, []);
  assert.deepEqual([same.sx, same.sy, same.tx, same.ty], [1, 1, 0, 0]);
});
function rgbOf(img) {
  const n = img.width * img.height;
  const out = new Uint8Array(n * 3);
  for (let k = 0; k < n; k++) {
    out[k * 3] = img.data[k * 4];
    out[k * 3 + 1] = img.data[k * 4 + 1];
    out[k * 3 + 2] = img.data[k * 4 + 2];
  }
  return out;
}

test('되붙이기 — 자리 안은 결과, 자리 밖 · 그대로 둘 것은 원본 (결과 틀 크기 그대로)', async () => {
  const W = 400;
  const H = 300;
  const room = toJpeg(pattern(W, H));
  // 결과: 자리 근처를 빨갛게(가구), 자리 밖 위쪽은 살짝 어둡게 다시 그린 그림 — 자리 밖은 원본으로 돌아와야 한다
  const out = toJpeg(pattern(W, H, 0, (x, y) => (x >= 100 && x < 300 && y >= 75 && y < 225 ? [220, 30, 30] : y < 60 ? [40, 40, 40] : null)));
  const plan = { zone: [{ name: 'a', poly: box(0.3, 0.3, 0.7, 0.7) }], keep: [{ kind: 'washer', poly: box(0.45, 0.45, 0.55, 0.55) }] };
  const r = await placeResult(room, out, plan);
  assert.ok(r && r.image.mimeType === 'image/jpeg');
  const inZone = px(r.image, 140, 100); // 35 %, 33 %
  assert.ok(inZone[0] > 180 && inZone[1] < 80, `자리 안 = 결과 ${inZone}`);
  const outside = px(r.image, 20, 20);
  const orig = px(room, 20, 20);
  assert.ok(Math.abs(outside[0] - orig[0]) < 25 && Math.abs(outside[1] - orig[1]) < 25, `자리 밖 = 원본 ${outside} / ${orig}`);
  const kept = px(r.image, 200, 150);
  const origK = px(room, 200, 150);
  assert.ok(Math.abs(kept[1] - origK[1]) < 25, `그대로 둘 것 = 원본 ${kept} / ${origK}`);
  assert.equal(await placeResult(room, { ...out, mimeType: 'image/png' }, plan), null);
  // 사진 전체를 한 색으로 다시 그렸으면 견줄 것이 없다 — 옮기지 않고 그대로 되붙인다
  const flat = await placeResult(room, toJpeg(pattern(W, H, 0, () => [220, 30, 30])), plan);
  assert.deepEqual([flat.align.sx, flat.align.sy, flat.align.tx, flat.align.ty, flat.align.moved], [1, 1, 0, 0, false]);
  const o2 = px(flat.image, 20, 20);
  assert.ok(Math.abs(o2[0] - orig[0]) < 25, `자리 밖 = 원본 ${o2} / ${orig}`);
});

// ─── 4) 잡 ───

const ROW_ID = '22222222-2222-4222-8222-222222222222';
/** database/migrations/0000_baseline.sql generations_status_check */
const DB_STATUSES = ['queued', 'analyzing', 'rendering', 'qc', 'variants', 'done', 'failed'];
const USER_ID = '11111111-1111-4111-8111-111111111111';
const ENV = { GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'c', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's', GENERATIONS_BUCKET: 'generations' };
const ROOM_JPEG = Buffer.from(jpeg.encode(pattern(400, 300), 85).data);
const SAME = { openings: [{ id: 'w1', status: 'found', quad: [[260, 60], [320, 60], [320, 165], [260, 165]] }], corners: [], extra_openings: [], issues: [], note: 'same' };

let calls;
let realFetch;
const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function install(o = {}) {
  calls = { image: [], text: [], claude: [], patched: [], uploads: [] };
  let drawN = 0;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://api.anthropic.com/')) {
      const body = JSON.parse(init.body);
      const text = body.messages[0].content.at(-1).text;
      const kind = text.startsWith('This is a style reference photo') ? 'ref' : text.startsWith('The FIRST image is the original photo') ? 'check' : text.startsWith('This photo of a room may contain patches') ? 'blur' : 'other';
      calls.claude.push({ kind, model: body.model });
      const ans = kind === 'ref' ? STYLE : kind === 'blur' ? (o.blur || { patches: [] }) : SAME;
      return jsonRes({ id: 'm', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text: JSON.stringify(ans) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });
    }
    if (u.includes('/storage/v1/object/')) {
      if ((init.method || 'GET') === 'POST') {
        calls.uploads.push(u.split('/generations/')[1]);
        return jsonRes({ Key: 'ok' });
      }
      return new Response(ROOM_JPEG, { headers: { 'Content-Type': 'image/jpeg' } });
    }
    if (u.includes('/rest/v1/rpc/')) return jsonRes({});
    if (u.includes('/rest/v1/generations')) {
      if ((init.method || 'GET') === 'GET') return jsonRes([{ id: ROW_ID, options: {} }]);
      calls.patched.push(JSON.parse(init.body));
      return jsonRes([{ id: ROW_ID }]);
    }
    if (u.includes('generativelanguage.googleapis.com')) {
      const body = JSON.parse(init.body);
      const parts = body.contents[0].parts;
      if (body.generationConfig.responseModalities.length === 1) {
        calls.text.push(parts.at(-1).text);
        return jsonRes({ candidates: [{ content: { parts: [{ text: JSON.stringify({ wall_width_mm: 3000, wall_height_mm: 2400, confidence: 'medium', site_condition: 'finished' }) }] } }] });
      }
      drawN += 1;
      calls.image.push({ prompt: parts.at(-1).text, images: parts.filter((p) => p.inlineData).map((p) => p.inlineData.mimeType) });
      if ((o.failAll || (o.failFirst && drawN === 1))) return jsonRes({ candidates: [{ content: { parts: [{ text: 'sorry' }] }, finishReason: 'STOP' }] });
      return jsonRes({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: ROOM_JPEG.toString('base64') } }] } }] });
    }
    throw new Error(`unexpected fetch ${u}`);
  };
}
function fakeState() {
  const m = new Map();
  return { storage: { get: async (k) => m.get(k), put: async (k, v) => void m.set(k, structuredClone(v)), setAlarm: async () => {}, deleteAll: async () => m.clear(), deleteAlarm: async () => {} } };
}
const INPUTS = {
  room: { path: `gate/run/s01.jpg`, url: '', mime: 'image/jpeg' },
  refs: [{ path: `gate/run/r01.jpg`, url: '', mime: 'image/jpeg', role: 'style' }],
};
async function run(options) {
  const job = new GenerateJob(fakeState(), { ...ENV });
  await job.fetch(new Request('https://generate-job/start', { method: 'POST', body: JSON.stringify({ id: ROW_ID, userId: USER_ID, creditRef: null, category: 'sink', options, inputs: INPUTS, startedAt: Date.now() }) }));
  await job.alarm();
  return calls.patched.at(-1);
}
beforeEach(() => {
  realFetch = globalThis.fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const GATE_OPTS = (plan, extra = {}) => ({ mode: 'fusion', gate: true, internal_only: true, space: 'kitchen', categories: ['sink'], variants: false, gate_params: {}, plan, ...extra });

test('잡 — 지문 · 참고 사진을 다시 읽지 않고(캐시), 그림 모델에 두 장, 되붙인 1안, 자동 검수는 기록만', async () => {
  install();
  const last = await run(GATE_OPTS(planForJob(ENTRY, 'kitchen'), { ref_style: STYLE }));
  assert.equal(last.status, 'done');
  assert.equal(calls.text.length, 1, '방 크기는 지금 연출컷 질의 그대로');
  assert.deepEqual(calls.claude.map((c) => c.kind).sort(), ['blur', 'check'], '구조 지문 · 참고 사진은 읽지 않는다 (가림 흐림만 읽는다)');
  assert.equal(calls.image.length, 1);
  assert.deepEqual(calls.image[0].images, ['image/jpeg', 'image/png'], '현장 사진 + 자리 안내 그림');
  assert.ok(calls.image[0].prompt.startsWith('Edit the first photo: build a built-in'));
  const base = last.images[0];
  assert.equal(base.slot, 'base');
  assert.equal(base.passed, true);
  assert.equal(base.auto_record_only, true);
  assert.equal(base.draws, 1);
  assert.equal(base.path, `${USER_ID}/${ROW_ID}/a1.jpg`);
  assert.equal(base.raw_path, `${USER_ID}/${ROW_ID}/a1-raw.jpg`);
  assert.ok(base.align && base.align.sx > 0);
  assert.equal(base.structure.verdict, 'pass');
  assert.deepEqual(last.images.map((i) => i.slot), ['base'], '2 · 3안은 아직');
  assert.ok(last.quote && last.quote.total > 0);
  const wall = [...calls.patched].reverse().find((p) => p.wall_analysis).wall_analysis;
  assert.deepEqual([wall.fusion.placed, wall.fusion.item, wall.fusion.category_from, wall.fusion.style_from, wall.fusion.v], [true, 'sink', 'plan', 'run_cache', PLACE_PROMPT_VERSION]);
  // 상태는 DB 가 받는 값만 (generations_status_check) — 12-07 시범이 「placing」 으로 모두 막혔다
  const statuses = [...new Set(calls.patched.map((p) => p.status).filter(Boolean))];
  assert.ok(statuses.every((st) => DB_STATUSES.includes(st)), statuses.join(','));
  assert.ok(calls.patched.some((p) => p.step_label === '자리 밖을 원본으로 맞추는 중' && p.status === 'rendering'));
});

test('잡 — 두 번 다 못 그리면 실패로 닫고, 까닭을 행에 남긴다', async () => {
  install({ failAll: true });
  const last = await run(GATE_OPTS(planForJob(ENTRY, 'kitchen'), { ref_style: STYLE }));
  assert.equal(last.status, 'failed');
  assert.equal(calls.image.length, PLACE_MAX_DRAWS);
  const w = [...calls.patched].reverse().find((p) => p.wall_analysis && p.wall_analysis.fusion.attempts);
  assert.deepEqual(w.wall_analysis.fusion.attempts.map((a) => [a.n, a.error]), [
    [1, 'no image in response'],
    [2, 'no image in response'],
  ]);
});

test('잡 — 회차 캐시가 없으면 참고 사진을 한 번 읽는다 · TV장은 견적 없이', async () => {
  install();
  const tv = planForJob({ ...ENTRY, item: 'tv', plan: { ...ENTRY.plan, mode: 'new', replace_id: null, existing: [], keep: [], composition: 'low' } }, 'living');
  const last = await run(GATE_OPTS(tv, { space: 'living', categories: ['storage'] }));
  assert.equal(last.status, 'done');
  assert.deepEqual(calls.claude.map((c) => c.kind).sort(), ['blur', 'check', 'ref']);
  assert.equal(last.quote, null);
  assert.equal(last.images[0].label, 'TV장 · 1안');
  assert.ok(calls.image[0].prompt.includes(PLAN_COMPOSITIONS.tv.low));
});

test(`잡 — 그림이 안 나오면 한 번만 다시 (모두 ${PLACE_MAX_DRAWS}번)`, async () => {
  install({ failFirst: true });
  const last = await run(GATE_OPTS(planForJob(ENTRY, 'kitchen'), { ref_style: STYLE }));
  assert.equal(last.status, 'done');
  assert.equal(calls.image.length, 2);
  assert.equal(last.images[0].draws, 2);
  assert.equal(last.images[0].path, `${USER_ID}/${ROW_ID}/a2.jpg`);
  assert.equal(last.images[0].attempts[0].verdict, 'error');
});

test('자홍 선 지우기 — 그림 모델이 따라 그린 안내 선을 둘레 색으로 채운다, 다른 색은 그대로', () => {
  const W = 40;
  const H = 30;
  const data = new Uint8Array(W * H * 4);
  for (let k = 0; k < W * H; k++) {
    data[k * 4] = 120; data[k * 4 + 1] = 100; data[k * 4 + 2] = 80; data[k * 4 + 3] = 255;
  }
  // 세로 자홍 선 3px (실제 결과처럼 조금 흐린 자홍) + 빨간 점 하나(가구 색일 수 있다)
  for (let y = 0; y < H; y++) for (let x = 18; x < 21; x++) { const i = (y * W + x) * 4; data[i] = 235; data[i + 1] = 40; data[i + 2] = 225; }
  const red = (5 * W + 5) * 4;
  data[red] = 220; data[red + 1] = 30; data[red + 2] = 30;
  const n = eraseGuideLines({ width: W, height: H, data }, [{ x0: 0, x1: 1, y0: 0, y1: 1 }]);
  assert.equal(n, 7 * H, '찾은 선 3px 을 양쪽 2px 씩 넓혀 지운다');
  for (let y = 0; y < H; y++) for (let x = 18; x < 21; x++) { const i = (y * W + x) * 4; assert.ok(!isGuideMagenta(data[i], data[i + 1], data[i + 2]) && Math.abs(data[i] - 120) < 3, `${x},${y}`); }
  assert.deepEqual([data[red], data[red + 1], data[red + 2]], [220, 30, 30]);
  // 자리 상자 밖은 살피지 않는다 · 자홍이 너무 많으면 원래 색으로 보고 손대지 않는다
  const d2 = new Uint8Array(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) { const i = (y * W + 30) * 4; d2[i] = 230; d2[i + 1] = 20; d2[i + 2] = 230; }
  assert.equal(eraseGuideLines({ width: W, height: H, data: d2 }, [{ x0: 0, x1: 0.5, y0: 0, y1: 1 }]), 0);
  const d3 = new Uint8Array(W * H * 4);
  for (let k = 0; k < W * H; k++) { d3[k * 4] = 200; d3[k * 4 + 1] = 40; d3[k * 4 + 2] = 200; }
  assert.equal(eraseGuideLines({ width: W, height: H, data: d3 }, [{ x0: 0, x1: 1, y0: 0, y1: 1 }]), -1);
  assert.equal(d3[0], 200);
  // 12-07 시범 s24 에서 잰 색들
  for (const c of [[224, 0, 224], [160, 32, 160], [96, 32, 96], [192, 64, 128], [235, 180, 232]]) assert.equal(isGuideMagenta(...c), true, String(c));
  for (const c of [[220, 30, 30], [240, 225, 230], [120, 100, 80], [40, 40, 40], [180, 140, 170]]) assert.equal(isGuideMagenta(...c), false, String(c));
});

// ─── 5) 판 4 — 2-나 시범 ○ 8 / 20 뒤 (2026-12-07 대표님 답) ───

test('③ 지시문 — 요청 글에 유리 · 거울이 없으면 막힌 도어만, 있으면 그 줄을 빼고 · ④ 흐림 자리는 새로 그리라고', () => {
  const p = planForJob(ENTRY, 'kitchen');
  const plain = buildPlacePrompt({ ...WALL, style: STYLE, fingerprint: FP }, p);
  assert.ok(plain.includes('DOORS: every door and front is a solid, opaque panel'));
  assert.ok(!plain.includes('BLURRED PATCHES'));
  const asked = buildPlacePrompt({ ...WALL, style: STYLE, fingerprint: FP, request: '붙박이장은 유리 도어로 해 주세요' }, p);
  assert.ok(!asked.includes('DOORS:'));
  assert.ok(!buildPlacePrompt({ ...WALL, style: STYLE, fingerprint: FP, request: 'mirror doors please' }, p).includes('DOORS:'));
  const blurred = buildPlacePrompt({ ...WALL, style: STYLE, fingerprint: FP, blur: [box(0, 0.4, 0.15, 0.6)] }, p);
  assert.ok(blurred.includes('BLURRED PATCHES'));
  assert.ok(blurred.includes('- about 0–15 % across and 40–60 % down the frame'));
  assert.ok(blurred.trimEnd().endsWith(FUSION_CLOSING_LINE));
  assert.ok(!/undefined|null/.test(blurred), blurred);
});

test('④ 흐림 읽기 — 질의 · 픽셀 → 비율 볼록 다각형, 너무 작은 것 · 사진 대부분이면 버린다', () => {
  const size = { width: 1000, height: 800 };
  assert.ok(buildBlurPrompt(size).includes('1000 x 800 pixels'));
  const ps = parseBlur({ patches: [{ outline: [[0, 320], [150, 320], [150, 480], [0, 480]] }, { outline: [[10, 10], [12, 10], [12, 12]] }, { outline: [[1, 2]] }] }, size);
  assert.equal(ps.length, 1);
  assert.deepEqual(ps[0].map((q) => [q.x, q.y]).sort(), [[0, 0.4], [0, 0.6], [0.15, 0.4], [0.15, 0.6]]);
  assert.deepEqual(parseBlur({ patches: [{ outline: [[0, 0], [1000, 0], [1000, 800], [0, 800]] }] }, size), [], '사진 전체가 흐린 것은 가림이 아니다');
  assert.deepEqual(parseBlur(null, size), []);
  assert.deepEqual(parseBlur({ patches: 'x' }, size), []);
});

test('① 안내 그림 — 사진 가장자리를 따라가는 변은 그리지 않는다', async () => {
  assert.equal(onFrameEdge({ x: 0, y: 0.2 }, { x: 0, y: 0.8 }), true);
  assert.equal(onFrameEdge({ x: 1, y: 0.2 }, { x: 0.999, y: 0.8 }), true);
  assert.equal(onFrameEdge({ x: 0, y: 0.2 }, { x: 0.5, y: 0.2 }), false);
  const room = toJpeg(pattern(400, 300, 0, () => [128, 128, 128]));
  const canvas = await prepareGuideCanvas(room);
  const g = await drawZoneGuide(canvas, [{ name: 'a', poly: box(0, 0.25, 0.5, 0.75) }]);
  const png = await decodePng(g.base64);
  const at = (x, y) => png.data.slice((y * png.width + x) * 4, (y * png.width + x) * 4 + 3);
  const left = at(1, Math.round(png.height / 2));
  const right = at(Math.round(png.width / 2), Math.round(png.height / 2));
  assert.ok(!isGuideMagenta(left[0], left[1], left[2]), `왼쪽 끝은 선 없음 ${left}`);
  assert.ok(isGuideMagenta(right[0], right[1], right[2]), `안쪽 변은 자홍 ${right}`);
});
/** encodePng(필터 없음 · RGB 8bit)가 만든 PNG 만 푼다 → { width, height, data(RGBA) } */
async function decodePng(b64) {
  const { inflateSync } = await import('node:zlib');
  const buf = Buffer.from(b64, 'base64');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const idat = [];
  for (let o = 8; o < buf.length; ) {
    const len = buf.readUInt32BE(o);
    if (buf.toString('latin1', o + 4, o + 8) === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * (width * 3 + 1) + 1 + x * 3;
      data.set([raw[i], raw[i + 1], raw[i + 2], 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

test('① 되붙이기 — 자리 안 가구에서 이어져 바뀐 곳(위로 천장까지)은 결과를 살리고, 창 · 따로 떨어진 바뀐 곳은 원본', async () => {
  const W = 400;
  const H = 300;
  const room = toJpeg(pattern(W, H));
  // 결과: 자리(가로 30–70 %, 세로 40–80 %) 안의 가구가 위로 천장(세로 5 %)까지 이어짐 · 창(가로 75–90 %, 세로 10–40 %) 안도 바뀜 · 왼쪽 위 따로 떨어진 얼룩
  const FUR = [200, 40, 40];
  const out = toJpeg(
    pattern(W, H, 0, (x, y) =>
      x >= 120 && x < 280 && y >= 15 && y < 240 ? FUR : x >= 300 && x < 360 && y >= 30 && y < 120 ? [40, 200, 40] : x >= 10 && x < 40 && y >= 10 && y < 40 ? [40, 40, 200] : null,
    ),
  );
  const plan = {
    zone: [{ name: 'a', poly: box(0.3, 0.4, 0.7, 0.8) }],
    keep: [],
    fingerprint: { openings: [{ id: 'w1', kind: 'window', quad: box(0.74, 0.08, 0.92, 0.42) }] },
  };
  const r = await placeResult(room, out, plan);
  const up = px(r.image, 200, 75); // 자리 위 (세로 25 %) — 이어진 가구
  assert.ok(up[0] > 170 && up[1] < 90, `이어진 가구는 결과 ${up}`);
  const win = px(r.image, 330, 70);
  const origWin = px(room, 330, 70);
  assert.ok(Math.abs(win[1] - origWin[1]) < 30, `창 안은 원본 ${win} / ${origWin}`);
  const spot = px(r.image, 25, 25);
  const origSpot = px(room, 25, 25);
  assert.ok(Math.abs(spot[2] - origSpot[2]) < 30, `떨어진 얼룩은 원본 ${spot} / ${origSpot}`);
  assert.ok(r.align.extend.share > 0 && !r.align.extend.skipped, JSON.stringify(r.align.extend));
});

test('① 되붙이기 — 자리 둘레를 다 다시 그렸으면(이어 받기가 자리보다 크면) 이어 받지 않는다', async () => {
  const W = 400;
  const H = 300;
  const room = toJpeg(pattern(W, H));
  const out = toJpeg(pattern(W, H, 0, () => [200, 40, 40]));
  const plan = { zone: [{ name: 'a', poly: box(0.45, 0.45, 0.55, 0.55) }], keep: [] };
  const r = await placeResult(room, out, plan);
  assert.equal(r.align.extend.skipped, 'too_much');
  assert.ok(r.align.extend.share > PLACE_EXTEND_MAX);
  const o = px(r.image, 20, 20);
  const orig = px(room, 20, 20);
  assert.ok(Math.abs(o[0] - orig[0]) < 25, `자리 밖 = 원본 ${o} / ${orig}`);
});

test('④ 되붙이기 — 가림 흐림 자리는 그대로 둘 것 위라도 결과', async () => {
  const W = 400;
  const H = 300;
  const room = toJpeg(pattern(W, H));
  const out = toJpeg(pattern(W, H, 0, (x, y) => (x >= 20 && x < 80 && y >= 200 && y < 260 ? [30, 30, 220] : x >= 120 && x < 280 && y >= 90 && y < 210 ? [200, 40, 40] : null)));
  const plan = { zone: [{ name: 'a', poly: box(0.3, 0.3, 0.7, 0.7) }], keep: [{ kind: 'refrigerator', poly: box(0.02, 0.6, 0.25, 0.95) }] };
  const r = await placeResult(room, out, plan, { blur: [box(0.05, 0.67, 0.2, 0.87)] });
  const b = px(r.image, 50, 230);
  assert.ok(b[2] > 170 && b[0] < 90, `흐림 자리 = 결과 ${b}`);
  assert.equal(r.align.blur, 1);
});

test('④ 잡 — 가림 흐림을 Haiku 로 한 번 읽어 기록하고 지시문에 싣는다', async () => {
  install({ blur: { patches: [{ outline: [[0, 120], [60, 120], [60, 180], [0, 180]] }] } });
  const last = await run(GATE_OPTS(planForJob(ENTRY, 'kitchen'), { ref_style: STYLE }));
  assert.equal(last.status, 'done');
  const blurCall = calls.claude.find((c) => c.kind === 'blur');
  assert.ok(/haiku/i.test(blurCall.model), blurCall.model);
  const wall = [...calls.patched].reverse().find((p) => p.wall_analysis).wall_analysis;
  assert.equal(wall.fusion.blur.length, 1);
  assert.ok(calls.image[0].prompt.includes('BLURRED PATCHES'));
  assert.ok(calls.image[0].prompt.includes('DOORS: every door and front is a solid, opaque panel'));
});

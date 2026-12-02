/**
 * 퓨전 잡 (src/fusion.js — options.mode 'fusion', 세간AI 공간 연출컷 계획 1단계).
 *
 * 고정하는 것:
 *   1) 한 바퀴: 읽기(방 크기 Gemini + 구조 지문 · 참고 사진 Claude) → 1안은 현장 사진 한 장 + 온도 0.2 →
 *      구조 검수(원본 · 결과 두 장) → 2 · 3안(지금 추천안 지시문, 가구 밖은 1안으로 되붙임) → done
 *   2) 구조가 틀어지면 고침 문장을 붙여 다시 그리고, **다시 그린 그림도 검수한다**
 *   3) 끝내 통과하지 못하면 — 잡을 다시 돌리지 않고 실패 + 환불, 사유는 한글. 관문 행(options.gate)은 가장 나은 장을
 *      판정과 함께 완료로 내보내고 색 바꿈은 그리지 않는다
 *   4) 검수가 못 돌면 통과가 아니다 — 검수만 한 번 더, 그래도 못 돌면 근거 없이 다시 그리지 않는다
 *   5) 참고 사진을 못 읽으면 그림을 그리지 않고 끝낸다
 *   6) 통과하기 전의 그림은 결과(images)에 올라가지 않는다
 *
 * Supabase · Gemini · Claude 는 전부 global fetch 로 나가므로 fetch 하나만 갈아 끼운다. DO storage 는 Map 으로.
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { GenerateJob } from '../src/job.js';
import { FINISHES, buildVariantPrompt } from '../src/prompts.js';
import { FUSION_TEMPERATURE, attemptFixCodes, attemptPassed, bestAttempt, structureModel } from '../src/fusion.js';
import { FUSION_FIXES } from '../src/fusion-prompts.js';
import { FUSION_ACTIONS, FUSION_CAUSES } from '../src/fusion-guide.js';

const ROW_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const ENV = {
  GEMINI_API_KEY: 'test-key',
  ANTHROPIC_API_KEY: 'test-claude',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  GENERATIONS_BUCKET: 'generations',
};

/** 진짜 JPEG (구조 검수는 그림을 풀어 줄인다) — 400 × 300 */
const W = 400;
const H = 300;
const JPEG = Buffer.from(jpeg.encode({ data: Buffer.alloc(W * H * 4, 190), width: W, height: H }, 80).data);
const JPEG_B64 = JPEG.toString('base64');

const rect = (x0, y0, x1, y1) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const SITE = {
  openings: [{ id: 'w1', kind: 'window', wall: 'right', flag: 'visible', label: 'tall window', quad: rect(260, 60, 330, 170) }],
  corners: [
    { id: 'c1', top: [60, 30], bottom: [60, 250] },
    { id: 'c2', top: [350, 30], bottom: [350, 250] },
  ],
  camera: 'center',
};
const STYLE = { category: 'wardrobe', fronts: 'matte warm white', accent: '', worktop: '', nearest_finish: 'matte-white', seen_other: ['velvet armchair'], lighting: 'soft daylight' };
const SAME = {
  openings: [{ id: 'w1', status: 'found', quad: rect(260, 60, 330, 170) }],
  corners: [
    { id: 'c1', status: 'found', top: [60, 30], bottom: [60, 250] },
    { id: 'c2', status: 'found', top: [350, 30], bottom: [350, 250] },
  ],
  extra_openings: [],
  issues: [],
  note: 'same',
};
const MOVED = { ...SAME, openings: [{ id: 'w1', status: 'found', quad: rect(200, 60, 270, 170) }], note: 'window moved' };
const MASK = { blocks: [{ name: 'wardrobe', outline: rect(70, 40, 250, 250) }] };

let calls;
let realFetch;

const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const claudeRes = (model, obj) =>
  jsonRes({ id: 'm', type: 'message', role: 'assistant', model, content: [{ type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } });

/**
 * @param {object} o
 * @param {object[]} [o.checks]   구조 검수 답 — 부를 때마다 차례로 (모자라면 마지막 것). 'error' 면 500
 * @param {object}   [o.style]    참고 분석 답
 * @param {object}   [o.site]     구조 지문 답 ('error' 면 500)
 */
function install(o = {}) {
  const checks = o.checks || [SAME];
  calls = { image: [], text: [], claude: [], patched: [], uploads: [], reads: [], refunds: 0 };
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://api.anthropic.com/')) {
      const body = JSON.parse(init.body);
      const content = body.messages[0].content;
      const text = content.at(-1).text;
      const kind = text.startsWith('This is a photo of a room')
        ? 'site'
        : text.startsWith('This is a style reference photo')
          ? 'ref'
          : text.startsWith('The FIRST image is the original photo')
            ? 'check'
            : 'mask';
      const n = calls.claude.filter((c) => c.kind === kind).length;
      calls.claude.push({ kind, model: body.model, images: content.filter((c) => c.type === 'image').length, text, schema: body.output_config.format.schema });
      const ans = kind === 'site' ? o.site || SITE : kind === 'ref' ? o.style || STYLE : kind === 'check' ? checks[Math.min(n, checks.length - 1)] : MASK;
      if (ans === 'error') return jsonRes({ type: 'error', error: { type: 'api_error', message: 'boom' } }, 500);
      return claudeRes(body.model, ans);
    }
    if (u.includes('/storage/v1/object/')) {
      if ((init.method || 'GET') === 'POST') {
        calls.uploads.push(u.split('/generations/')[1]);
        return jsonRes({ Key: 'ok' });
      }
      calls.reads.push(u.split('/').pop());
      return new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg' } });
    }
    if (u.includes('/rest/v1/rpc/refund_credit_svc')) {
      calls.refunds += 1;
      return jsonRes({ ok: true });
    }
    if (u.includes('/rest/v1/generations')) {
      if ((init.method || 'GET') === 'GET') return jsonRes([{ id: ROW_ID, options: {} }]);
      calls.patched.push(JSON.parse(init.body));
      return jsonRes([{ id: ROW_ID }]);
    }
    if (u.includes('generativelanguage.googleapis.com')) {
      const body = JSON.parse(init.body);
      const parts = body.contents[0].parts;
      const prompt = parts.at(-1).text;
      if (body.generationConfig.responseModalities.length === 1) {
        calls.text.push(prompt);
        return jsonRes({
          candidates: [{ content: { parts: [{ text: JSON.stringify({ wall_width_mm: 3200, wall_height_mm: 2400, confidence: 'medium', site_condition: 'finished', room_brief: 'bright dressing room' }) }] } }],
        });
      }
      calls.image.push({ prompt, config: body.generationConfig, images: parts.filter((p) => p.inlineData).length });
      return jsonRes({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/jpeg', data: JPEG_B64 } }] } }] });
    }
    throw new Error(`unexpected fetch ${u}`);
  };
}

function fakeState() {
  const m = new Map();
  return {
    storage: {
      get: async (k) => m.get(k),
      put: async (k, v) => void m.set(k, structuredClone(v)),
      setAlarm: async () => {},
      deleteAll: async () => m.clear(),
      deleteAlarm: async () => {},
    },
  };
}

const INPUTS = {
  room: { path: `${USER_ID}/${ROW_ID}/room.jpg`, url: 'u', mime: 'image/jpeg' },
  refs: [{ path: `${USER_ID}/${ROW_ID}/ref-1.jpg`, url: 'u', mime: 'image/jpeg', role: 'style' }],
};
const OPTIONS = { mode: 'fusion', space: 'dressroom', categories: ['wardrobe', 'vanity'] };

async function run(options = OPTIONS, inputs = INPUTS) {
  const job = new GenerateJob(fakeState(), { ...ENV });
  await job.fetch(
    new Request('https://generate-job/start', {
      method: 'POST',
      body: JSON.stringify({ id: ROW_ID, userId: USER_ID, creditRef: 'credit-1', category: options.categories[0], options, inputs, startedAt: Date.now() }),
    })
  );
  await job.alarm();
  return calls.patched.at(-1);
}
const lastWith = (key) => [...calls.patched].reverse().find((p) => p[key] !== undefined);
const kinds = () => calls.claude.map((c) => c.kind);

beforeEach(() => {
  realFetch = globalThis.fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

// ─── 1) 한 바퀴 ───

test('한 바퀴: 읽기 → 1안(현장 사진 한 장 · 온도 0.2) → 구조 검수 → 2 · 3안 → done', async () => {
  install();
  const last = await run();
  assert.equal(last.status, 'done');
  assert.equal(last.step_label, '완료');
  assert.equal(last.error, null);

  // 읽기 — 방 크기는 Gemini(지금 연출컷과 같은 질의), 구조 지문 · 참고 사진은 Claude
  assert.equal(calls.text.length, 1);
  assert.ok(calls.text[0].startsWith('Measure and describe'));
  assert.deepEqual(kinds().slice(0, 2).sort(), ['ref', 'site']);
  const ref = calls.claude.find((c) => c.kind === 'ref');
  assert.deepEqual(ref.schema.properties.category.enum, ['wardrobe', 'vanity', 'none'], '품목은 요청 목록 안에서만');
  const wall = lastWith('wall_analysis');
  assert.equal(wall.category, 'wardrobe');
  assert.equal(wall.wall_analysis.wallW, 3200);
  assert.deepEqual(
    [wall.wall_analysis.fusion.category, wall.wall_analysis.fusion.category_from, wall.wall_analysis.fusion.space, wall.wall_analysis.fusion.style.fronts],
    ['wardrobe', 'reference', 'dressroom', 'matte warm white']
  );
  assert.equal(wall.wall_analysis.fusion.fingerprint.openings[0].id, 'w1');

  // 1안 — 현장 사진 한 장만(참고 사진은 붙이지 않는다), 온도 0.2, 참고 사진의 색은 글로
  const first = calls.image[0];
  assert.equal(first.images, 1);
  assert.equal(first.config.temperature, FUSION_TEMPERATURE);
  assert.equal(first.config.imageConfig.aspectRatio, '4:3');
  assert.ok(first.prompt.startsWith('Edit the first photo: add a built-in 붙박이장 (wardrobe)'));
  assert.ok(first.prompt.includes('matte warm white flat-panel fronts'));
  assert.ok(first.prompt.includes('- w1: window on the right wall (tall window)'));
  assert.ok(!first.prompt.includes('velvet') && !first.prompt.includes('soft daylight'), '참고 사진의 다른 가구 · 조명은 넣지 않는다');
  assert.ok(!first.prompt.includes('FIX ('));

  // 구조 검수 — 원본 · 결과 두 장
  const check = calls.claude.find((c) => c.kind === 'check');
  assert.equal(check.images, 2);

  // 결과 — 1안 통과, 색 바꿈 둘(지금 추천안 지시문 그대로, 1안과 가까운 색은 빼고), 가구 밖은 1안으로 되붙임
  assert.deepEqual(last.images.map((i) => i.slot), ['base', 'v1', 'v2']);
  const base = last.images[0];
  assert.deepEqual([base.label, base.passed, base.draws, base.structure.verdict], ['붙박이장 · 1안', true, 1, 'pass']);
  assert.equal(base.path, `${USER_ID}/${ROW_ID}/a1.jpg`);
  assert.equal(calls.image.length, 3);
  for (const v of last.images.slice(1)) {
    const f = FINISHES.find((k) => k.key === v.finish_key);
    assert.notEqual(v.finish_key, 'matte-white');
    assert.ok(calls.image.slice(1).some((c) => c.prompt === buildVariantPrompt(f) && c.images === 1));
    assert.equal(v.pasted, true);
  }
  assert.ok(last.quote && last.quote.total > 0);
  assert.equal(calls.refunds, 0);
});

test('참고 사진에 목록 안의 품목이 없으면 목록의 첫 품목을 그린다 (임시 기본값)', async () => {
  install({ style: { ...STYLE, category: 'none' } });
  const last = await run({ ...OPTIONS, variants: false });
  assert.equal(last.status, 'done');
  const f = lastWith('wall_analysis').wall_analysis.fusion;
  assert.deepEqual([f.category, f.category_from], ['wardrobe', 'default']);
  assert.deepEqual(last.images.map((i) => i.slot), ['base'], 'variants:false 면 1안만');
  assert.equal(calls.image.length, 1);
});

// ─── 2) 다시 그리기 ───

test('구조가 틀어지면 고침 문장을 붙여 다시 그리고, 다시 그린 그림도 검수한다', async () => {
  install({ checks: [MOVED, SAME] });
  const last = await run({ ...OPTIONS, variants: false });
  assert.equal(last.status, 'done');
  assert.equal(calls.image.length, 2);
  assert.ok(calls.image[1].prompt.includes(`FIX (the previous attempt failed these checks):\n- ${FUSION_FIXES.moved}`));
  assert.equal(calls.claude.filter((c) => c.kind === 'check').length, 2, '다시 그린 그림도 검수');
  const base = last.images[0];
  assert.deepEqual([base.passed, base.draws, base.path], [true, 2, `${USER_ID}/${ROW_ID}/a2.jpg`]);
  assert.deepEqual(base.attempts.map((a) => [a.n, a.verdict, a.codes]), [
    [1, 'fail', ['moved']],
    [2, 'pass', []],
  ]);
  // 다시 그리는 동안 화면 글
  assert.ok(calls.patched.some((p) => p.step_label === '창문 · 문 자리를 맞춰 다시 그리는 중'), '왜 다시 그리는지 알린다');
  // 통과하기 전의 그림은 결과에 올라가지 않는다
  const firstImages = calls.patched.find((p) => Array.isArray(p.images));
  assert.equal(firstImages.images[0].path, `${USER_ID}/${ROW_ID}/a2.jpg`);
});

// ─── 3) 끝내 통과하지 못할 때 ───

test('끝내 통과하지 못하면 잡을 다시 돌리지 않고 실패 + 환불 — 사유는 한글', async () => {
  install({ checks: [MOVED] });
  const last = await run();
  assert.equal(calls.image.length, 3, '그림은 세 장까지');
  assert.equal(calls.claude.filter((c) => c.kind === 'check').length, 3);
  const failed = calls.patched.find((p) => p.status === 'failed');
  assert.ok(failed, '실패로 닫는다');
  assert.equal(failed.error, `${FUSION_CAUSES.openings.cause} ${FUSION_ACTIONS.step_back}`);
  assert.equal(failed.step_label, '생성 실패');
  assert.equal(calls.refunds, 1);
  assert.deepEqual(last, { credit_refunded: true });
  assert.ok(!calls.patched.some((p) => Array.isArray(p.images)), '통과하지 못한 그림은 결과에 올라가지 않는다');
  // 왜 떨어졌는지는 행에 남는다
  const rec = [...calls.patched].reverse().find((p) => p.wall_analysis && p.wall_analysis.fusion.attempts);
  assert.equal(rec.wall_analysis.fusion.attempts.length, 3);
  // 까닭과 고객이 할 일도 행에 남는다 (화면이 비서 창으로 보여 준다)
  const g = rec.wall_analysis.fusion.guidance;
  assert.deepEqual([g.code, g.cause, g.actions.map((a) => a.key)], ['openings', FUSION_CAUSES.openings.cause, ['step_back']]);
  assert.equal(rec.wall_analysis.wallW, 3200, '방 분석은 그대로 둔다');
});

test('관문 행(options.gate)은 가장 나은 장을 판정과 함께 완료로 내보낸다 — 색 바꿈은 그리지 않고 환불도 없다', async () => {
  install({ checks: [MOVED] });
  const last = await run({ ...OPTIONS, gate: true });
  assert.equal(last.status, 'done');
  assert.deepEqual(last.images.map((i) => i.slot), ['base']);
  const base = last.images[0];
  assert.deepEqual([base.passed, base.draws, base.structure.verdict, base.structure.issues[0].code], [false, 3, 'fail', 'moved']);
  assert.equal(base.guidance.code, 'openings', '고객에게 나갔을 안내도 같이 남긴다');
  assert.equal(calls.image.length, 3);
  assert.equal(calls.refunds, 0);
});

test('관문 회차가 준 값 — 허용 오차 · 온도 · 구조 모델(목록 안일 때만)', async () => {
  install({ checks: [MOVED] });
  // 창이 15 % 옮겨졌어도 허용 오차를 20 % 로 주면 통과
  const last = await run({ ...OPTIONS, gate: true, variants: false, gate_params: { tol: { move: 0.2 }, temperature: 0.4, structure_model: 'claude-haiku-5-5' } });
  assert.equal(last.images[0].passed, true);
  assert.equal(calls.image[0].config.temperature, 0.4);
  assert.equal(calls.claude.find((c) => c.kind === 'site').model, 'claude-haiku-5-5');
  assert.equal(calls.claude.find((c) => c.kind === 'check').model, 'claude-haiku-5-5');
  assert.equal(structureModel({}, { gate_params: { structure_model: 'gpt-x' } }), 'claude-fable-5-2');
  // 관문 행이 아니면 회차 값은 읽지 않는다
  install({ checks: [MOVED, SAME] });
  await run({ ...OPTIONS, variants: false, gate_params: { tol: { move: 0.2 }, temperature: 0.9 } });
  assert.equal(calls.image[0].config.temperature, FUSION_TEMPERATURE);
  assert.equal(calls.image.length, 2);
});

// ─── 4) 검수가 못 돌 때 ───

test('검수가 못 돌면 통과가 아니다 — 검수만 한 번 더, 그래도 못 돌면 다시 그리지 않고 끝낸다', async () => {
  install({ checks: ['error'] });
  await run();
  assert.equal(calls.image.length, 1, '근거 없이 다시 그리지 않는다');
  const failed = calls.patched.find((p) => p.status === 'failed');
  assert.equal(failed.error, `${FUSION_CAUSES.check_unavailable.cause} ${FUSION_ACTIONS.retry_later}`);
  assert.equal(calls.refunds, 1);
});

test('구조 지문을 못 읽어도 그림은 그린다 — 판정은 「확인 못 함」으로 남는다 (관문 행)', async () => {
  install({ site: 'error' });
  const last = await run({ ...OPTIONS, gate: true });
  assert.equal(last.status, 'done');
  const base = last.images[0];
  assert.deepEqual([base.passed, base.structure.verdict, base.structure.reason, base.draws], [false, 'unchecked', 'no_fingerprint', 1]);
  assert.ok(lastWith('wall_analysis').wall_analysis.fusion.fingerprint_error);
  assert.ok(!calls.image[0].prompt.includes('STRUCTURE'));
});

// ─── 5) 참고 사진 ───

test('참고 사진의 문 색을 못 읽으면 그림을 그리지 않고 끝낸다 — 실패 + 환불', async () => {
  install({ style: { ...STYLE, fronts: '' } });
  await run();
  assert.equal(calls.image.length, 0);
  const failed = calls.patched.find((p) => p.status === 'failed');
  assert.equal(failed.error, `${FUSION_CAUSES.no_reference.cause} ${FUSION_ACTIONS.new_reference}`);
  assert.equal(lastWith('wall_analysis').wall_analysis.fusion.guidance.code, 'no_reference');
  assert.equal(calls.refunds, 1);
});

test('참고 사진 없이 온 잡도 그림을 그리지 않고 끝낸다', async () => {
  install();
  await run(OPTIONS, { ...INPUTS, refs: [] });
  assert.equal(calls.image.length, 0);
  assert.equal(calls.patched.find((p) => p.status === 'failed').error, `${FUSION_CAUSES.no_reference.cause} ${FUSION_ACTIONS.new_reference}`);
});

// ─── 시작 시각 (관문이 100조합을 어긋나게 띄운다) ───

test('잡 시작: startAt 이 한 시간 안의 앞날이면 그때, 아니면 바로', async () => {
  const alarms = [];
  const state = fakeState();
  state.storage.setAlarm = async (t) => void alarms.push(t);
  const start = async (startAt) => {
    const job = new GenerateJob(state, { ...ENV });
    await job.fetch(new Request('https://generate-job/start', { method: 'POST', body: JSON.stringify({ id: ROW_ID, userId: USER_ID, options: OPTIONS, inputs: INPUTS, startAt }) }));
    return alarms.at(-1);
  };
  const now = Date.now();
  assert.equal(await start(now + 90_000), now + 90_000);
  for (const bad of [undefined, 'x', now - 5000, now + 2 * 60 * 60_000]) {
    const at = await start(bad);
    assert.ok(at >= now && at < now + 5000, String(bad));
  }
});

// ─── 순수 도우미 ───

test('attemptPassed · attemptFixCodes · bestAttempt', () => {
  const pass = { n: 2, structure: { verdict: 'pass', issues: [] }, rules: [] };
  const moved = { n: 1, structure: { verdict: 'fail', issues: [{ code: 'moved' }, { code: 'moved' }, { code: 'covered' }] }, rules: ['handles'] };
  const two = { n: 3, structure: { verdict: 'fail', issues: [{ code: 'removed' }] }, rules: [] };
  const unchecked = { n: 4, structure: { verdict: 'unchecked', issues: [] }, rules: [] };
  assert.equal(attemptPassed(pass), true);
  assert.equal(attemptPassed({ ...pass, rules: ['text'] }), false, '규칙 코드가 있으면 통과가 아니다');
  assert.equal(attemptPassed(unchecked), false);
  assert.deepEqual(attemptFixCodes(moved), ['moved', 'covered', 'handles']);
  // 불통과 코드가 가장 적은 것, 같으면 나중 것 — 확인 못 한 것은 맨 뒤
  assert.equal(bestAttempt([moved, two, unchecked]).n, 3);
  assert.equal(bestAttempt([two, { ...two, n: 5 }]).n, 5);
  assert.equal(bestAttempt([unchecked]).n, 4);
  assert.equal(bestAttempt([]), null);
});

// ─── 창문 규칙 (2026-12-02 대표님) ───

const HIDDEN = { ...SAME, openings: [{ id: 'w1', status: 'hidden_by_furniture', quad: [] }], note: 'window hidden' };

test('창문을 가린 그림은 불통과 — 가리지 않게 다시 그린다 (요청 글이 없을 때)', async () => {
  install({ checks: [HIDDEN, SAME] });
  const last = await run({ ...OPTIONS, variants: false });
  assert.equal(last.status, 'done');
  assert.equal(calls.image.length, 2);
  assert.ok(calls.claude.find((c) => c.kind === 'site').text.includes('cover — the customer left no note'));
  assert.ok(calls.image[0].prompt.includes('KEEP CLEAR:'));
  assert.ok(calls.image[1].prompt.includes(`- ${FUSION_FIXES.covered}`));
  assert.ok(calls.patched.some((p) => p.step_label === '창문을 가리지 않게 다시 그리는 중'));
  assert.deepEqual(lastWith('wall_analysis').wall_analysis.fusion.cover, []);
});

test('끝내 창문을 가리면 — 까닭과 할 일: 요청 글에 적거나 다른 벽으로', async () => {
  install({ checks: [HIDDEN] });
  await run({ ...OPTIONS, variants: false });
  const failed = calls.patched.find((p) => p.status === 'failed');
  assert.equal(failed.error, `${FUSION_CAUSES.covered.cause} ${FUSION_ACTIONS.say_cover}`);
  const g = [...calls.patched].reverse().find((p) => p.wall_analysis && p.wall_analysis.fusion.guidance).wall_analysis.fusion.guidance;
  assert.deepEqual(g.actions.map((a) => a.key), ['say_cover', 'other_wall']);
  assert.equal(calls.refunds, 1);
});

test('고객이 「창문을 가려 주세요」라고 하면 그 창은 가린 채로 한 번에 통과한다', async () => {
  install({ site: { ...SITE, cover: ['w1'] }, checks: [HIDDEN] });
  const last = await run({ ...OPTIONS, variants: false, customer_request: '창문을 가리고 벽 전체로 해주세요' });
  assert.equal(last.status, 'done');
  assert.equal(calls.image.length, 1, '다시 그리지 않는다');
  // 고객 글은 구조를 읽는 질의에만, 자료로 실린다 — 그림 지시문에는 싣지 않는다
  assert.ok(calls.claude.find((c) => c.kind === 'site').text.includes('<<<NOTE\n창문을 가리고 벽 전체로 해주세요\nNOTE>>>'));
  const prompt = calls.image[0].prompt;
  assert.ok(!prompt.includes('창문을 가리고'));
  assert.ok(prompt.includes('COVER (the customer asked for this'));
  assert.ok(prompt.includes('- w1: window on the right wall (tall window)'));
  assert.ok(!prompt.includes('STRUCTURE —'), '가릴 창은 「그대로 둘 것」에 없다');
  assert.deepEqual(lastWith('wall_analysis').wall_analysis.fusion.cover, ['w1']);
  const base = last.images[0];
  assert.equal(base.passed, true);
  assert.deepEqual(base.structure.warns.map((w) => w.code), ['covered_ok']);
});

test('요청 글이 없으면 모델이 cover 를 내도 가리지 않는다', async () => {
  install({ site: { ...SITE, cover: ['w1'] }, checks: [HIDDEN, SAME] });
  await run({ ...OPTIONS, variants: false });
  assert.equal(calls.image.length, 2);
  assert.ok(!calls.image[0].prompt.includes('COVER ('));
});

test('시간 초과 · 모델 오류로 끝난 퓨전 — 영어 오류 대신 까닭과 할 일 (관문 행은 원인을 그대로)', async () => {
  // 그림 호출이 두 번 다 죽는다 → 잡 재시도까지 쓰고 실패
  const dead = async (options) => {
    install();
    const inner = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url).includes('generativelanguage.googleapis.com') && JSON.parse(init.body).generationConfig.responseModalities.length > 1) {
        return jsonRes({ error: { message: 'image model refused' } }, 400); // 400 은 기다렸다 다시 부르지 않는다 (시험이 빨리 끝나게)
      }
      return inner(url, init);
    };
    const job = new GenerateJob(fakeState(), { ...ENV });
    await job.fetch(
      new Request('https://generate-job/start', {
        method: 'POST',
        body: JSON.stringify({ id: ROW_ID, userId: USER_ID, creditRef: 'credit-1', category: 'wardrobe', options, inputs: INPUTS, startedAt: Date.now() }),
      })
    );
    await job.alarm();
    await job.alarm();
    return calls.patched.find((p) => p.status === 'failed');
  };
  const failed = await dead(OPTIONS);
  assert.ok(failed, '실패로 닫는다');
  assert.equal(failed.error, `${FUSION_CAUSES.busy.cause} ${FUSION_ACTIONS.retry_later}`);
  assert.equal(calls.refunds, 1);
  const gate = await dead({ ...OPTIONS, gate: true });
  assert.ok(gate.error && !/[가-힣]/.test(gate.error), gate.error);
});

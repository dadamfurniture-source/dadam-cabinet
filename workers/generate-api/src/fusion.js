/**
 * 퓨전 잡 (2026-12-02, 세간AI 공간 연출컷 계획 1단계 「관문」) — options.mode === 'fusion' 인 잡을 끝까지 돌린다.
 * job.js 의 GenerateJob 이 runPipeline 대신 이 함수를 부른다 (체크포인트 · 재시도 · 마감 · 환불은 job.js 그대로).
 *
 * 대표님 계획: 「현장 사진은 뼈대, 참고 사진은 옷」. 2026-12-02 답:
 *   참고 사진 = 색 · 소재 + 가구 종류(다담 품목만), 빛은 현장 그대로 · 2 ~ 3안 = 1안 구조 검수 통과 뒤 색만 바꾼 2 · 3안 ·
 *   그림 = Gemini, 분석 · 검수 = Claude.
 *
 * 차례:
 *   1 읽기      방 크기(Gemini — 지금 연출컷과 같은 질의, 견적 · 문 수가 흔들리지 않게) + 구조 지문(Claude) + 참고 사진(Claude), 동시에
 *   2 1안       현장 사진 한 장 + 지시문 → Gemini. 참고 사진은 그림 호출에 붙이지 않는다 (구도가 딸려 온다)
 *   3 구조 검수  원본 · 결과에서 창 · 문 · 벽 모서리를 다시 재 견준다. 불통과면 고침 문장을 붙여 다시 그리고 **다시 검수한다** (그림은 세 장까지)
 *   4 2 · 3안   통과한 1안에서 색만. 가구 윤곽을 받아 가구 밖은 1안 픽셀로 되붙인다
 *   5 마무리
 *
 * 지금 연출컷과 다른 규약:
 *   - 통과하기 전의 그림은 ck.images.base 에 넣지 않는다 (job.js fail() 은 기본안이 있으면 완료로 닫는다).
 *   - 검수가 못 돌았으면 「통과」가 아니라 「확인 못 함」(unchecked) — 검수만 한 번 더 한다.
 *   - 끝내 통과하지 못하면: 관문 행(options.gate)은 가장 나은 장을 판정과 함께 내보낸다 (대표님이 100건을 다 보셔야 한다).
 *     그 밖은 FusionRejected(terminal) — 잡 재시도 없이 실패 + 환불, 사유는 고객에게 보일 한글.
 *
 * 2026-12-02 대표님 (같은 날 덧붙임):
 *   - 창문 규칙 — 창 · 문은 외곽선을 기준으로 피해서 그린다. 가구가 가렸으면 불통과(covered)로 다시 그린다.
 *     고객 요청 글(options.customer_request)이 「창문을 가려 달라」는 뜻이면 그 창만 가린 채로 그린다 (지문의 cover).
 *   - 다시 그리게 된 까닭과 고객이 할 일(fusion-guide.js)을 행에 남긴다 — 화면은 비서 창으로 보여 준다.
 *
 * 고객용 POST /api/generate 는 아직 이 모드를 받지 않는다 — 관문 라우트(fusion-gate.js)만 이 잡을 만든다.
 */

import { aspectRatioOf, callGemini, imageDimensions, imageModel } from './gemini.js';
import { CATEGORIES, KITCHEN_CATEGORIES, buildAnalysisPrompt, clampWall, cleanCustomerRequest, parseAnalysis, resolveCategory } from './prompts.js';
import { buildQuote } from './quote.js';
import { COLLECTION_PLACE_LABEL } from './collection-post.js';
import { extOf, fetchObjectBase64, updateById, uploadObject } from './supabase.js';
import { callClaudeJson, claudeModel } from './claude.js';
import { FURNITURE_MASK_SCHEMA, buildFurnitureMaskPrompt, parseFurnitureMask } from './furniture-mask.js';
import { pasteVariantInPolys, prepareGuideCanvas } from './guide.js';
import { STRUCTURE_FAIL_CODES, compareStructure, parseFingerprint, parseStructureCheck } from './fusion-structure.js';
import { fusionGuidance, redrawLabel } from './fusion-guide.js';
import {
  FUSION_PROMPT_VERSION,
  SITE_STRUCTURE_SCHEMA,
  STRUCTURE_CHECK_SCHEMA,
  buildFusionMaskPrompt,
  buildFusionPrompt,
  buildRefStylePrompt,
  buildSiteStructurePrompt,
  buildStructureCheckPrompt,
  fusionCategories,
  fusionVariants,
  parseRefStyle,
  parseRuleIssues,
  refStyleSchema,
} from './fusion-prompts.js';

/** 1안을 그리는 횟수 상한 — 처음 한 번 + 다시 그리기 두 번 */
export const FUSION_MAX_DRAWS = 3;
/** 다시 그리기를 시작하려면 잡 마감까지 이만큼은 남아 있어야 한다 — 그림 한 장(상한 210초) + 검수 */
export const FUSION_REDRAW_NEEDS_MS = 4 * 60_000;
/** 2 · 3안을 시작하려면 남아 있어야 하는 시간 */
export const FUSION_VARIANTS_NEED_MS = 3.5 * 60_000;
export const FUSION_VARIANT_COUNT = 2;
/** 잡 마감 (job.js JOB_TIMEOUT_MS 와 같다 — 그 파일을 import 하면 서로 물린다) */
const JOB_TIMEOUT_MS = 10 * 60_000;
/** 그림 온도 — 플래너 모드와 같은 0.2 (기본 0.4 보다 낮게, 방을 덜 고치게). 관문에서 조정할 값 */
export const FUSION_TEMPERATURE = 0.2;
/** Anthropic 이미지 한도 5MB — base64 로는 4/3 배 (job.js VERIFY_MAX_B64 와 같은 값) */
const CLAUDE_MAX_B64 = Math.floor((5 * 1024 * 1024 * 4) / 3);

const STEP = {
  analyzing: { progress: 10, label: '공간과 참고 사진을 읽는 중' },
  rendering: { progress: 30, label: '1안을 그리는 중' },
  qc: { progress: 55, label: '방 구조를 확인하는 중' },
  variants: { progress: 75, label: '색을 바꾼 안을 그리는 중' },
};

/** 잡을 다시 돌려도 소용없는 끝 — job.js alarm 이 재시도 없이 실패(환불)로 닫는다. message 는 고객에게 보일 글 */
export class FusionRejected extends Error {
  constructor(message, code) {
    super(message);
    this.terminal = true;
    this.code = code;
  }
}

const sleepless = (p) => p.then((value) => ({ ok: true, value }), (error) => ({ ok: false, error }));
const short = (e) => String((e && e.message) || e).slice(0, 160);

/** 구조 읽기 · 검수에 쓸 Claude 모델 — 관문 회차가 고정해 준 값(options.gate_params.structure_model)이 목록 안이면 그것 */
export function structureModel(env, opts) {
  const want = opts && opts.gate_params && opts.gate_params.structure_model;
  const allowed = [claudeModel(env), env.GUIDE_MODEL || 'claude-haiku-5-5'];
  return allowed.includes(want) ? want : claudeModel(env);
}

const claudeOpts = (model) => ({ model, fallbacks: !/haiku/i.test(model), maxTokens: 4000 });

/** 가로/세로 비. 못 읽으면 null */
function aspectOf(img) {
  const d = imageDimensions(img && img.base64);
  return d && d.width > 0 && d.height > 0 ? d.width / d.height : null;
}

/** 그림 → Claude 에 보낼 줄인 그림과 그 픽셀 크기. JPEG 가 아니면 원본 그대로(5MB 안일 때만) */
export async function canvasOf(img) {
  const c = await prepareGuideCanvas(img);
  if (c) return { image: c.png, size: { width: c.width, height: c.height } };
  const d = imageDimensions(img && img.base64);
  if (!d || !img.base64 || img.base64.length > CLAUDE_MAX_B64) return null;
  return { image: { base64: img.base64, mimeType: img.mimeType }, size: d };
}

/**
 * 구조 검수 한 번 — 원본 · 결과 두 장을 Claude 에 보여 주고 원본의 창 · 문 · 벽 모서리를 결과에서 다시 찾게 한 뒤 코드가 견준다.
 * 던지지 않는다: 못 돌면 verdict 'unchecked' 와 사유.
 * @returns {Promise<{structure:object, rules:string[], by:string|null, ms:number}>}
 */
export async function checkStructure(env, { origCanvas, result, fingerprint, tol, srcAspect, model }) {
  const t0 = Date.now();
  const unchecked = (reason) => ({ structure: { ...compareStructure(null, null, tol), reason }, rules: [], by: null, ms: Date.now() - t0 });
  if (!fingerprint) return unchecked('no_fingerprint');
  if (!origCanvas) return unchecked('no_original_canvas');
  try {
    const rc = await canvasOf(result);
    if (!rc) return unchecked('result_unreadable');
    const { json, model: by } = await callClaudeJson(env, {
      prompt: buildStructureCheckPrompt({ fingerprint, size: rc.size }),
      images: [origCanvas.image, rc.image],
      schema: STRUCTURE_CHECK_SCHEMA,
      ...claudeOpts(model),
    });
    const found = parseStructureCheck(json, rc.size);
    const structure = compareStructure(fingerprint, found, tol, { srcAspect, outAspect: rc.size.width / rc.size.height });
    return { structure, rules: parseRuleIssues(json), by, ms: Date.now() - t0 };
  } catch (e) {
    return unchecked(`error: ${short(e)}`);
  }
}

/** 한 시도의 판정 요약 — 통과 = 구조 pass 이고 규칙 코드 없음 */
export function attemptPassed(a) {
  return !!a && !!a.structure && a.structure.verdict === 'pass' && !(a.rules || []).length;
}

/** 다시 그릴 때 붙일 코드 — 구조 불통과 코드 + 규칙 코드 */
export function attemptFixCodes(a) {
  const codes = ((a && a.structure && a.structure.issues) || []).map((i) => i.code).filter((c) => STRUCTURE_FAIL_CODES.includes(c));
  return [...new Set([...codes, ...((a && a.rules) || [])])];
}

/**
 * 끝내 통과한 장이 없을 때 내보낼 장 (관문 행만) — 불통과 코드가 가장 적은 것, 같으면 나중 것.
 * 확인 못 한(unchecked) 장은 불통과 코드가 0 이어도 통과한 것이 아니므로 맨 뒤로.
 */
export function bestAttempt(attempts) {
  let best = null;
  for (const a of attempts || []) {
    const score = (a.structure && a.structure.verdict === 'unchecked' ? 100 : 0) + attemptFixCodes(a).length;
    if (!best || score <= best.score) best = { a, score };
  }
  return best ? best.a : null;
}

function slotList(images) {
  return ['base', 'v1', 'v2'].filter((s) => images[s]).map((s) => ({ slot: s, ...images[s] }));
}

/**
 * @param {object} env
 * @param {{id:string,userId:string,category:string,options:object,inputs:object,startedAt:number}} job
 * @param {object} ck 체크포인트 (job.js 가 DO storage 에 둔다) — { step, attempt, images, wall?, fusion? }
 * @param {(patch:object)=>Promise<void>} save
 */
export async function runFusionPipeline(env, job, ck, save) {
  // 2-나 (2026-12-07): 대표님 ○ 받은 설치 계획이 실린 관문 행은 계획대로 그린다 (fusion-place.js)
  if (job.options && job.options.plan) {
    const { runPlacedPipeline } = await import('./fusion-place.js');
    return runPlacedPipeline(env, job, ck, save);
  }
  const opts = job.options || {};
  const inputs = job.inputs || {};
  const startedAt = job.startedAt || Date.now();
  const remaining = () => JOB_TIMEOUT_MS - (Date.now() - startedAt);
  const prefix = `${job.userId}/${job.id}`;
  const gate = opts.gate === true;
  const params = (gate && opts.gate_params) || {};
  const model = structureModel(env, opts);
  const imageSize = env.GEMINI_IMAGE_SIZE || '2K';

  const setStep = async (step, extra = {}) => {
    ck.step = step;
    const s = STEP[step];
    await updateById(env, 'generations', job.id, { status: step, progress: s.progress, step_label: s.label, ...extra });
  };

  const room = await fetchObjectBase64(env, inputs.room.path);
  const aspectRatio = aspectRatioOf(room);
  const srcAspect = aspectOf(room);
  const origCanvas = await canvasOf(room);
  const categories = fusionCategories(opts.categories);
  if (!categories.length) categories.push(resolveCategory(job.category));
  // 고객 요청 글 — 지금은 창문을 가려 달라는 뜻인지만 읽는다 (그 밖의 요청을 그림에 싣는 것은 아직 정하지 않았다)
  const request = cleanCustomerRequest(opts.customer_request);

  /**
   * 다시 돌려도 소용없는 끝 — 까닭과 고객이 할 일을 행에 남기고 던진다 (job.js 가 재시도 없이 실패 + 환불로 닫는다).
   * 시도 기록도 같이 남긴다 (실패한 행에서도 왜 떨어졌는지 볼 수 있게).
   */
  const reject = async (code, attempts = null) => {
    const w = ck.wall || {};
    const f = w.fusion || { v: FUSION_PROMPT_VERSION };
    const guidance = fusionGuidance({
      code,
      attempts: (attempts || []).map((a) => ({ codes: attemptFixCodes(a) })),
      fingerprint: f.fingerprint || null,
    });
    await updateById(env, 'generations', job.id, { wall_analysis: { ...w, fusion: { ...f, ...(attempts ? { attempts } : {}), guidance } } }).catch(() => {});
    throw new FusionRejected(guidance.message, code);
  };

  // ═══ 1. 읽기 — 방 크기 · 구조 지문 · 참고 사진 ═══
  if (!ck.wall) {
    await setStep('analyzing');
    const refIn = (inputs.refs || [])[0];
    if (!refIn || !refIn.path) await reject('no_reference');
    const ref = await fetchObjectBase64(env, refIn.path);
    const refCanvas = await canvasOf(ref);
    if (!refCanvas) await reject('no_reference');

    const [roomR, fpR, refR] = await Promise.all([
      sleepless(callGemini(env, { prompt: buildAnalysisPrompt(), images: [room], want: 'text' })),
      sleepless(
        origCanvas
          ? callClaudeJson(env, { prompt: buildSiteStructurePrompt(origCanvas.size, { request }), image: origCanvas.image, schema: SITE_STRUCTURE_SCHEMA, ...claudeOpts(model) })
          : Promise.reject(new Error('room photo unreadable'))
      ),
      sleepless(
        callClaudeJson(env, { prompt: buildRefStylePrompt({ categories }), image: refCanvas.image, schema: refStyleSchema(categories), ...claudeOpts(claudeModel(env)) })
      ),
    ]);

    // 방 크기 — 못 읽으면 지금 연출컷과 같은 기본값. 다만 못 읽었다는 사실을 남긴다 (11-23 점검 05)
    let wall;
    if (roomR.ok) {
      wall = parseAnalysis(roomR.value.text);
    } else {
      console.warn(`[Fusion ${job.id}] room analysis failed, defaults:`, short(roomR.error));
      wall = { ...parseAnalysis(''), analysisFailed: true };
    }
    const manualW = Number(opts.wall_width_override);
    if (manualW >= 1000 && manualW <= 6000) {
      wall.wallW = clampWall(manualW);
      wall.confidence = 'user';
      if (wall.read) wall.read.width = true;
    }

    // 참고 사진 — 문 색을 못 읽으면 퓨전이 성립하지 않는다 (다시 돌려도 같은 사진이다)
    const style = refR.ok ? parseRefStyle(refR.value.json, categories) : null;
    if (!style) {
      console.warn(`[Fusion ${job.id}] reference unreadable:`, refR.ok ? 'no fronts' : short(refR.error));
      // 모델 오류면 잡 재시도에 맡기고, 답은 왔는데 읽을 수 없으면 끝낸다
      if (!refR.ok) throw new Error(`reference analysis failed: ${short(refR.error)}`);
      await reject('no_reference');
    }

    // 구조 지문 — 못 읽으면 검수는 「확인 못 함」으로 간다 (그림은 그린다)
    //   고객 글이 있을 때만 「가려 달라고 한 창」(cover)을 받는다
    const fingerprint = fpR.ok && origCanvas ? parseFingerprint(fpR.value.json, origCanvas.size, { cover: !!request }) : null;
    if (!fingerprint) console.warn(`[Fusion ${job.id}] fingerprint missing:`, fpR.ok ? 'unreadable answer' : short(fpR.error));

    // 그릴 품목 — 참고 사진에 보이는 다담 품목. 목록 안에 없으면 목록의 첫 품목 (임시 기본값 — 대표님 확정 전)
    const category = style.category || categories[0];
    wall.fusion = {
      v: FUSION_PROMPT_VERSION,
      space: typeof opts.space === 'string' ? opts.space.slice(0, 40) : null,
      categories,
      category,
      category_from: style.category ? 'reference' : 'default',
      style,
      fingerprint,
      // 고객이 가려 달라고 한 창 — 요청 글이 없으면 늘 빈 목록
      cover: fingerprint ? fingerprint.openings.filter((o) => o.cover).map((o) => o.id) : [],
      structure_model: model,
      ...(fpR.ok && fpR.value.model ? { fingerprint_by: fpR.value.model } : {}),
      ...(fingerprint ? {} : { fingerprint_error: fpR.ok ? 'unreadable' : short(fpR.error) }),
    };
    ck.wall = wall;
    await save({ wall });
    await updateById(env, 'generations', job.id, { wall_analysis: wall, category });
    console.log(
      `[Fusion ${job.id}] read: wall ${wall.wallW}x${wall.wallH}${wall.analysisFailed ? ' (default)' : ''} · ${category} (${wall.fusion.category_from}) · fronts "${style.fronts}" · openings ${fingerprint ? fingerprint.openings.length : '-'} corners ${fingerprint ? fingerprint.corners.length : '-'} cover ${wall.fusion.cover.join(',') || '-'}`
    );
  }
  const wall = ck.wall;
  const F = wall.fusion;
  const category = F.category;
  const ctx = { ...wall, category, style: F.style, fingerprint: F.fingerprint };
  const labelOf = COLLECTION_PLACE_LABEL[category] || (CATEGORIES[category] && CATEGORIES[category].label) || category;

  // ═══ 2 · 3. 1안 + 구조 검수 (틀어지면 다시 그리고 다시 검수) ═══
  let base = null; // {base64, mimeType}
  if (!ck.images.base) {
    const attempts = (ck.fusion && Array.isArray(ck.fusion.attempts) ? ck.fusion.attempts : []).slice();
    let chosen = attempts.find(attemptPassed) || null;
    let chosenImg = null;
    while (!chosen && attempts.length < FUSION_MAX_DRAWS) {
      const last = attempts[attempts.length - 1] || null;
      // 확인 못 한 그림을 근거 없이 다시 그리지 않는다 · 마감이 가까우면 멈춘다
      if (last && last.structure.verdict === 'unchecked') break;
      if (last && remaining() < FUSION_REDRAW_NEEDS_MS) {
        console.log(`[Fusion ${job.id}] redraw skipped: ${Math.round(remaining() / 1000)}s left`);
        break;
      }
      const n = attempts.length + 1;
      const fix = last ? attemptFixCodes(last) : [];
      // 다시 그릴 때는 왜 다시 그리는지 진행 글로 알린다 (고객이 할 일은 없다)
      await setStep('rendering', n > 1 ? { step_label: redrawLabel(fix) } : {});
      const r = await callGemini(env, {
        prompt: buildFusionPrompt(ctx, fix.length ? { fix } : {}),
        images: [room],
        imageSize,
        aspectRatio,
        temperature: Number(params.temperature) >= 0 && Number(params.temperature) <= 1 ? Number(params.temperature) : FUSION_TEMPERATURE,
      });
      if (!r.image) throw new Error('fusion draw returned no image');
      const img = { base64: r.image, mimeType: r.imageMime || 'image/jpeg' };
      const up = await uploadObject(env, `${prefix}/a${n}.${extOf(img.mimeType)}`, img.base64, img.mimeType);

      await setStep('qc');
      let c = await checkStructure(env, { origCanvas, result: img, fingerprint: F.fingerprint, tol: params.tol, srcAspect, model });
      // 검수가 오류로 못 돌았으면 검수만 한 번 더 — 지문이 없어서 못 한 것은 다시 해도 같다
      if (c.structure.verdict === 'unchecked' && /^error/.test(c.structure.reason || '')) {
        c = await checkStructure(env, { origCanvas, result: img, fingerprint: F.fingerprint, tol: params.tol, srcAspect, model });
      }
      const a = { n, path: up.path, url: up.url, mime: img.mimeType, structure: c.structure, rules: c.rules, check_by: c.by, check_ms: c.ms, ...(fix.length ? { fix } : {}) };
      attempts.push(a);
      ck.fusion = { ...(ck.fusion || {}), attempts };
      await save({ fusion: ck.fusion });
      console.log(`[Fusion ${job.id}] draw ${n}: ${c.structure.verdict}${c.structure.reason ? ` (${c.structure.reason})` : ''} ${attemptFixCodes(a).join(',') || '-'} check ${c.ms}ms`);
      if (attemptPassed(a)) {
        chosen = a;
        chosenImg = img;
      }
    }

    const passed = !!chosen;
    if (!chosen) {
      const best = bestAttempt(attempts);
      const uncheckedOnly = !!best && best.structure.verdict === 'unchecked';
      if (!gate || !best) await reject(uncheckedOnly ? 'unchecked' : 'structure', attempts);
      chosen = best; // 관문 행 — 가장 나은 장을 판정과 함께 내보낸다
    }
    // 통과하지 못한 장을 내보낼 때(관문 행)도 고객에게 나갔을 까닭 · 할 일을 같이 남긴다 — 안내 글이 맞는지 관문에서 본다
    const guidance = passed
      ? null
      : fusionGuidance({
          code: chosen.structure.verdict === 'unchecked' ? 'unchecked' : 'structure',
          attempts: attempts.map((a) => ({ codes: attemptFixCodes(a) })),
          fingerprint: F.fingerprint,
        });
    base = chosenImg || (await fetchObjectBase64(env, chosen.path));
    if (!base.mimeType) base.mimeType = chosen.mime || 'image/jpeg';
    ck.images.base = {
      label: `${labelOf} · 1안`,
      path: chosen.path,
      url: chosen.url,
      structure: chosen.structure,
      ...(chosen.rules && chosen.rules.length ? { rules: chosen.rules } : {}),
      passed,
      ...(guidance ? { guidance } : {}),
      draws: attempts.length,
      // 시도마다의 그림 · 판정 — 관문에서 다시 그리기가 얼마나 고치는지 본다
      attempts: attempts.map((a) => ({ n: a.n, path: a.path, url: a.url, verdict: a.structure.verdict, codes: attemptFixCodes(a) })),
    };
    await save({ images: ck.images });
    await updateById(env, 'generations', job.id, { images: slotList(ck.images), quote: buildQuote(category, wall.wallW) });
  } else {
    base = await fetchObjectBase64(env, ck.images.base.path);
  }

  // ═══ 4. 2 · 3안 — 통과한 1안에서 색만 ═══
  // 통과하지 못한 1안(관문 행)에는 색 바꿈을 그리지 않는다 — 틀어진 구조를 세 장으로 늘릴 뿐이다
  const wantVariants = opts.variants !== false && ck.images.base.passed === true;
  const variantErrors = {};
  if (wantVariants && remaining() < FUSION_VARIANTS_NEED_MS) {
    variantErrors.all = `skipped: ${Math.round(remaining() / 1000)}s left`;
  } else if (wantVariants) {
    await setStep('variants');
    // 가구 윤곽 — 한 번 받아 체크포인트에 둔다. 못 받으면 되붙이지 않고 구조 검수 기록으로만 남긴다
    if (ck.fusion.mask === undefined) {
      let mask = null;
      try {
        const bc = await prepareGuideCanvas(base);
        if (bc) {
          const size = { width: bc.width, height: bc.height };
          const wallToWall = !!(CATEGORIES[category] && CATEGORIES[category].wallToWallMm);
          const prompt = KITCHEN_CATEGORIES.includes(category)
            ? buildFurnitureMaskPrompt('kitchen', size)
            : wallToWall
              ? buildFurnitureMaskPrompt('wardrobe', size)
              : buildFusionMaskPrompt(category, size);
          const { json } = await callClaudeJson(env, {
            prompt,
            image: bc.png,
            schema: FURNITURE_MASK_SCHEMA,
            model: env.GUIDE_MODEL || 'claude-haiku-5-5',
            fallbacks: false,
            maxTokens: 4000,
          });
          mask = parseFurnitureMask(json, size);
        }
      } catch (e) {
        console.warn(`[Fusion ${job.id}] furniture mask failed:`, short(e));
      }
      ck.fusion = { ...ck.fusion, mask };
      await save({ fusion: ck.fusion });
    }
    const seed = wall.wallW + category.length * 7919;
    const specs = fusionVariants(FUSION_VARIANT_COUNT, seed, F.style.nearest_finish);
    await Promise.all(
      specs.map(async (f, i) => {
        const slot = `v${i + 1}`;
        if (ck.images[slot]) return;
        await new Promise((r) => setTimeout(r, i * 1500));
        try {
          const r = await callGemini(env, { prompt: f.prompt, images: [base], imageSize, aspectRatio });
          if (!r.image) throw new Error('no image in response');
          let out = { base64: r.image, mimeType: r.imageMime || 'image/jpeg' };
          let pasted = false;
          if (ck.fusion.mask) {
            try {
              const p = await pasteVariantInPolys(base, out, ck.fusion.mask, { grow: 0.012, feather: 0.006 });
              if (p) {
                out = p;
                pasted = true;
              }
            } catch (e) {
              console.warn(`[Fusion ${job.id}] ${slot} paste-back skipped:`, short(e));
            }
          }
          // 색 바꿈이 구조를 흔드는지 — 기록만 (되붙였으면 가구 밖은 1안과 같은 픽셀이다)
          const c = pasted
            ? null
            : await checkStructure(env, { origCanvas, result: out, fingerprint: F.fingerprint, tol: params.tol, srcAspect, model });
          const up = await uploadObject(env, `${prefix}/${slot}.${extOf(out.mimeType)}`, out.base64, out.mimeType);
          ck.images[slot] = {
            label: f.label,
            finish_key: f.key,
            finish: f.finish,
            path: up.path,
            url: up.url,
            ...(pasted ? { pasted: true } : {}),
            ...(c ? { structure: c.structure } : {}),
          };
          await save({ images: ck.images });
          await updateById(env, 'generations', job.id, {
            images: slotList(ck.images),
            progress: 75 + 10 * Object.keys(ck.images).filter((k) => k !== 'base').length,
          });
        } catch (e) {
          variantErrors[slot] = short(e);
          console.warn(`[Fusion ${job.id}] variant ${slot} failed:`, short(e));
        }
      })
    );
  }

  // ═══ 5. 마무리 ═══
  if (remaining() <= 0) throw new Error('fusion: past the job deadline');
  const variantCount = Object.keys(ck.images).filter((k) => /^v\d$/.test(k)).length;
  const failed = Object.keys(variantErrors);
  await updateById(env, 'generations', job.id, {
    status: 'done',
    progress: 100,
    step_label: !wantVariants || variantCount === FUSION_VARIANT_COUNT ? '완료' : `완료 (색 바꿈 ${variantCount}/${FUSION_VARIANT_COUNT})`,
    error: failed.length ? failed.map((s) => `${s}: ${variantErrors[s]}`).join(' | ') : null,
    images: slotList(ck.images),
    quote: buildQuote(category, wall.wallW),
    model: imageModel(env),
    elapsed_ms: Date.now() - startedAt,
    completed_at: new Date().toISOString(),
  });
  console.log(`[Fusion ${job.id}] done: draws ${ck.images.base.draws}, passed ${ck.images.base.passed}, variants ${variantCount}, ${Date.now() - startedAt}ms`);
}

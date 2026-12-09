/**
 * 퓨전 관문 — 본사 전용 도구 (2026-12-02, 세간AI 공간 연출컷 계획 1단계).
 *
 * 대표님 계획: 「퓨전 품질 검증 (관문)」 — 고객 화면 없이 현장 사진 20장 × 참고 사진 5장으로 돌려 구조가 안 틀어지는지 본다.
 * 통과 = 대표님 눈 판정으로 100건 가운데 90건 이상. 사진 = 대표님이 주시는 사진 + 「AI 학습 허용」을 켠 연출컷의 방 사진.
 *
 *   GET    /api/admin/fusion-gate/runs                회차 목록 + 공간 → 품목 대응(잠정) + 지금 지시문 판 · 허용 오차
 *   POST   /api/admin/fusion-gate/runs                회차 만들기 { round, kind:'spread'|'fusion', label?, params?, from_run? }
 *   GET    /api/admin/fusion-gate/runs/:id            회차 한 건 — 사진 · 조합 · 연출컷(서명 주소) · 판정 · 통과율
 *   POST   /api/admin/fusion-gate/runs/:id/photos     사진 한 장 더하기 — 올리기 / 동의한 연출컷의 방 사진 / AI 연출 사진 / 시공사례 사진 / 현장 자료 사진(archive_photo_id, DB 0107)
 *   POST   /api/admin/fusion-gate/runs/:id/spread     0회차 — 현장 사진 한 장의 구조를 두 번씩 읽어 흔들림을 잰다 { site_key }
 *   POST   /api/admin/fusion-gate/runs/:id/start      조합 띄우기 { pairs:[{site_key, ref_key, arm?}] (10개까지), variants?, delay_sec?, spacing_sec? }
 *   POST   /api/admin/fusion-gate/runs/:id/close      회차 끝내기 (판정을 더 받지 않는다)
 *   DELETE /api/admin/fusion-gate/runs/:id            끝낸 회차 지우기 — 관문 연출컷 · 그림 · 복사해 둔 사진까지
 *   POST   /api/admin/fusion-gate/items/:id           판정 { verdict:'ok'|'bad'|null, reason?, memo? } (CORS 가 GET · POST · DELETE 만 연다)
 *   GET    /api/admin/fusion-gate/consented?before=   「AI 학습 허용」을 켠 연출컷의 방 사진 목록
 *   GET    /api/admin/fusion-gate/collection?before=  참고 사진 후보 — 시공사례 중 직접 올린 실제 시공 사진 (AI 연출컷 게시물은 뺀다)
 *   POST   /api/admin/fusion-gate/runs/:id/sites/:key 현장 사진 한 장의 품목 정하기 { item } (2026-12-04 대표님 q1 「품목은 현장 쪽에서」)
 *   POST   /api/admin/fusion-gate/runs/:id/plan       2-가 — 현장 사진 한 장의 설치 계획 (그림 없음) { site_key } (fusion-plan.js)
 *   POST   /api/admin/fusion-gate/runs/:id/plan-verdict  계획 판정 { site_key, verdict:'ok'|'bad'|null, memo? }
 *
 * 누가: 다담 본사 대표 · 실장 또는 사이트 관리자 (hq-collection.js assertHqPicker). 아니면 403.
 * 관문 연출컷은 크레딧을 차감하지 않고 「한 사람 한 건」 제한도 받지 않는다 — 행에 options.gate 표시가 붙고,
 * 본사 시공사례 고르기 · 고객용 삭제 · 다시 생성에서 빠진다 (hq-collection.js · worker.js).
 * 사진은 버킷의 gate/<회차>/ 로 복사해 둔다 — 고객이 원본을 지워도 회차끼리 같은 사진으로 견주고,
 * 관문 기록을 지워도 고객 사진이 같이 지워지지 않는다. 고객 이름 · 연락처는 읽지 않는다.
 * 다만 「AI 학습 허용」 연출컷에서 복사한 사본은 원본 연출컷이 없어지거나 동의가 내려가면 수집 서버의 밤 정리가 지운다
 * (workers/dataset-api/src/cleanup.js, 2026-12-10) — 그 사진은 path 가 빠지고 withdrawn 이 붙어, 구조 읽기 · 계획 · 조합에 다시 쓰지 않는다.
 * DB 0085 적용 전이면 409 db_pending.
 */

import { verifyJwt } from './auth.js';
import { assertHqPicker } from './hq-collection.js';
import { callClaudeJson, claudeModel } from './claude.js';
import { imageModel } from './gemini.js';
import { prepareGuideCanvas } from './guide.js';
import { jobStub } from './job.js';
import { CATEGORIES, cleanCustomerRequest } from './prompts.js';
import { COLLECTION_PLACE_LABEL } from './collection-post.js';
import {
  FUSION_PROMPT_VERSION,
  SITE_STRUCTURE_SCHEMA,
  buildRefStylePrompt,
  buildSiteStructurePrompt,
  fusionCategories,
  parseRefStyle,
  refStyleSchema,
} from './fusion-prompts.js';
import { planForJob } from './fusion-place.js';
import { STRUCTURE_TOL, parseFingerprint, readSpread } from './fusion-structure.js';
import {
  FUSION_PLAN_VERSION,
  SITE_PLAN_SCHEMA,
  buildSitePlanPrompt,
  checkPlan,
  compositionGroup,
  parseSitePlan,
  planItemKey,
  planItemOf,
  shuffledCompositions,
} from './fusion-plan.js';
import { OWNER_SIGNED_TTL_SEC, createSignedUrls } from './storage-urls.js';
import { archiveBucket } from './site-archive.js';
import {
  ConflictError,
  DbError,
  NotFoundError,
  ValidationError,
  bucketName,
  deleteById,
  fetchObjectBase64,
  insertOne,
  removeObjects,
  selectMany,
  selectOne,
  updateById,
  uploadObject,
} from './supabase.js';

/**
 * 공간 → 그릴 품목 후보 (잠정 — 대표님 2026-12-02 「확실한 공간은 기본적으로」의 여섯 공간. 품목 대응은 확정 전이라
 * 관문 화면에서 사진마다 고쳐 넣을 수 있다). 차례가 우선순위다 — 참고 사진에 목록 안의 품목이 없으면 첫 품목을 그린다.
 */
/**
 * 공간 → 미리 켜는 품목 후보 (잠정 — 정본에 없다. 관문 화면에서 사진마다 고칠 수 있다).
 * 2026-12-03 대표님 「아이방, 거실, 세탁실, 기타 까지 추가해서 하도록 해줘」 — 넷을 더했다. 새 품목은 만들지 않고
 * 지금 연출컷 품목 열 가지 안에서만 고른다. 기타는 미리 켜는 것이 없다 (사진마다 고른다).
 */
export const GATE_SPACES = Object.freeze({
  kitchen: { label: '주방', categories: ['sink', 'island', 'fridge'] },
  living: { label: '거실', categories: ['storage', 'study'] },
  bedroom_main: { label: '큰방', categories: ['wardrobe', 'bedroom', 'vanity', 'storage'] },
  bedroom_small: { label: '작은방', categories: ['wardrobe', 'bedroom', 'vanity'] },
  kids: { label: '아이방', categories: ['wardrobe', 'study', 'storage'] },
  dressroom: { label: '드레스룸', categories: ['wardrobe', 'vanity'] },
  study: { label: '서재', categories: ['study', 'office'] },
  office: { label: '사무실', categories: ['office', 'study', 'storage'] },
  laundry: { label: '세탁실', categories: ['storage'] },
  entrance: { label: '현관', categories: ['shoe'] },
  other: { label: '기타', categories: [] },
});

export const GATE_MAX_SITES = 40;
export const GATE_MAX_REFS = 10;
export const GATE_MAX_PAIRS = 10; // 한 번에 띄우는 조합 수
export const GATE_PHOTO_MAX_B64 = Math.floor((5 * 1024 * 1024 * 4) / 3); // Anthropic 5MB 한도와 같다
export const GATE_CONSENT_PAGE = 24;
const GATE_REASONS = ['opening', 'wall', 'camera', 'finish', 'furniture', 'other'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_RE = /^[a-z0-9-]{1,24}$/;
const PORTFOLIO_RE = /^(luxe|mix)-\d{2}$/;

const bad = (message, code) => {
  const e = new ValidationError(message);
  if (code) e.code = code;
  return e;
};
const conflict = (message, code) => {
  const e = new ConflictError(message);
  e.code = code;
  return e;
};
const method = () => {
  const e = new Error('Method not allowed');
  e.statusCode = 405;
  e.code = 'method';
  return e;
};

/** 표가 아직 없다 (DB 0085 전) */
function isMissingTable(e) {
  return e instanceof DbError && /42P01|PGRST205|fusion_gate/.test(String(e.message || ''));
}
async function db(fn) {
  try {
    return await fn();
  } catch (e) {
    if (isMissingTable(e)) throw conflict('DB 0085 적용 전입니다', 'db_pending');
    throw e;
  }
}

/** 회차에 얼려 둘 값 — 아는 칸만, 범위 안의 숫자만. 지시문 판은 지금 코드의 것을 적는다 */
export function cleanGateParams(raw, env) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const out = { prompt_version: FUSION_PROMPT_VERSION, image_model: imageModel(env) };
  const models = [claudeModel(env), env.GUIDE_MODEL || 'claude-haiku-5-5'];
  out.structure_model = models.includes(p.structure_model) ? p.structure_model : claudeModel(env);
  const t = Number(p.temperature);
  if (p.temperature != null && t >= 0 && t <= 1) out.temperature = t;
  const tol = {};
  for (const k of Object.keys(STRUCTURE_TOL)) {
    const v = Number(p.tol && p.tol[k]);
    if (v > 0 && v < 1) tol[k] = v;
  }
  out.tol = { ...STRUCTURE_TOL, ...tol };
  return out;
}

const photosOf = (run) => {
  const p = run && run.photos && typeof run.photos === 'object' ? run.photos : {};
  return { sites: Array.isArray(p.sites) ? p.sites : [], refs: Array.isArray(p.refs) ? p.refs : [] };
};
const nextKey = (list, prefix) => {
  for (let i = 1; i <= 99; i++) {
    const k = `${prefix}${String(i).padStart(2, '0')}`;
    if (!list.some((x) => x.key === k)) return k;
  }
  throw bad('사진이 너무 많습니다');
};
/** 정리가 지운 사본(withdrawn)은 쓰지 않는다 (2026-12-10) */
const usableSite = (site) => {
  if (site && (site.withdrawn || typeof site.path !== 'string' || !site.path)) throw bad(`${site.key}: 동의가 내려가 지운 사진입니다`, 'photo_withdrawn');
  return site;
};
const cleanText = (v, max) => (typeof v === 'string' ? v.replace(/\p{Cc}/gu, ' ').trim().slice(0, max) : '');

async function loadRun(env, id) {
  if (!UUID_RE.test(String(id || ''))) throw new NotFoundError('회차를 찾을 수 없습니다');
  const run = await db(() => selectOne(env, 'fusion_gate_runs', { id: `eq.${id}`, select: '*' }));
  if (!run) throw new NotFoundError('회차를 찾을 수 없습니다');
  return run;
}
const assertOpen = (run) => {
  if (run.closed_at) throw conflict('끝낸 회차입니다', 'run_closed');
};

async function readJson(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    throw bad('body must be JSON', 'bad_json');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('body must be a JSON object', 'bad_json');
  return body;
}

async function signPaths(env, paths) {
  try {
    return await createSignedUrls(env, bucketName(env), paths, OWNER_SIGNED_TTL_SEC);
  } catch (e) {
    console.warn('[Gate] sign failed:', e.message);
    return new Map();
  }
}

// ─── 목록 · 만들기 ───

async function listRuns(env) {
  const runs =
    (await db(() =>
      selectMany(env, 'fusion_gate_runs', { select: 'id,round,kind,label,params,created_at,closed_at,photos', order: 'created_at.desc', limit: '40' })
    )) || [];
  let items = [];
  if (runs.length) {
    items =
      (await db(() => selectMany(env, 'fusion_gate_items', { run_id: `in.(${runs.map((r) => r.id).join(',')})`, select: 'run_id,verdict', limit: '5000' }))) || [];
  }
  return {
    runs: runs.map((r) => {
      const mine = items.filter((i) => i.run_id === r.id);
      const ph = photosOf(r);
      return {
        id: r.id,
        round: r.round,
        kind: r.kind,
        label: r.label,
        params: r.params,
        created_at: r.created_at,
        closed_at: r.closed_at,
        sites: ph.sites.length,
        refs: ph.refs.length,
        items: mine.length,
        ok: mine.filter((i) => i.verdict === 'ok').length,
        bad: mine.filter((i) => i.verdict === 'bad').length,
      };
    }),
    spaces: GATE_SPACES,
    categories: { ...COLLECTION_PLACE_LABEL }, // 화면 이름 (2026-12-04 — 그림 지시문 이름과 따로)
    defaults: cleanGateParams({}, env),
    models: [claudeModel(env), env.GUIDE_MODEL || 'claude-haiku-5-5'],
  };
}

async function createRun(env, user, body) {
  const round = Number(body.round);
  if (!Number.isInteger(round) || round < 0 || round > 999) throw bad('round 는 0 ~ 999 의 정수', 'bad_round');
  if (!['spread', 'fusion'].includes(body.kind)) throw bad('kind 는 spread | fusion', 'bad_kind');
  let photos = { sites: [], refs: [] };
  if (body.from_run) {
    // 앞 회차의 사진 세트를 그대로 쓴다 (같은 자리의 사진 — 회차끼리 같은 사진으로 견준다)
    photos = photosOf(await loadRun(env, body.from_run));
  }
  const run = await db(() =>
    insertOne(env, 'fusion_gate_runs', {
      round,
      kind: body.kind,
      label: cleanText(body.label, 120) || null,
      params: cleanGateParams(body.params, env),
      photos,
      created_by: user.id,
    })
  );
  return { run: { id: run.id, round: run.round, kind: run.kind } };
}

// ─── 사진 ───

async function addPhoto(env, id, body) {
  const run = await loadRun(env, id);
  assertOpen(run);
  const photos = photosOf(run);
  const role = body.role === 'ref' ? 'ref' : body.role === 'site' ? 'site' : null;
  if (!role) throw bad('role 은 site | ref', 'bad_role');
  const list = role === 'site' ? photos.sites : photos.refs;
  if (list.length >= (role === 'site' ? GATE_MAX_SITES : GATE_MAX_REFS)) throw bad('사진이 너무 많습니다', 'too_many');
  const key = nextKey(list, role === 'site' ? 's' : 'r');

  let image; // {base64, mimeType}
  let source;
  if (body.generation_id != null) {
    // 「AI 학습 허용」을 켠 연출컷의 방 사진 — 버킷 안에서 관문 자리로 복사한다
    if (role !== 'site' || !UUID_RE.test(String(body.generation_id))) throw bad('generation_id 는 현장 사진에만', 'bad_source');
    const g = await selectOne(env, 'generations', { id: `eq.${body.generation_id}`, select: 'id,consent_training,options,inputs' });
    const room = g && g.inputs && g.inputs.room;
    if (!g || g.consent_training !== true || (g.options && g.options.gate) || !room || !room.path) {
      throw bad('「AI 학습 허용」을 켠 연출컷이 아닙니다', 'no_consent');
    }
    image = await fetchObjectBase64(env, room.path);
    source = `consent:${g.id}`;
  } else if (body.archive_photo_id != null) {
    // 현장 자료 사진 (2026-12-09 대표님 「데이터베이스로 사용」 · DB 0107) — 버킷 site-archive 에서 관문 자리로 복사한다.
    //   긴 변 2,048px JPEG 로 줄여 둔 것이라 그대로 쓴다
    if (role !== 'site' || !UUID_RE.test(String(body.archive_photo_id))) throw bad('archive_photo_id 는 현장 사진에만', 'bad_source');
    let row;
    try {
      row = await selectOne(env, 'site_archive_photos', { id: `eq.${body.archive_photo_id}`, select: 'id,path,description' });
    } catch (e) {
      if (e instanceof DbError && /42P01|PGRST205|site_archive/.test(String(e.message || ''))) throw conflict('DB 0107 적용 전입니다', 'db_pending');
      throw e;
    }
    if (!row || !row.path) throw bad('현장 자료에 없는 사진입니다', 'not_archive');
    image = await fetchObjectBase64(env, row.path, archiveBucket(env));
    image.mimeType = 'image/jpeg';
    source = `archive:${row.id}`;
    if (!cleanText(body.label, 60) && row.description) body.label = row.description;
  } else if (body.collection_id != null) {
    // 시공사례 사진 (2026-12-04 대표님 「추천대로」 — 참고 사진은 시공사례 + AI 연출 사진).
    //   직접 올린 실제 시공 사진만 받는다. 형식이 제각각(webp · png)이라 화면이 JPEG 로 바꿔 base64 로 보낸다
    if (role !== 'ref' || !UUID_RE.test(String(body.collection_id))) throw bad('collection_id 는 참고 사진에만', 'bad_source');
    const post = await selectOne(env, 'collection_posts', { id: `eq.${body.collection_id}`, select: 'id,source' });
    if (!post || post.source !== 'upload') throw bad('직접 올린 시공사례 사진이 아닙니다', 'not_collection');
    if (typeof body.base64 !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(body.base64)) throw bad('base64 가 없습니다', 'bad_image');
    image = { base64: body.base64, mimeType: body.mimeType };
    source = `collection:${post.id}`;
  } else if (body.portfolio != null) {
    // 지금 있는 AI 연출 사진 (app/portfolio/luxe-NN · mix-NN)
    if (role !== 'ref' || !PORTFOLIO_RE.test(String(body.portfolio))) throw bad('portfolio 는 참고 사진에만 (luxe-NN · mix-NN)', 'bad_source');
    const res = await fetch(`${env.PUBLIC_BASE_URL || 'https://dadamfurniture.com'}/app/portfolio/${body.portfolio}.jpg`);
    if (!res.ok) throw bad(`AI 연출 사진을 읽지 못했습니다 (${res.status})`, 'portfolio_missing');
    const bytes = new Uint8Array(await res.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    image = { base64: btoa(bin), mimeType: 'image/jpeg' };
    source = `portfolio:${body.portfolio}`;
  } else {
    if (typeof body.base64 !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(body.base64)) throw bad('base64 가 없습니다', 'bad_image');
    image = { base64: body.base64, mimeType: body.mimeType };
    source = 'upload';
  }
  // 구조 읽기 · 되붙이기가 JPEG 만 푼다 — 화면이 JPEG 로 바꿔 보낸다
  if (image.mimeType !== 'image/jpeg') throw bad('사진은 JPEG 만 받습니다', 'bad_image_type');
  if (!image.base64 || image.base64.length > GATE_PHOTO_MAX_B64) throw bad('사진이 너무 큽니다 (5MB 까지)', 'image_too_large');

  const entry = { key, label: cleanText(body.label, 60) || key, source };
  if (role === 'site') {
    const categories = fusionCategories(body.categories);
    if (!categories.length) throw bad('그릴 품목 후보(categories)가 없습니다', 'bad_categories');
    entry.categories = categories;
    entry.space = cleanText(body.space, 24) || null;
    // 고객 요청 글 (선택, 2026-12-02 창문 규칙) — 「창문을 가려 주세요」 같은 글을 달아 가리는 갈래를 관문에서 돌려 본다.
    //   실서비스의 요청 글과 같은 다듬기 · 같은 칸(options.customer_request)으로 간다
    const request = cleanCustomerRequest(body.request);
    if (request) entry.request = request;
  }
  const up = await uploadObject(env, `gate/${run.id}/${key}.jpg`, image.base64, 'image/jpeg');
  entry.path = up.path;
  list.push(entry);
  await db(() => updateById(env, 'fusion_gate_runs', run.id, { photos }));
  return { photo: { ...entry, role } };
}

async function listConsented(env, before) {
  const query = {
    consent_training: 'is.true',
    'options->>gate': 'is.null',
    select: 'id,category,created_at,inputs',
    order: 'created_at.desc',
    limit: String(GATE_CONSENT_PAGE),
  };
  if (before) {
    if (Number.isNaN(Date.parse(before))) throw bad('before 가 시각이 아닙니다');
    query.created_at = `lt.${new Date(before).toISOString()}`;
  }
  const rows = ((await selectMany(env, 'generations', query)) || []).filter((r) => r.inputs && r.inputs.room && r.inputs.room.path);
  const signed = await signPaths(
    env,
    rows.map((r) => r.inputs.room.path)
  );
  return {
    // 회원 번호 · 버킷 경로는 내보내지 않는다 — 연출컷 번호 · 품목 · 만든 때 · 한 시간짜리 사진 주소만
    items: rows.map((r) => ({ id: r.id, category: r.category, created_at: r.created_at, jpeg: r.inputs.room.mime === 'image/jpeg', url: signed.get(r.inputs.room.path) || null })),
    next: rows.length === GATE_CONSENT_PAGE ? rows[rows.length - 1].created_at : null,
  };
}

/** 참고 사진 후보 — 시공사례 중 직접 올린 실제 시공 사진 (공개 사진 주소 · 품목 이름 · 올린 때만) */
async function listCollection(env, before) {
  const query = {
    source: 'eq.upload',
    select: 'id,image_url,place_label,title,created_at',
    order: 'created_at.desc',
    limit: String(GATE_CONSENT_PAGE),
  };
  if (before) {
    if (Number.isNaN(Date.parse(before))) throw bad('before 가 시각이 아닙니다');
    query.created_at = `lt.${new Date(before).toISOString()}`;
  }
  const rows = (await selectMany(env, 'collection_posts', query)) || [];
  return {
    items: rows
      .filter((r) => /^https:\/\//.test(String(r.image_url || '')))
      .map((r) => ({ id: r.id, url: r.image_url, label: cleanText(r.place_label || r.title, 60) || '', created_at: r.created_at })),
    next: rows.length === GATE_CONSENT_PAGE ? rows[rows.length - 1].created_at : null,
  };
}

// ─── 0회차 — 구조 읽기의 흔들림 ───

async function runSpread(env, id, body) {
  const run = await loadRun(env, id);
  assertOpen(run);
  const site = photosOf(run).sites.find((s) => s.key === body.site_key);
  if (!site) throw bad('그 현장 사진이 없습니다', 'bad_key');
  usableSite(site);
  const canvas = await prepareGuideCanvas(await fetchObjectBase64(env, site.path));
  if (!canvas) throw bad('사진을 풀지 못했습니다', 'bad_image');
  const size = { width: canvas.width, height: canvas.height };
  const models = [claudeModel(env), env.GUIDE_MODEL || 'claude-haiku-5-5'];
  const read = async (model) => {
    const t0 = Date.now();
    try {
      const { json } = await callClaudeJson(env, {
        prompt: buildSiteStructurePrompt(size),
        image: canvas.png,
        schema: SITE_STRUCTURE_SCHEMA,
        model,
        fallbacks: !/haiku/i.test(model),
        maxTokens: 4000,
      });
      return { fp: parseFingerprint(json, size), ms: Date.now() - t0 };
    } catch (e) {
      return { fp: null, ms: Date.now() - t0, error: String(e.message || e).slice(0, 120) };
    }
  };
  // 모델마다 같은 사진을 두 번 — 네 번을 한꺼번에
  const reads = await Promise.all(models.flatMap((m) => [read(m), read(m)]));
  const result = {};
  models.forEach((m, i) => {
    const [a, b] = [reads[i * 2], reads[i * 2 + 1]];
    result[m] = {
      reads: [a, b].map((r) => (r.fp ? { openings: r.fp.openings.length, corners: r.fp.corners.length, ms: r.ms } : { error: r.error || 'unreadable', ms: r.ms })),
      spread: a.fp && b.fp ? readSpread(a.fp, b.fp) : null,
    };
  });
  // 회차 요약에 사진별로 적는다 (화면이 사진을 차례로 부른다 — 한 번에 하나)
  const fresh = await loadRun(env, id);
  const sum = fresh.result && typeof fresh.result === 'object' ? fresh.result : {};
  const sites = { ...(sum.sites || {}), [site.key]: result };
  await db(() => updateById(env, 'fusion_gate_runs', id, { result: { ...sum, sites } }));
  return { site_key: site.key, result };
}

// ─── 2-가 — 품목 정하기 · 설치 계획 (그림 없음) ───

/** 현장 사진 한 장의 품목을 한 가지로 정한다 — 그림 잡은 이 한 가지만 그린다 (fusion.js 는 categories[0]) */
async function setSiteItem(env, id, key, body) {
  const run = await loadRun(env, id);
  assertOpen(run);
  const photos = photosOf(run);
  const site = photos.sites.find((s) => s.key === key);
  if (!site) throw bad('그 현장 사진이 없습니다', 'bad_key');
  const item = planItemKey(body.item);
  if (!item) throw bad('item 은 연출컷 품목 · TV장 가운데 하나', 'bad_item');
  site.item = item;
  // 그림 잡(fusion.js)은 categories[0] 을 그린다 — TV장은 아직 그림 품목이 아니라 categories 는 그대로 둔다 (2-나에서)
  if (fusionCategories([item]).length) site.categories = [item];
  await db(() => updateById(env, 'fusion_gate_runs', run.id, { photos }));
  return { site_key: key, item };
}

/**
 * 현장 사진 한 장의 설치 계획 — 구조 지문(창 · 문)을 먼저 읽고, 그 목록을 주고 자리를 정하게 한 뒤 코드가 덮는지 잰다.
 * 회차 결과(result.plans[site_key])에 적는다 — 2-나 그림 잡이 같은 사진의 계획을 다시 읽지 않고 쓴다.
 * 화면이 사진을 차례로 부른다 (한 번에 하나).
 */
async function runPlan(env, id, body) {
  const run = await loadRun(env, id);
  assertOpen(run);
  if (run.kind !== 'fusion') throw bad('그림 회차에서만 계획을 세웁니다', 'bad_kind');
  const site = photosOf(run).sites.find((s) => s.key === body.site_key);
  if (!site) throw bad('그 현장 사진이 없습니다', 'bad_key');
  const item = planItemOf(site);
  if (!item) throw bad('이 사진의 품목을 먼저 정해 주세요', 'no_item');
  usableSite(site);
  const canvas = await prepareGuideCanvas(await fetchObjectBase64(env, site.path));
  if (!canvas) throw bad('사진을 풀지 못했습니다', 'bad_image');
  const size = { width: canvas.width, height: canvas.height };
  const params = run.params || {};
  const model = (params.structure_model && [claudeModel(env), env.GUIDE_MODEL || 'claude-haiku-5-5'].includes(params.structure_model)) ? params.structure_model : claudeModel(env);
  const opts = { model, fallbacks: !/haiku/i.test(model), maxTokens: 6000 };
  const t0 = Date.now();
  // 구성 보기는 사진마다 무작위 차례 (2026-12-04 대표님 「랜덤하게」) — 차례를 같이 적어 둔다
  const order = shuffledCompositions(compositionGroup(item, site.space));
  const entry = { v: FUSION_PLAN_VERSION, item, at: new Date().toISOString(), by: model, ...(order.length ? { order } : {}) };
  try {
    const request = cleanCustomerRequest(site.request);
    const fp = await callClaudeJson(env, { prompt: buildSiteStructurePrompt(size, { request }), image: canvas.png, schema: SITE_STRUCTURE_SCHEMA, ...opts });
    const fingerprint = parseFingerprint(fp.json, size, { cover: !!request });
    const pl = await callClaudeJson(env, { prompt: buildSitePlanPrompt({ item, size, fingerprint, space: site.space || null, order }), image: canvas.png, schema: SITE_PLAN_SCHEMA, ...opts });
    const plan = parseSitePlan(pl.json, size, { compositions: order });
    Object.assign(entry, { fingerprint, plan, check: checkPlan(plan, fingerprint) });
  } catch (e) {
    entry.error = String((e && e.message) || e).slice(0, 200);
  }
  entry.ms = Date.now() - t0;
  const fresh = await loadRun(env, id);
  const sum = fresh.result && typeof fresh.result === 'object' ? fresh.result : {};
  const plans = { ...(sum.plans || {}), [site.key]: entry };
  // 계획을 다시 세우면 앞 판정은 지운다 — 다른 계획에 붙은 ○ / × 가 남지 않게
  const verdicts = { ...(sum.plan_verdicts || {}) };
  delete verdicts[site.key];
  await db(() => updateById(env, 'fusion_gate_runs', id, { result: { ...sum, plans, plan_verdicts: verdicts } }));
  return { site_key: site.key, plan: entry };
}

/** 계획 판정 — 대표님 ○ / × 와 메모 */
async function judgePlan(env, user, id, body) {
  const run = await loadRun(env, id);
  assertOpen(run);
  const key = String(body.site_key || '');
  if (!photosOf(run).sites.some((s) => s.key === key)) throw bad('그 현장 사진이 없습니다', 'bad_key');
  const verdict = body.verdict === 'ok' || body.verdict === 'bad' ? body.verdict : body.verdict == null ? null : undefined;
  if (verdict === undefined) throw bad('verdict 는 ok | bad | null', 'bad_verdict');
  const sum = run.result && typeof run.result === 'object' ? run.result : {};
  if (!(sum.plans && sum.plans[key])) throw bad('이 사진의 계획이 아직 없습니다', 'no_plan');
  const verdicts = { ...(sum.plan_verdicts || {}) };
  if (verdict === null && !body.memo) delete verdicts[key];
  else verdicts[key] = { verdict, memo: cleanText(body.memo, 500) || null, by: user.id, at: new Date().toISOString() };
  await db(() => updateById(env, 'fusion_gate_runs', id, { result: { ...sum, plan_verdicts: verdicts } }));
  return { site_key: key, verdict: verdicts[key] || null };
}

// ─── 조합 띄우기 ───

async function startPairs(env, user, id, body) {
  const run = await loadRun(env, id);
  assertOpen(run);
  if (run.kind !== 'fusion') throw bad('그림 회차가 아닙니다', 'bad_kind');
  const pairs = Array.isArray(body.pairs) ? body.pairs : [];
  if (!pairs.length || pairs.length > GATE_MAX_PAIRS) throw bad(`pairs 는 1 ~ ${GATE_MAX_PAIRS}개`, 'bad_pairs');
  const photos = photosOf(run);
  const spacing = Math.max(5, Math.min(120, Number(body.spacing_sec) || 20)) * 1000;
  const delay = Math.max(0, Math.min(3000, Number(body.delay_sec) || 0)) * 1000;
  const variants = body.variants === true;
  const sum = run.result && typeof run.result === 'object' ? run.result : {};
  // 2-나 (2026-12-07): 계획을 세운 사진은 대표님 ○ 받은 계획대로만 그린다 — 먼저 모두 확인하고 띄운다
  const placedOf = new Map();
  for (const p of pairs) {
    const site = photos.sites.find((s) => s.key === (p && p.site_key));
    if (site) usableSite(site); // 하나라도 지운 사진이면 아무 조합도 띄우지 않는다
    const entry = site && sum.plans && sum.plans[site.key];
    if (!entry) continue;
    const v = sum.plan_verdicts && sum.plan_verdicts[site.key];
    if (!v || v.verdict !== 'ok') throw bad(`${site.key}: 대표님 ○ 를 받은 계획만 그립니다`, 'plan_not_ok');
    const placed = planForJob(entry, site.space || null);
    if (!placed) throw bad(`${site.key}: 자리가 없는 계획입니다 (안내)`, 'plan_no_fit');
    placedOf.set(site.key, placed);
  }
  const refStyles = placedOf.size ? await cachedRefStyles(env, run, pairs, photos) : {};
  const started = [];
  let n = 0;
  for (const p of pairs) {
    const site = photos.sites.find((s) => s.key === (p && p.site_key));
    const ref = photos.refs.find((r) => r.key === (p && p.ref_key));
    const arm = p && p.arm != null ? String(p.arm) : 'main';
    if (!site || !ref || !KEY_RE.test(arm)) throw bad('없는 사진이거나 갈래 이름이 틀렸습니다', 'bad_pair');
    usableSite(site);
    const placed = placedOf.get(site.key) || null;
    const had = await db(() =>
      selectOne(env, 'fusion_gate_items', { run_id: `eq.${run.id}`, site_key: `eq.${site.key}`, ref_key: `eq.${ref.key}`, arm: `eq.${arm}`, select: 'id,generation_id' })
    );
    if (had && had.generation_id) {
      // 실패한 조합은 retry_failed 일 때만 다시 띄운다 — 같은 조합 행에 새 연출컷을 잇는다 (판정이 있었으면 지운다)
      const prev = body.retry_failed === true ? await selectOne(env, 'generations', { id: `eq.${had.generation_id}`, select: 'id,status,user_id,options' }) : null;
      if (!(prev && prev.status === 'failed' && prev.options && prev.options.gate === true)) {
        started.push({ item_id: had.id, generation_id: had.generation_id, site_key: site.key, ref_key: ref.key, arm, existed: true });
        continue;
      }
      // 실패한 관문 행은 지운다 — 조합 행이 새 연출컷을 가리키면 회차 지우기가 옛 행을 못 찾는다. 남은 그림은 날 그림뿐이다
      await deleteById(env, 'generations', prev.id);
      await removeObjects(env, [1, 2, 3].map((k) => `${prev.user_id}/${prev.id}/a${k}-raw.jpg`)).catch(() => {});
    }
    const options = {
      mode: 'fusion',
      gate: true,
      // 내부 확인용 — 관문을 돌린 사람의 「내 연출컷」 목록에 나오지 않고 공유 링크도 만들 수 없다 (share.js isInternalOnly · 목록의 internal_only 거르기)
      internal_only: true,
      gate_run: run.id,
      space: site.space || null,
      categories: site.categories,
      ...(site.request ? { customer_request: site.request } : {}),
      variants: placed ? false : variants, // 계획대로 그리는 행은 아직 1안만 (fusion-place.js)
      gate_params: run.params || {},
      ...(placed ? { plan: placed, ...(refStyles[ref.key] ? { ref_style: refStyles[ref.key] } : {}) } : {}),
    };
    // 그림 품목 — 계획 품목. TV장처럼 연출컷 품목 밖이면 사진의 첫 후보(행 표시용, 그림은 계획 품목)
    const category = placed && fusionCategories([placed.item]).length ? placed.item : site.categories[0] || 'storage';
    const inputs = {
      room: { path: site.path, url: '', mime: 'image/jpeg' },
      refs: [{ path: ref.path, url: '', mime: 'image/jpeg', role: 'style' }],
    };
    const row = await insertOne(env, 'generations', {
      user_id: user.id,
      parent_id: null,
      status: 'queued',
      progress: 0,
      step_label: '대기 중',
      category,
      title: `관문 ${run.round}회차 · ${site.key} × ${ref.key}${arm === 'main' ? '' : ` · ${arm}`}`.slice(0, 80),
      options,
      inputs,
      credit_ref: null,
      credit_cost: null,
      model: imageModel(env),
    });
    const item = had
      ? await db(() => updateById(env, 'fusion_gate_items', had.id, { generation_id: row.id, verdict: null, reason: null, memo: null, judged_by: null, judged_at: null }))
      : await db(() => insertOne(env, 'fusion_gate_items', { run_id: run.id, site_key: site.key, ref_key: ref.key, arm, generation_id: row.id }));
    const startAt = Date.now() + delay + n * spacing;
    n += 1;
    const stub = jobStub(env, row.id);
    if (!stub) throw new Error('GENERATE_JOB binding missing');
    const res = await stub.fetch('https://generate-job/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // 크레딧을 차감하지 않았다 — creditRef 가 없으면 실패해도 환불을 부르지 않는다. 마감 10분은 startAt 부터 센다
      body: JSON.stringify({ id: row.id, userId: user.id, creditRef: null, category: row.category, options, inputs, startedAt: startAt, startAt }),
    });
    if (!res.ok) throw new Error(`job start ${res.status}`);
    started.push({ item_id: item.id, generation_id: row.id, site_key: site.key, ref_key: ref.key, arm, start_at: new Date(startAt).toISOString() });
  }
  console.log(`[Gate] run ${run.id} started ${started.filter((s) => !s.existed).length} pairs (variants ${variants}, placed ${placedOf.size})`);
  return { started };
}

/**
 * 참고 사진 색 · 소재 — 회차에 한 번만 읽어 두고(result.ref_styles) 같은 참고 사진의 조합이 나눠 쓴다 (2회차 방안 「읽기 캐시」).
 * 못 읽은 사진은 비워 둔다 — 잡이 직접 읽는다.
 */
async function cachedRefStyles(env, run, pairs, photos) {
  const sum = run.result && typeof run.result === 'object' ? run.result : {};
  const have = { ...(sum.ref_styles || {}) };
  const want = [...new Set(pairs.map((p) => p && p.ref_key))].filter((k) => k && !have[k]);
  const all = Object.keys(CATEGORIES);
  let added = 0;
  for (const key of want) {
    const ref = photos.refs.find((r) => r.key === key);
    if (!ref) continue;
    try {
      const canvas = await prepareGuideCanvas(await fetchObjectBase64(env, ref.path));
      if (!canvas) continue;
      const { json } = await callClaudeJson(env, { prompt: buildRefStylePrompt({ categories: all }), image: canvas.png, schema: refStyleSchema(all), model: claudeModel(env), maxTokens: 4000 });
      const style = parseRefStyle(json, all);
      if (style) {
        have[key] = style;
        added += 1;
      }
    } catch (e) {
      console.warn(`[Gate] ref ${key} style read failed:`, String((e && e.message) || e).slice(0, 120));
    }
  }
  if (added) {
    const fresh = await loadRun(env, run.id);
    const s = fresh.result && typeof fresh.result === 'object' ? fresh.result : {};
    await db(() => updateById(env, 'fusion_gate_runs', run.id, { result: { ...s, ref_styles: { ...(s.ref_styles || {}), ...have } } }));
  }
  return have;
}

// ─── 회차 한 건 ───

async function getRun(env, id) {
  const run = await loadRun(env, id);
  const photos = photosOf(run);
  const items = (await db(() => selectMany(env, 'fusion_gate_items', { run_id: `eq.${run.id}`, select: '*', order: 'site_key.asc,ref_key.asc,arm.asc', limit: '2000' }))) || [];
  const genIds = items.map((i) => i.generation_id).filter(Boolean);
  const gens = genIds.length
    ? (await selectMany(env, 'generations', {
        id: `in.(${genIds.join(',')})`,
        select: 'id,status,progress,step_label,error,category,images,wall_analysis,elapsed_ms',
        limit: '2000',
      })) || []
    : [];
  const paths = [...photos.sites, ...photos.refs].map((p) => p.path);
  for (const g of gens) {
    for (const im of Array.isArray(g.images) ? g.images : []) {
      if (im && im.path) paths.push(im.path);
      for (const a of (im && Array.isArray(im.attempts) ? im.attempts : [])) if (a && a.path) paths.push(a.path);
    }
  }
  const signed = await signPaths(env, paths);
  const url = (p) => signed.get(p) || null;
  const byId = new Map(gens.map((g) => [g.id, g]));
  const outItems = items.map((i) => {
    const g = byId.get(i.generation_id);
    const images = g && Array.isArray(g.images) ? g.images : [];
    const base = images.find((im) => im && im.slot === 'base') || null;
    const fusion = g && g.wall_analysis && g.wall_analysis.fusion;
    return {
      id: i.id,
      site_key: i.site_key,
      ref_key: i.ref_key,
      arm: i.arm,
      verdict: i.verdict,
      reason: i.reason,
      memo: i.memo,
      judged_at: i.judged_at,
      generation: g
        ? {
            id: g.id,
            status: g.status,
            progress: g.progress,
            step_label: g.step_label,
            error: g.error,
            category: g.category,
            elapsed_ms: g.elapsed_ms,
            site: (g.wall_analysis && g.wall_analysis.site) || null,
            style: fusion ? { fronts: fusion.style && fusion.style.fronts, category_from: fusion.category_from } : null,
            // 2-나 — 계획대로 그린 행: 품목 · 구성 · 맞춘 어긋남
            placed: fusion && fusion.placed ? { item: fusion.item, composition: fusion.composition || null, mode: fusion.mode, align: (base && base.align) || null } : null,
            // 자동 검수 — 화면은 대표님이 판정한 뒤에만 보여 준다
            auto: base ? { passed: base.passed === true, verdict: base.structure && base.structure.verdict, reason: base.structure && base.structure.reason, issues: (base.structure && base.structure.issues) || [], rules: base.rules || [], draws: base.draws || 1,
              // 창문 규칙 (2026-12-02): 알림(가려 달라고 한 창이 가려졌나 covered_ok · cover_missed) · 가리기로 읽은 창 · 고객에게 나갔을 안내
              warns: (base.structure && base.structure.warns) || [], cover: (fusion && fusion.cover) || [], guidance: base.guidance || null } : null,
            images: images.map((im) => ({ slot: im.slot, label: im.label, url: url(im.path), pasted: im.pasted === true })),
            attempts: base && Array.isArray(base.attempts) ? base.attempts.map((a) => ({ n: a.n, verdict: a.verdict, codes: a.codes, url: url(a.path) })) : [],
          }
        : null,
    };
  });
  const judged = outItems.filter((i) => i.verdict);
  const finished = outItems.filter((i) => i.generation && ['done', 'failed'].includes(i.generation.status));
  const perSite = {};
  for (const i of outItems) {
    const s = (perSite[i.site_key] = perSite[i.site_key] || { total: 0, ok: 0, bad: 0 });
    s.total += 1;
    if (i.verdict === 'ok') s.ok += 1;
    if (i.verdict === 'bad') s.bad += 1;
  }
  return {
    run: { id: run.id, round: run.round, kind: run.kind, label: run.label, params: run.params, result: run.result, created_at: run.created_at, closed_at: run.closed_at },
    photos: {
      sites: photos.sites.map((p) => ({ key: p.key, label: p.label, space: p.space || null, categories: p.categories || [], item: p.item || null, request: p.request || null, source: String(p.source || '').split(':')[0], url: url(p.path), ...(p.withdrawn ? { withdrawn: true } : {}) })),
      refs: photos.refs.map((p) => ({ key: p.key, label: p.label, source: p.source, url: url(p.path) })),
    },
    items: outItems,
    summary: {
      total: outItems.length,
      finished: finished.length,
      // 그림이 끝내 안 나온 건은 × 로 센다 (대표님이 따로 누르지 않아도)
      no_result: finished.filter((i) => i.generation.status === 'failed').length,
      judged: judged.length,
      ok: judged.filter((i) => i.verdict === 'ok').length,
      bad: judged.filter((i) => i.verdict === 'bad').length,
      per_site: perSite,
    },
  };
}

// ─── 판정 · 끝내기 · 지우기 ───

async function judge(env, user, itemId, body) {
  if (!UUID_RE.test(String(itemId || ''))) throw new NotFoundError('조합을 찾을 수 없습니다');
  const item = await db(() => selectOne(env, 'fusion_gate_items', { id: `eq.${itemId}`, select: 'id,run_id' }));
  if (!item) throw new NotFoundError('조합을 찾을 수 없습니다');
  assertOpen(await loadRun(env, item.run_id));
  const verdict = body.verdict === 'ok' || body.verdict === 'bad' ? body.verdict : body.verdict == null ? null : undefined;
  if (verdict === undefined) throw bad('verdict 는 ok | bad | null', 'bad_verdict');
  const reason = verdict === 'bad' && body.reason != null ? body.reason : null;
  if (reason != null && !GATE_REASONS.includes(reason)) throw bad('모르는 사유입니다', 'bad_reason');
  const patch = {
    verdict,
    reason,
    memo: verdict ? cleanText(body.memo, 300) || null : null,
    judged_by: verdict ? user.id : null,
    judged_at: verdict ? new Date().toISOString() : null,
  };
  await db(() => updateById(env, 'fusion_gate_items', item.id, patch));
  return { item: { id: item.id, verdict, reason, memo: patch.memo } };
}

async function closeRun(env, id) {
  const run = await loadRun(env, id);
  if (!run.closed_at) await db(() => updateById(env, 'fusion_gate_runs', id, { closed_at: new Date().toISOString() }));
  return { closed: true };
}

async function deleteRun(env, id) {
  const run = await loadRun(env, id);
  if (!run.closed_at) throw conflict('끝낸 회차만 지울 수 있습니다', 'run_open');
  const items = (await db(() => selectMany(env, 'fusion_gate_items', { run_id: `eq.${run.id}`, select: 'generation_id', limit: '2000' }))) || [];
  const genIds = items.map((i) => i.generation_id).filter(Boolean);
  const gens = genIds.length ? (await selectMany(env, 'generations', { id: `in.(${genIds.join(',')})`, select: 'id,status,options,images', limit: '2000' })) || [] : [];
  if (gens.some((g) => !['done', 'failed'].includes(g.status))) throw conflict('아직 도는 조합이 있습니다', 'run_busy');
  const paths = [];
  for (const g of gens) {
    if (!g.options || g.options.gate !== true) continue; // 관문 행만 지운다
    for (const im of Array.isArray(g.images) ? g.images : []) {
      if (im && im.path) paths.push(im.path);
      for (const a of (im && Array.isArray(im.attempts) ? im.attempts : [])) if (a && a.path) paths.push(a.path);
    }
  }
  // 사진 세트는 다른 회차가 같이 쓰고 있지 않을 때만 지운다 (from_run 으로 이어 쓴 회차)
  const ph = photosOf(run);
  const mine = [...ph.sites, ...ph.refs].map((p) => p.path).filter((p) => typeof p === 'string' && p.startsWith('gate/'));
  let shared = new Set();
  if (mine.length) {
    const others = (await db(() => selectMany(env, 'fusion_gate_runs', { id: `neq.${run.id}`, select: 'photos', limit: '200' }))) || [];
    shared = new Set(others.flatMap((r) => [...photosOf(r).sites, ...photosOf(r).refs].map((p) => p.path)));
  }
  paths.push(...mine.filter((p) => !shared.has(p)));
  for (const g of gens) if (g.options && g.options.gate === true) await deleteById(env, 'generations', g.id);
  await removeObjects(env, [...new Set(paths)]);
  await db(() => deleteById(env, 'fusion_gate_runs', run.id));
  return { deleted: true, generations: gens.length, files: new Set(paths).size };
}

/** 라우터 — worker.js 가 /api/admin/fusion-gate… 를 넘긴다 */
export async function fusionGate(request, env, url) {
  const user = await verifyJwt(request, env);
  await assertHqPicker(env, user);
  const rest = url.pathname.replace(/^\/api\/admin\/fusion-gate\/?/, '');
  const seg = rest ? rest.split('/') : [];
  const m = request.method;
  if (seg[0] === 'runs' && seg.length === 1) {
    if (m === 'GET') return { success: true, ...(await listRuns(env)) };
    if (m === 'POST') return { success: true, ...(await createRun(env, user, await readJson(request))) };
    throw method();
  }
  if (seg[0] === 'runs' && seg.length === 2) {
    if (m === 'GET') return { success: true, ...(await getRun(env, seg[1])) };
    if (m === 'DELETE') return { success: true, ...(await deleteRun(env, seg[1])) };
    throw method();
  }
  if (seg[0] === 'runs' && seg.length === 3 && m === 'POST') {
    if (seg[2] === 'photos') return { success: true, ...(await addPhoto(env, seg[1], await readJson(request))) };
    if (seg[2] === 'spread') return { success: true, ...(await runSpread(env, seg[1], await readJson(request))) };
    if (seg[2] === 'start') return { success: true, ...(await startPairs(env, user, seg[1], await readJson(request))) };
    if (seg[2] === 'close') return { success: true, ...(await closeRun(env, seg[1])) };
    if (seg[2] === 'plan') return { success: true, ...(await runPlan(env, seg[1], await readJson(request))) };
    if (seg[2] === 'plan-verdict') return { success: true, ...(await judgePlan(env, user, seg[1], await readJson(request))) };
  }
  if (seg[0] === 'runs' && seg.length === 4 && seg[2] === 'sites' && m === 'POST') {
    if (!KEY_RE.test(seg[3])) throw bad('bad site key', 'bad_key');
    return { success: true, ...(await setSiteItem(env, seg[1], seg[3], await readJson(request))) };
  }
  if (seg[0] === 'items' && seg.length === 2 && m === 'POST') return { success: true, ...(await judge(env, user, seg[1], await readJson(request))) };
  if (seg[0] === 'consented' && seg.length === 1 && m === 'GET') return { success: true, ...(await listConsented(env, url.searchParams.get('before') || '')) };
  if (seg[0] === 'collection' && seg.length === 1 && m === 'GET') return { success: true, ...(await listCollection(env, url.searchParams.get('before') || '')) };
  throw new NotFoundError('Not found');
}

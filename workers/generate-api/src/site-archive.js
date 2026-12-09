/**
 * 현장 자료 — 본사 전용 (2026-12-09, DB 0107).
 *
 * 대표님 (2026-12-09): 「삼성노트 현장 사진은 시공사례에 올리는 거 아니고, 데이터베이스로 사용할 거임」
 *   → 앱 DB 비공개 · 쓰임 = AI 학습 · 관문 검사 + 비슷한 현장 찾기 + 견적 · 실측 참고 → 「진행」.
 *
 *   GET  /api/admin/site-archive/index   현장 · 사진 · 치수 모두 (짧은 칸 이름 — 화면이 찾기 · 치수 분포를 셈한다)
 *   POST /api/admin/site-archive/urls    사진 서명 주소 { ids:[사진 id …] (60장까지), size:'thumb'|'full' } (1시간)
 *
 * 누가: 다담 본사 대표 · 실장 또는 사이트 관리자 (hq-collection.js assertHqPicker). 아니면 403.
 * 응답에 버킷 경로를 싣지 않는다 — 사진은 id 로만 부르고 서명 주소로만 보여 준다.
 * 사진은 시공사례 · 고객 화면 어디에도 나가지 않는다. 관문에 넣을 때는 fusion-gate.js 가 gate/<회차>/ 로 복사한다.
 * DB 0107 적용 전이면 409 db_pending.
 */

import { verifyJwt } from './auth.js';
import { assertHqPicker } from './hq-collection.js';
import { OWNER_SIGNED_TTL_SEC, createSignedUrls } from './storage-urls.js';
import { ConflictError, DbError, NotFoundError, ValidationError, selectMany } from './supabase.js';

/**
 * 공간 열쇠 — DB 0107 의 CHECK 와 같은 열다섯 가지 · 같은 차례.
 * gate 는 관문에 넣을 때 미리 고르는 관문 공간(fusion-gate.js GATE_SPACES 열쇠) — 잠정, 관문 화면에서 사진마다 고친다.
 */
export const ARCHIVE_SPACES = Object.freeze({
  kitchen: { label: '주방', gate: 'kitchen' },
  fridge: { label: '냉장고장', gate: 'kitchen' },
  wardrobe: { label: '붙박이장', gate: 'bedroom_main' },
  shoe: { label: '신발장', gate: 'entrance' },
  dressroom: { label: '드레스룸', gate: 'dressroom' },
  storage: { label: '수납장', gate: 'living' },
  vanity: { label: '화장대', gate: 'bedroom_small' },
  study: { label: '책상·책장', gate: 'study' },
  bath: { label: '욕실', gate: 'other' },
  utility: { label: '다용도실', gate: 'laundry' },
  living: { label: '거실장', gate: 'living' },
  veranda: { label: '베란다', gate: 'laundry' },
  commercial: { label: '상업 공간', gate: 'office' },
  material: { label: '자재·제품', gate: 'other' },
  other: { label: '기타', gate: 'other' },
});

export const ARCHIVE_URL_MAX = 60;
const PAGE = 1000; // PostgREST 한 번에 돌려주는 줄 수 한도
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function archiveBucket(env) {
  return env.SITE_ARCHIVE_BUCKET || 'site-archive';
}

const bad = (message, code) => {
  const e = new ValidationError(message);
  if (code) e.code = code;
  return e;
};

function isMissingTable(e) {
  return e instanceof DbError && /42P01|PGRST205|site_archive/.test(String(e.message || ''));
}
async function db(fn) {
  try {
    return await fn();
  } catch (e) {
    if (isMissingTable(e)) {
      const c = new ConflictError('DB 0107 적용 전입니다');
      c.code = 'db_pending';
      throw c;
    }
    throw e;
  }
}

/** 표 하나를 1,000줄씩 끝까지 */
async function selectAll(env, table, select, order) {
  const out = [];
  for (let offset = 0; ; offset += PAGE) {
    const rows = (await db(() => selectMany(env, table, { select, order, limit: String(PAGE), offset: String(offset) }))) || [];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

async function readIndex(env) {
  const [sites, photos, measures] = await Promise.all([
    selectAll(env, 'site_archive_sites', 'id,source,source_ref,measured_on,site_name,spaces,memo', 'measured_on.desc.nullslast,source_ref.asc'),
    selectAll(env, 'site_archive_photos', 'id,site_id,source_ref,space,width,height,description', 'site_id.asc,source_ref.asc'),
    selectAll(env, 'site_archive_measures', 'id,site_id,photo_id,source_ref,seq,space,raw,label,axis,mm,mm2,uncertain,check_note', 'site_id.asc,source_ref.asc,seq.asc'),
  ]);
  return {
    spaces: ARCHIVE_SPACES,
    sites: sites.map((s) => ({ id: s.id, src: s.source, ref: s.source_ref, date: s.measured_on, name: s.site_name, spaces: s.spaces || [], memo: s.memo })),
    photos: photos.map((p) => ({ id: p.id, site: p.site_id, ref: p.source_ref, space: p.space, w: p.width, h: p.height, desc: p.description })),
    measures: measures.map((m) => ({
      site: m.site_id,
      photo: m.photo_id,
      ref: m.source_ref,
      seq: m.seq,
      space: m.space,
      raw: m.raw,
      label: m.label,
      axis: m.axis,
      mm: m.mm,
      mm2: m.mm2,
      unc: m.uncertain === true,
      check: m.check_note,
    })),
  };
}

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

async function signPhotos(env, body) {
  const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(String))] : [];
  if (!ids.length) return { urls: {} };
  if (ids.length > ARCHIVE_URL_MAX) throw bad(`한 번에 ${ARCHIVE_URL_MAX}장까지`, 'too_many');
  if (ids.some((id) => !UUID_RE.test(id))) throw bad('사진 id 가 아닙니다', 'bad_id');
  const size = body.size === 'full' ? 'full' : body.size === 'thumb' || body.size == null ? 'thumb' : null;
  if (!size) throw bad("size 는 'thumb' | 'full'", 'bad_size');
  const rows = (await db(() => selectMany(env, 'site_archive_photos', { id: `in.(${ids.join(',')})`, select: 'id,path,thumb_path' }))) || [];
  const pathOf = (r) => (size === 'thumb' && r.thumb_path ? r.thumb_path : r.path);
  let signed = new Map();
  try {
    signed = await createSignedUrls(env, archiveBucket(env), rows.map(pathOf), OWNER_SIGNED_TTL_SEC);
  } catch (e) {
    console.warn('[SiteArchive] sign failed:', e.message);
  }
  const urls = {};
  for (const r of rows) {
    const u = signed.get(pathOf(r));
    if (u) urls[r.id] = u;
  }
  return { urls, expires_in: OWNER_SIGNED_TTL_SEC };
}

/** 라우터 — worker.js 가 /api/admin/site-archive… 를 넘긴다 */
export async function siteArchive(request, env, url) {
  const user = await verifyJwt(request, env);
  await assertHqPicker(env, user);
  const rest = url.pathname.replace(/^\/api\/admin\/site-archive\/?/, '');
  const m = request.method;
  if (rest === 'index' && m === 'GET') return { success: true, ...(await readIndex(env)) };
  if (rest === 'urls' && m === 'POST') return { success: true, ...(await signPhotos(env, await readJson(request))) };
  throw new NotFoundError('Not found');
}

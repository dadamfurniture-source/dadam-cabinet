/**
 * 연출컷을 프로젝트 상담 단계 사진으로 잇기 (2026-12-07 대표님 「C · D › D2 프로젝트로 잇기」).
 *
 *   POST /company/projects/:id/renders   본문 { generation_id }
 *     → { project_id, generation_id, stage: 'consult', max, added, skipped: { exists, too_large, bad_type, unreadable, failed, limit },
 *         items: [{ key, result }] }
 *
 * 내가 만든 연출컷 하나의 완성 컷 모두와 올린 방 사진(1장)을 내 업체 프로젝트의 「상담」 단계 사진으로 베껴 넣는다.
 *
 * 누가: 그 업체의 active 구성원 (단계 사진 올리기와 같다 — company-project-files.js). 연출컷은 **부른 사람의 것**만.
 *   · 남의 연출컷 · 없는 연출컷은 똑같이 404 (있는지 알리지 않는다)
 *   · 다른 업체의 프로젝트 · 없는 프로젝트 · 휴지통에 간 프로젝트는 404
 *   · 프로젝트를 못 쓰는 업체는 projectCompanyOf 가 내는 그대로 403 not_project_company
 *
 * 어디서 읽나: generations.images[] 의 칸마다 · generations.inputs.room — distribution/consult-images.js 의
 *   renderRef · roomRef · readStorageImage 를 그대로 쓴다 (경로 규칙을 새로 짓지 않는다).
 *
 * 무엇으로 거르나 — **버킷 · DB 가 실제로 막는 것만** 본다: 5MB(PHOTO_MAX_BYTES) · JPEG/PNG.
 *   화소 한도(ledger/checks.js PHOTO_MAX_EDGE · PHOTO_MAX_PIXELS)는 여기서 쓰지 않는다. 그 한도는 앱이 사진을 줄여
 *   올리는 올리기 길(addProjectPhoto)의 규칙이고, 상담 단계 사진은 화면 표시만 한다. 연출컷은 만든 그대로(2K)라
 *   그 한도를 넘는 것이 보통이다 (2026-12-07 상위 결정 ①).
 *   형식은 확장자 · Content-Type 을 믿지 않고 바이트 머리(매직 넘버)로 정한다 — 그에 맞는 확장자 · content-type 으로 넣는다.
 *   WebP 처럼 JPEG/PNG 가 아닌 것은 건너뛴다.
 *
 * 한 장마다 결과 (items[].result — 화면이 까닭을 그대로 보여 준다)
 *   added       넣었다
 *   exists      이미 들어 있다 (같은 연출컷의 같은 칸 — 줄의 note 로 판정. 지운 사진은 세지 않는다 → 다시 넣는다)
 *   too_large   5MB 를 넘는다
 *   bad_type    JPEG · PNG 가 아니다 (WebP 등)
 *   unreadable  그림을 읽지 못했다 (버킷에 없음 · 읽기 실패 · 빈 파일)
 *   failed      넣다가 실패했다 (버킷 · DB 오류 — 다시 누르면 남은 것만 넣는다)
 *   limit       단계 사진 한도(STAGE_UPLOADS_MAX 장)가 찼다 — skipped.limit 이 한도 때문에 못 넣은 남은 수
 *
 * 출처 표시: project_files.note = 'render:<연출컷 id>:<칸 이름|room>' (새 칸 없음). 칸 이름은 images[].slot (base · v1 …),
 *   없거나 겹치면 차례 번호(1부터).
 * 일지: 한 장이라도 넣으면 render_attached 한 줄 (대상 generation, payload 는 넣은 수뿐).
 * 응답 · 로그에 고객 이름 · 버킷 경로 · 서명 주소를 싣지 않는다.
 */

import { ConflictError, NotFoundError, ValidationError, selectMany, selectOne } from './supabase.js';
import { projectCompanyOf } from './company-projects.js';
import { liveProjects } from './project-live.js';
import { isMissingRelation } from './work-order-data.js';
import { logProject } from './project-log.js';
import { PHOTO_MAX_BYTES } from './ledger/checks.js';
import { isUuid, renderRef, roomRef, readStorageImage } from './distribution/consult-images.js';
import { STAGE_UPLOADS_MAX, dbPending, putStagePhoto } from './company-project-files.js';

/** 연출컷이 들어가는 단계 */
export const RENDER_STAGE = 'consult';
/** 건너뛴 까닭 (added 말고) — 응답 skipped 의 키 */
export const RENDER_SKIPS = Object.freeze(['exists', 'too_large', 'bad_type', 'unreadable', 'failed', 'limit']);
export const ROOM_KEY = 'room';

const SLOT_RE = /^[a-z0-9_]{1,20}$/;
const notFoundProject = () => new NotFoundError('프로젝트를 찾을 수 없습니다');
const notFoundRender = () => new NotFoundError('연출컷을 찾을 수 없습니다');

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/**
 * 바이트 머리로 본 형식 — 'image/jpeg' | 'image/png' | null (WebP · HEIC · 그 밖은 null).
 * 가로 · 세로는 읽지 않는다 (ledger/checks.js sniffImage 는 크기까지 읽어 화소 검사에 쓴다 — 여기는 형식만).
 */
export function imageMimeOf(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < PNG_HEAD.length) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (PNG_HEAD.every((b, k) => bytes[k] === b)) return 'image/png';
  return null;
}

/** 줄의 출처 표시 */
export const renderNote = (generationId, key) => `render:${generationId}:${key}`;

/**
 * 넣을 것 — 완성 컷 차례대로, 끝에 방 사진. { items: [{ key, ref: { bucket, path } | null }], cuts: 완성 컷 수 }
 * 칸 이름은 images[].slot, 없거나 겹치면 차례 번호.
 */
export function renderItems(generation, bucket) {
  const images = Array.isArray(generation && generation.images) ? generation.images : [];
  const out = [];
  const seen = new Set([ROOM_KEY]);
  images.forEach((img, i) => {
    if (!img || typeof img !== 'object') return;
    const slot = typeof img.slot === 'string' && SLOT_RE.test(img.slot) && !seen.has(img.slot) ? img.slot : String(i + 1);
    if (seen.has(slot)) return;
    seen.add(slot);
    out.push({ key: slot, ref: renderRef([img], bucket) });
  });
  const cuts = out.length;
  const room = roomRef(generation && generation.inputs, bucket);
  if (room) out.push({ key: ROOM_KEY, ref: room });
  return { items: out, cuts };
}

/** POST /company/projects/:id/renders */
export async function attachProjectRenders(env, { user, params, body, ctx }) {
  const projectId = params && params.id;
  if (!isUuid(projectId)) throw new ValidationError('프로젝트 번호가 올바르지 않습니다');
  const generationId = body && body.generation_id;
  if (!isUuid(generationId)) throw new ValidationError('연출컷 번호가 올바르지 않습니다', { field: 'generation_id' });

  // 등급 밖 · 구성원 아님은 여기서 403 (프로젝트 길과 같은 오류)
  const { company } = await projectCompanyOf(env, user);
  // 휴지통에 간 프로젝트는 없는 것으로 (이 길에만 건다 — 올리기 길은 그대로)
  const project = await selectOne(env, 'projects', {
    id: `eq.${projectId}`,
    company_id: `eq.${company.id}`,
    ...(await liveProjects(env)),
    select: 'id',
  });
  if (!project) throw notFoundProject();

  // 부른 사람의 연출컷만 — 남의 것 · 없는 것은 같은 404
  const generation = await selectOne(env, 'generations', {
    id: `eq.${generationId}`,
    user_id: `eq.${user.id}`,
    select: 'id,images,inputs',
  });
  if (!generation) throw notFoundRender();
  const { items, cuts } = renderItems(generation, env.GENERATIONS_BUCKET || 'generations');
  if (!cuts) {
    const err = new ConflictError('아직 완성된 컷이 없는 연출컷입니다');
    err.code = 'no_renders';
    throw err;
  }

  // 그 단계에 지금 있는 사진 (지운 것 뺌) — 한도와 「이미 있음」을 여기서 본다
  let live;
  try {
    live =
      (await selectMany(env, 'project_files', {
        company_id: `eq.${company.id}`,
        project_id: `eq.${project.id}`,
        stage: `eq.${RENDER_STAGE}`,
        deleted_at: 'is.null',
        select: 'id,note',
        limit: '200',
      })) || [];
  } catch (e) {
    if (isMissingRelation(e)) throw dbPending();
    throw e;
  }
  const have = new Set(live.map((r) => r.note).filter((n) => typeof n === 'string' && n));
  let count = live.length;

  const results = [];
  for (const item of items) {
    const note = renderNote(generation.id, item.key);
    const done = (result) => results.push({ key: item.key, result });
    if (have.has(note)) {
      done('exists');
      continue;
    }
    if (count >= STAGE_UPLOADS_MAX) {
      done('limit');
      continue;
    }
    if (!item.ref) {
      done('unreadable');
      continue;
    }
    let bytes;
    try {
      ({ bytes } = await readStorageImage(env, item.ref, '그림이 없습니다'));
    } catch {
      done('unreadable');
      continue;
    }
    if (!bytes || !bytes.byteLength) {
      done('unreadable');
      continue;
    }
    if (bytes.byteLength > PHOTO_MAX_BYTES) {
      done('too_large');
      continue;
    }
    // 형식은 바이트 머리로 — 화소(가로 · 세로)는 보지 않는다 (머리말 참고)
    const mime = imageMimeOf(bytes);
    if (!mime) {
      done('bad_type');
      continue;
    }
    try {
      await putStagePhoto(env, {
        companyId: company.id,
        projectId: project.id,
        stage: RENDER_STAGE,
        bytes,
        mime,
        userId: user.id,
        note,
      });
    } catch (e) {
      // 표 · 버킷이 없으면 어느 것도 못 넣는다 — 그대로 409
      if (e && e.code === 'db_pending') throw e;
      // 경로 · 주소가 섞일 수 있는 오류 글은 적지 않는다 — 상태 값만
      console.warn('[project-renders] 넣기 실패:', item.key, (e && e.statusCode) || 'error');
      done('failed');
      continue;
    }
    have.add(note);
    count += 1;
    done('added');
  }

  const added = results.filter((r) => r.result === 'added').length;
  const skipped = Object.fromEntries(RENDER_SKIPS.map((k) => [k, results.filter((r) => r.result === k).length]));
  if (added) {
    await logProject(env, ctx, {
      companyId: company.id,
      projectId: project.id,
      actor: { id: user.id },
      type: 'render_attached',
      subject: { type: 'generation', id: generation.id },
      payload: { added },
    });
  }
  return {
    project_id: project.id,
    generation_id: generation.id,
    stage: RENDER_STAGE,
    max: STAGE_UPLOADS_MAX,
    added,
    skipped,
    items: results,
  };
}

/**
 * 실측 단계 사진 → 플래너 현장사진 자동 사본 (2026-12-04 대표님 「플래너 현장사진은 영업 실측 단계에서 올라간 사진이 자동으로 올라가게 해줘,
 *   수정되면 우선순위 2번으로 해줘」).
 *
 *   POST /planner/drafts/:id/measure-photos → { project, photos: [{ fileId, file, bytes, sha256, w, h, at }], live: [fileId] | null }
 *
 * 플래너 설계가 이어진 프로젝트(model.projectId — 내 팩토리 프로젝트)의 실측 단계 사진(project_files stage 'measure' · DB 0083)을
 * 그 설계의 사진(버킷 planner-photos · planner_draft_photos)으로 옮겨 둔다. 파일 이름은 measure-<사진 번호>.<형식> 하나로 정해져
 * 두 번 옮기지 않는다. 플래너에서 그 사본을 지웠으면(줄의 deleted_at) 다시 옮기지 않는다.
 *   photos = 지금 살아 있는 사본 (옮긴 차례 = 실측 사진 올린 차례) — 플래너가 설계 사진 목록(model.photos)에 현장사진 · 출처 measure 로 단다.
 *   live   = 지금 살아 있는 실측 사진 번호 — 원본이 지워졌는데 고치지 않은 사본은 플래너가 뺀다. 프로젝트가 없거나 표가 없으면 null.
 * 설계를 고칠 수 있는 사람(만든 사람 · 대표 · 실장)만 옮긴다 — 다른 구성원에게는 옮겨 둔 것만 돌려준다.
 * 철거 지시서 차례(work/job-sheet.js sitePhotosOf)에서 고치지 않은 사본은 2번(플래너 현장사진)에서 빠진다 — 1번 실측 사진과 같은 사진이라.
 */

import { selectMany, selectOne, insertOne } from './supabase.js';
import { isMissingRelation } from './work-order-data.js';
import { uploadObject } from './storage.js';
import { FILES_BUCKET } from './company-project-files.js';
import { PHOTOS_BUCKET, PHOTO_MAX_BYTES, assertEditor, liveDraftOf, plannerCompanyOf, sniffPhoto } from './planner-drafts.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 사본 파일 이름 머리 — measure-<project_files.id>.jpg|png */
export const MEASURE_COPY_PREFIX = 'measure-';
const MEASURE_STAGE = 'measure';
/** 한 번에 새로 옮기는 장 수 (나머지는 다음에 — 워커 한 번의 시간) · 읽는 실측 사진 줄 */
export const MEASURE_COPY_BATCH = 10;
const MEASURE_ROW_LIMIT = '30';

export const measureCopyFileOf = (row) => {
  const ext = /\.png$/i.test(String(row.path || '')) ? 'png' : 'jpg';
  return `${MEASURE_COPY_PREFIX}${row.id}.${ext}`;
};

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function readObject(env, bucket, path) {
  const res = await fetch(`${env.SUPABASE_URL}/storage/v1/object/${bucket}/${path}`, {
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
  });
  if (!res.ok) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  return bytes.byteLength && bytes.byteLength <= PHOTO_MAX_BYTES ? bytes : null;
}

/** POST /planner/drafts/:id/measure-photos */
export async function syncMeasurePhotos(env, { user, params }) {
  const { company, canManage } = await plannerCompanyOf(env, user);
  let d;
  try {
    d = await liveDraftOf(env, company.id, params && params.id);
  } catch (e) {
    if (isMissingRelation(e)) return { project: null, photos: [], live: null };
    throw e;
  }
  const projectId = d.model && typeof d.model.projectId === 'string' && UUID_RE.test(d.model.projectId) ? d.model.projectId : null;
  if (!projectId) return { project: null, photos: [], live: null };
  const project = await selectOne(env, 'projects', { id: `eq.${projectId}`, company_id: `eq.${company.id}`, select: 'id' });
  if (!project) return { project: null, photos: [], live: null };

  let rows;
  let copies;
  try {
    rows =
      (await selectMany(env, 'project_files', {
        company_id: `eq.${company.id}`,
        project_id: `eq.${projectId}`,
        stage: `eq.${MEASURE_STAGE}`,
        deleted_at: 'is.null',
        select: 'id,path,created_at',
        order: 'created_at.asc',
        limit: MEASURE_ROW_LIMIT,
      })) || [];
    copies =
      (await selectMany(env, 'planner_draft_photos', {
        company_id: `eq.${company.id}`,
        draft_id: `eq.${d.id}`,
        select: 'file,bytes,sha256,width,height,deleted_at',
        limit: '500',
      })) || [];
  } catch (e) {
    if (isMissingRelation(e)) return { project: projectId, photos: [], live: null };   // DB 0083 적용 전
    throw e;
  }
  const copyOf = new Map(copies.filter((c) => String(c.file || '').startsWith(MEASURE_COPY_PREFIX)).map((c) => [c.file, c]));
  let editor = true;
  try {
    assertEditor(d, user, canManage);
  } catch {
    editor = false;
  }

  const photos = [];
  let made = 0;
  for (const r of rows) {
    if (!UUID_RE.test(String(r.id || ''))) continue;
    const file = measureCopyFileOf(r);
    let c = copyOf.get(file);
    if (c && c.deleted_at) continue;   // 플래너에서 지운 사본 — 다시 옮기지 않는다
    if (!c) {
      if (!editor || made >= MEASURE_COPY_BATCH) continue;
      made += 1;
      try {
        const bytes = await readObject(env, FILES_BUCKET, r.path);
        const img = bytes ? sniffPhoto(bytes) : null;
        if (!img || (img.ext !== 'jpg' && img.ext !== 'png') || !file.endsWith(`.${img.ext}`)) continue;
        const sha256 = hex(await crypto.subtle.digest('SHA-256', bytes));
        await uploadObject(env, PHOTOS_BUCKET, `${company.id}/${d.id}/${file}`, bytes, img.mime, { upsert: true });
        c = { file, bytes: bytes.byteLength, sha256, width: img.w || null, height: img.h || null };
        await insertOne(env, 'planner_draft_photos', {
          company_id: company.id,
          draft_id: d.id,
          file,
          mime: img.mime,
          bytes: c.bytes,
          width: c.width,
          height: c.height,
          sha256,
          created_by: user.id,
        });
      } catch (e) {
        console.warn('[planner-measure-photos] 실측 사진을 옮기지 못했습니다 — 다음에 다시:', e && e.message);
        continue;
      }
    }
    photos.push({ fileId: r.id, file, bytes: c.bytes, sha256: c.sha256, w: c.width || null, h: c.height || null, at: r.created_at || null });
  }
  return { project: projectId, photos, live: rows.map((r) => r.id).filter((id) => UUID_RE.test(String(id || ''))) };
}

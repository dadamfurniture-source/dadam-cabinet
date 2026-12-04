/**
 * 철거 지시서 현장 사진 한 장 · 실측 단계 사진 → 플래너 현장사진 자동 사본
 *   (2026-12-04 대표님 「우선 순위 한 장만 올라가도록, 1. 영업 실측 단계 사진, 2. 플래너 현장사진(플래너 현장사진은 영업 실측 단계에서
 *    올라간 사진이 자동으로 올라가게 해줘, 수정되면 우선순위 2번으로 해줘.) 3. 연출컷에서 고객이 직접 올린 사진.」)
 *
 * 고정하는 것
 *   1) 사무실 차례 = 실측 단계 → 플래너 현장사진(고치지 않은 실측 사본 뺌) → 고객 연출컷 사진(v3 동의 · 그 업체 상담만). 한 장만
 *   2) 작업자 차례 = 실측 단계 → 플래너 현장사진 (고객 사진은 읽지도 않는다)
 *   3) POST /planner/drafts/:id/measure-photos — 설계가 이어진 프로젝트의 실측 사진을 한 번만 옮긴다. 지운 사본은 다시 옮기지 않는다.
 *      고칠 수 있는 사람만 옮기고, 원본이 지워지면 live 에서 빠진다
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { FILES_BUCKET } from '../src/company-project-files.js';
import { PHOTOS_BUCKET } from '../src/planner-drafts.js';
import { sitePhotosOf, isUneditedMeasureCopy, SITE_PHOTO_LABEL } from '../src/work/job-sheet.js';
import { measureCopyFileOf } from '../src/planner-measure-photos.js';
import { createFake, callWorker, objectsOf, withFetch, ENV, SB } from './helpers/distribution-fake.js';

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = (d, h = 0) => `2026-12-${String(d).padStart(2, '0')}T${String(h).padStart(2, '0')}:00:00.000Z`;

const A = cid(1);
const B = cid(2);
const HQ_CO = cid(9);
const OWNER_A = uid(11);
const STAFF_A = uid(13);
const P1 = rid(11);
const PB = rid(15);
const D1 = rid(31);
const DRAFT = 'kitchen-cd34';
const F1 = rid(201);
const F2 = rid(202);

/** 가장 작은 PNG 머리 */
function png(w = 4, h = 3) {
  const u8 = new Uint8Array(33);
  u8.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(u8.buffer);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return u8;
}

const measureRow = (id, created_at, extra = {}) => ({
  id, company_id: A, project_id: P1, stage: 'measure', path: `${A}/${P1}/${id}.png`, note: null, created_by: STAFF_A, created_at, deleted_at: null, deleted_by: null, ...extra,
});
const draftPhoto = (file, extra = {}) => ({ company_id: A, draft_id: DRAFT, file, mime: 'image/jpeg', bytes: 10, width: 4, height: 3, sha256: 'a'.repeat(64), created_at: at(1), deleted_at: null, ...extra });
const copyOf = (fileId, edited) => ({
  id: `measure-${fileId}`, kind: 'site', file: `measure-${fileId}.png`, addedAt: at(3),
  source: Object.assign({ type: 'measure', fileId }, edited ? { edited: true } : {}),
});

function tables({ files = [], photos = [], draftPhotos = [], consultations = [], generations = [], projectId = P1 } = {}) {
  return {
    companies: [
      { id: A, kind: 'partner', name: '가나 팩토리', plan: 'agent', status: 'active' },
      { id: B, kind: 'partner', name: '다라 가구', plan: 'expert', status: 'active' },
      { id: HQ_CO, kind: 'hq', name: '본사', plan: null, status: 'active' },
    ],
    company_members: [
      { company_id: A, user_id: OWNER_A, role: 'owner', status: 'active' },
      { company_id: A, user_id: STAFF_A, role: 'staff', status: 'active' },
    ],
    profiles: [],
    projects: [
      { id: P1, company_id: A, customer_id: null, title: '예시 주방', status: 'active', created_at: at(1) },
      { id: PB, company_id: B, customer_id: null, title: '남의 프로젝트', status: 'active', created_at: at(1) },
    ],
    designs: [{ id: D1, company_id: A, source: 'planner-lite', source_ref: DRAFT, project_id: projectId }],
    project_files: files,
    planner_drafts: [
      { company_id: A, id: DRAFT, name: '주방', item: 'sink', rev: 1, created_by: OWNER_A, discarded_at: null, model: { id: DRAFT, projectId, walls: [], photos } },
    ],
    planner_draft_photos: draftPhotos,
    consultations,
    generations,
  };
}

const make = (opts, objects = {}) => createFake({ tables: tables(opts), nowMs: Date.parse(at(4)), objects, buckets: [FILES_BUCKET, PHOTOS_BUCKET] });
const signed = (bucket, path) => `${SB}/storage/v1/object/sign/${bucket}/${path}?token=t3600`;
const pick = (fake, opts = {}) => withFetch(fake, () => sitePhotosOf(ENV, { designId: D1, ...opts }));

// ── 차례 ─────────────────────────────────────────────────────────

test('사무실 차례 ① 실측 단계 사진 — 가장 새 것 한 장 (다른 단계 · 지운 것 · 남의 프로젝트 빼고)', async () => {
  const fake = make({
    files: [
      measureRow(F1, at(1)),
      measureRow(F2, at(2)),
      measureRow(rid(203), at(3), { stage: 'install' }),
      measureRow(rid(204), at(3), { deleted_at: at(3, 1) }),
      measureRow(rid(205), at(3), { company_id: B, project_id: PB, path: `${B}/${PB}/${rid(205)}.png` }),
    ],
    photos: [{ id: 'photo-aaaa-0001', kind: 'site', file: 'photo-aaaa-0001.jpg', addedAt: at(3) }],
    draftPhotos: [draftPhoto('photo-aaaa-0001.jpg')],
  });
  const got = await pick(fake);
  assert.deepEqual(got, [{ url: signed(FILES_BUCKET, `${A}/${P1}/${F2}.png`), w: null, h: null, tier: 'measure', label: SITE_PHOTO_LABEL.measure }]);
  assert.equal(fake.calls.some((c) => c.table === 'planner_drafts'), false, '1번이 있으면 다음 차례를 읽지 않는다');
  // 다른 팩토리를 위해 부르면 (작업자 보기 — 작업을 낸 팩토리가 아니다) 없음
  assert.deepEqual(await pick(make(), { companyId: B }), []);
});

test('사무실 차례 ② 플래너 현장사진 — 고치지 않은 실측 사본은 빼고, 고친 사본은 넣는다 (가장 새 것)', async () => {
  const photos = [{ id: 'photo-aaaa-0001', kind: 'site', file: 'photo-aaaa-0001.jpg', addedAt: at(1) }, { id: 'photo-aaaa-0002', kind: 'ai', file: 'photo-aaaa-0002.jpg', addedAt: at(3) }, copyOf(F1, false)];
  const draftPhotos = [draftPhoto('photo-aaaa-0001.jpg'), draftPhoto('photo-aaaa-0002.jpg'), draftPhoto(`measure-${F1}.png`)];
  const plain = await pick(make({ photos, draftPhotos }));
  assert.deepEqual(plain.map((p) => [p.url, p.tier, p.label]), [[signed(PHOTOS_BUCKET, `${A}/${DRAFT}/photo-aaaa-0001.jpg`), 'planner', '플래너 현장사진']]);
  const edited = await pick(make({ photos: [photos[0], copyOf(F1, true)], draftPhotos }));
  assert.deepEqual(edited.map((p) => p.url), [signed(PHOTOS_BUCKET, `${A}/${DRAFT}/measure-${F1}.png`)], '고친 사본이 더 새 것');
  assert.equal(isUneditedMeasureCopy(copyOf(F1, false)), true);
  assert.equal(isUneditedMeasureCopy(copyOf(F1, true)), false);
  assert.equal(isUneditedMeasureCopy(photos[0]), false);
});

test('사무실 차례 ③ 고객이 연출컷에서 올린 사진 — v3 동의 사본 · 그 업체에 바로 온 상담만, 작업자 보기에는 없다', async () => {
  const origin = (id, version, gen) => ({ id, company_id: HQ_CO, project_id: null, origin_consultation_id: null, generation_id: gen, third_party_agreed_at: at(1), consent_version: version, created_at: at(1) });
  const copyConsult = (id, originId, created_at) => ({ id, company_id: A, project_id: P1, origin_consultation_id: originId, generation_id: null, created_at });
  const generations = [
    { id: rid(401), inputs: { room: { path: `u1/${rid(401)}/room.jpg` } } },
    { id: rid(402), inputs: { room: { path: `u1/${rid(402)}/room.jpg` } } },
  ];
  // 새 상담은 옛 동의(v2) — 건너뛰고 v3 상담의 방 사진
  const fake = make({
    consultations: [origin(rid(301), 'v3', rid(401)), origin(rid(302), 'v2', rid(402)), copyConsult(rid(311), rid(301), at(1)), copyConsult(rid(312), rid(302), at(2))],
    generations,
  });
  const got = await pick(fake);
  assert.deepEqual(got.map((p) => [p.url, p.tier, p.label]), [[signed('generations', `u1/${rid(401)}/room.jpg`), 'customer', '고객이 연출컷에서 올린 사진']]);
  // 작업자 보기 — 상담 · 연출컷을 읽지도 않는다
  const w = make({ consultations: [origin(rid(301), 'v3', rid(401)), copyConsult(rid(311), rid(301), at(1))], generations });
  assert.deepEqual(await pick(w, { worker: true }), []);
  assert.equal(w.calls.some((c) => c.table === 'consultations' || c.table === 'generations'), false);
  // v2 만 있으면 없음
  assert.deepEqual(await pick(make({ consultations: [origin(rid(302), 'v2', rid(402)), copyConsult(rid(312), rid(302), at(2))], generations })), []);
  // 그 업체에 바로 온 상담 (사본 아님) — 그대로
  const direct = { id: rid(321), company_id: A, project_id: P1, origin_consultation_id: null, generation_id: rid(402), third_party_agreed_at: null, consent_version: null, created_at: at(2) };
  assert.equal((await pick(make({ consultations: [direct], generations })))[0].tier, 'customer');
  // 프로젝트가 없는 설계 — 실측 · 고객 사진 없음
  assert.deepEqual(await pick(make({ projectId: null, consultations: [direct], generations })), []);
});

// ── 실측 사진 → 플래너 사본 ──────────────────────────────────────

test('POST /planner/drafts/:id/measure-photos — 실측 사진을 한 번만 옮기고, 지운 사본은 다시 옮기지 않는다', async () => {
  const objects = { [`${FILES_BUCKET}/${A}/${P1}/${F1}.png`]: { bytes: png(), type: 'image/png' }, [`${FILES_BUCKET}/${A}/${P1}/${F2}.png`]: { bytes: png(8, 6), type: 'image/png' } };
  const fake = make({ files: [measureRow(F1, at(1)), measureRow(F2, at(2)), measureRow(rid(203), at(3), { stage: 'install' })] }, objects);
  const sync = async (token) => {
    const r = await callWorker(worker, fake, `/planner/drafts/${DRAFT}/measure-photos`, token, { method: 'POST', body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.data;
  };
  // 고칠 수 없는 직원 — 옮기지 않는다
  const staff = await sync(STAFF_A);
  assert.deepEqual([staff.project, staff.photos, staff.live], [P1, [], [F1, F2]]);
  assert.deepEqual(objectsOf(fake, PHOTOS_BUCKET), []);

  const first = await sync(OWNER_A);
  assert.equal(first.project, P1);
  assert.deepEqual(first.photos.map((p) => [p.fileId, p.file, p.w, p.h]), [[F1, `measure-${F1}.png`, 4, 3], [F2, `measure-${F2}.png`, 8, 6]]);
  assert.match(first.photos[0].sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(objectsOf(fake, PHOTOS_BUCKET).sort(), [`${A}/${DRAFT}/measure-${F1}.png`, `${A}/${DRAFT}/measure-${F2}.png`]);
  assert.deepEqual(fake.db.planner_draft_photos.map((r) => [r.file, r.mime, r.created_by]), [[`measure-${F1}.png`, 'image/png', OWNER_A], [`measure-${F2}.png`, 'image/png', OWNER_A]]);
  assert.equal(measureCopyFileOf({ id: F1, path: 'x/y.jpg' }), `measure-${F1}.jpg`);

  // 두 번째 — 다시 옮기지 않는다 · 직원에게도 옮겨 둔 것은 보인다
  const uploads = fake.calls.filter((c) => c.method === 'UPLOAD').length;
  assert.deepEqual((await sync(OWNER_A)).photos.map((p) => p.fileId), [F1, F2]);
  assert.deepEqual((await sync(STAFF_A)).photos.map((p) => p.fileId), [F1, F2]);
  assert.equal(fake.calls.filter((c) => c.method === 'UPLOAD').length, uploads);

  // 플래너에서 사본을 지웠다 → 다시 옮기지 않는다. 원본을 지웠다 → live 에서 빠진다
  fake.db.planner_draft_photos.find((r) => r.file === `measure-${F1}.png`).deleted_at = at(4);
  fake.db.project_files.find((r) => r.id === F2).deleted_at = at(4);
  const after = await sync(OWNER_A);
  assert.deepEqual([after.photos, after.live], [[], [F1]]);
  assert.equal(fake.calls.filter((c) => c.method === 'UPLOAD').length, uploads);
});

test('POST /planner/drafts/:id/measure-photos — 프로젝트에 안 이어진 설계 · 남의 프로젝트면 아무것도 안 한다', async () => {
  const none = make({ projectId: null, files: [measureRow(F1, at(1))] });
  const r = await callWorker(worker, none, `/planner/drafts/${DRAFT}/measure-photos`, OWNER_A, { method: 'POST', body: {} });
  assert.deepEqual(r.json.data, { project: null, photos: [], live: null });
  const other = make({ projectId: PB });
  const r2 = await callWorker(worker, other, `/planner/drafts/${DRAFT}/measure-photos`, OWNER_A, { method: 'POST', body: {} });
  assert.deepEqual(r2.json.data, { project: null, photos: [], live: null });
  assert.equal(other.calls.some((c) => c.table === 'project_files'), false);
});

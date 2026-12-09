#!/usr/bin/env node
// ============================================================
// 현장 자료 올리기 (DB 0107) — 이 PC 에서 만든 묶음 폴더를 버킷 site-archive 와 표 셋에 넣는다.
//
//   2026-12-09 대표님 「삼성노트 현장 사진은 … 데이터베이스로 사용할 거임」 → 앱 DB 비공개 · 「진행」.
//
//   묶음 폴더:  data.json   { version: 1, source, sites[], photos[], measures[] }
//               p/<이름>.jpg (긴 변 2,048px) · t/<이름>.jpg (목록용)
//               (사진 · 글은 묶음을 만들 때 이미 줄이고 동 · 호수 · 연락처를 지웠다 — 이 도구는 검사만 한다)
//
// 쓰는 법:
//   node scripts/site-archive-upload.mjs <묶음 폴더>          검사 + 지금 DB 에 몇 줄 있는지 (아무것도 바꾸지 않는다)
//   node scripts/site-archive-upload.mjs <묶음 폴더> --go     사진 올리기(이미 있는 파일은 건너뜀) → 표 셋에 한 트랜잭션으로 넣기
//
// 다시 돌려도 된다: id 가 묶음에 정해져 있고, 넣기는 ON CONFLICT DO NOTHING 이다.
// 사진을 먼저 올리고 줄은 나중에 넣는다 — 줄이 없는 사진을 가리키는 일이 없게.
// 접속값: SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY · SUPABASE_DB_PASSWORD (환경 변수 또는 mcp-server/.env, db-connect.mjs 와 같다).
// 비밀값 · 서명 주소는 어디에도 찍지 않는다.
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, connect } from './db-connect.mjs';

export const BUCKET = 'site-archive';
export const SPACES = ['kitchen', 'fridge', 'wardrobe', 'shoe', 'dressroom', 'storage', 'vanity', 'study', 'bath', 'utility', 'living', 'veranda', 'commercial', 'material', 'other'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REF_RE = /^[A-Za-z0-9_-]{1,40}$/;
const PHONE_RE = /01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/;
const DONGHO_RE = /\d{1,4}\s*동\s*-?\s*\d{1,4}\s*호|(?<!\d)\d{3,4}\s*[-_]\s*\d{3,4}(?!\d)/;

export const SITE_COLS = ['id', 'source', 'source_ref', 'measured_on', 'site_name', 'spaces', 'memo'];
export const PHOTO_COLS = ['id', 'site_id', 'source_ref', 'space', 'path', 'thumb_path', 'width', 'height', 'bytes', 'description'];
export const MEASURE_COLS = ['id', 'site_id', 'photo_id', 'source_ref', 'seq', 'space', 'raw', 'label', 'axis', 'mm', 'mm2', 'uncertain', 'check_note'];

const len = (s, n) => s == null || (typeof s === 'string' && s.length <= n);
const intIn = (v, lo, hi) => v == null || (Number.isInteger(v) && v >= lo && v <= hi);

/**
 * 묶음 검사 — 표의 제약과 같은 것 + 동 · 호수 · 전화번호가 남지 않았나. 틀린 것 목록(최대 30)을 돌려준다.
 * @param {object} data   data.json
 * @param {(rel:string)=>boolean} [exists]  사진 파일이 있나 (시험에서는 빼도 된다)
 */
export function checkBundle(data, exists) {
  const errs = [];
  const add = (m) => errs.length < 30 && errs.push(m);
  if (!data || data.version !== 1) add('version 은 1');
  const sites = Array.isArray(data && data.sites) ? data.sites : [];
  const photos = Array.isArray(data && data.photos) ? data.photos : [];
  const measures = Array.isArray(data && data.measures) ? data.measures : [];
  const siteIds = new Set();
  const siteRefs = new Set();
  for (const s of sites) {
    if (!UUID_RE.test(s.id) || siteIds.has(s.id)) add(`현장 id ${s.id}`);
    siteIds.add(s.id);
    if (!['samsung_notes', 'upload'].includes(s.source)) add(`현장 출처 ${s.source}`);
    if (!REF_RE.test(s.source_ref) || siteRefs.has(`${s.source}:${s.source_ref}`)) add(`현장 번호 ${s.source_ref}`);
    siteRefs.add(`${s.source}:${s.source_ref}`);
    if (s.measured_on != null && !/^\d{4}-\d{2}-\d{2}$/.test(s.measured_on)) add(`실측한 날 ${s.measured_on}`);
    if (!len(s.site_name, 80) || !len(s.memo, 4000)) add(`현장 ${s.source_ref} 글 길이`);
    if (!Array.isArray(s.spaces) || s.spaces.some((x) => !SPACES.includes(x))) add(`현장 ${s.source_ref} 공간`);
    for (const t of [s.site_name, s.memo]) {
      if (t && (PHONE_RE.test(t) || DONGHO_RE.test(t))) add(`현장 ${s.source_ref} 에 동 · 호수 또는 전화번호가 남았다`);
    }
  }
  const photoIds = new Set();
  const photoRefs = new Set();
  const paths = new Set();
  for (const p of photos) {
    if (!UUID_RE.test(p.id) || photoIds.has(p.id)) add(`사진 id ${p.id}`);
    photoIds.add(p.id);
    if (!siteIds.has(p.site_id)) add(`사진 ${p.id} 의 현장이 없다`);
    if (!REF_RE.test(p.source_ref) || photoRefs.has(`${p.site_id}:${p.source_ref}`)) add(`사진 원본 ${p.source_ref}`);
    photoRefs.add(`${p.site_id}:${p.source_ref}`);
    if (!SPACES.includes(p.space)) add(`사진 ${p.source_ref} 공간 ${p.space}`);
    if (!/^p\/[A-Za-z0-9_-]{1,64}\.jpg$/.test(p.path) || paths.has(p.path)) add(`사진 자리 ${p.path}`);
    paths.add(p.path);
    if (p.thumb_path != null && !/^t\/[A-Za-z0-9_-]{1,64}\.jpg$/.test(p.thumb_path)) add(`작은 그림 자리 ${p.thumb_path}`);
    if (!intIn(p.width, 1, 10000) || !intIn(p.height, 1, 10000) || !intIn(p.bytes, 1, 10485760)) add(`사진 ${p.source_ref} 크기`);
    if (!len(p.description, 300)) add(`사진 ${p.source_ref} 설명 길이`);
    if (p.description && PHONE_RE.test(p.description)) add(`사진 ${p.source_ref} 설명에 전화번호`);
    if (exists && (!exists(p.path) || (p.thumb_path && !exists(p.thumb_path)))) add(`사진 파일이 없다 ${p.path}`);
  }
  const mKeys = new Set();
  for (const m of measures) {
    if (!UUID_RE.test(m.id)) add(`치수 id ${m.id}`);
    if (!siteIds.has(m.site_id)) add(`치수 ${m.id} 의 현장이 없다`);
    if (m.photo_id != null && !photoIds.has(m.photo_id)) add(`치수 ${m.id} 의 사진이 없다`);
    const k = `${m.site_id}:${m.source_ref}:${m.seq}`;
    if (!REF_RE.test(m.source_ref) || !intIn(m.seq, 1, 999) || mKeys.has(k)) add(`치수 차례 ${m.source_ref} ${m.seq}`);
    mKeys.add(k);
    if (m.space != null && !SPACES.includes(m.space)) add(`치수 공간 ${m.space}`);
    if (typeof m.raw !== 'string' || !m.raw.length || m.raw.length > 120) add(`치수 글 ${m.id}`);
    if (!len(m.label, 80) || !len(m.check_note, 300)) add(`치수 ${m.id} 글 길이`);
    if (m.axis != null && !['W', 'H', 'D', 'L'].includes(m.axis)) add(`치수 축 ${m.axis}`);
    if (!intIn(m.mm, 0, 99999) || !intIn(m.mm2, 0, 99999)) add(`치수 숫자 ${m.raw}`);
    if (typeof m.uncertain !== 'boolean') add(`치수 ${m.id} 불확실 표시`);
    if (PHONE_RE.test(m.raw) || (m.check_note && PHONE_RE.test(m.check_note))) add(`치수 ${m.id} 에 전화번호`);
  }
  return { errors: errs, counts: { sites: sites.length, photos: photos.length, measures: measures.length } };
}

/** 행 목록 → 정한 칸만 (json_populate_recordset 에 넘길 것) */
export function pick(rows, cols) {
  return rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] === undefined ? null : r[c]])));
}

/** INSERT … SELECT … FROM json_populate_recordset … ON CONFLICT DO NOTHING */
export function insertSql(table, cols) {
  const list = cols.join(', ');
  return `INSERT INTO public.${table} (${list}) SELECT ${list} FROM json_populate_recordset(NULL::public.${table}, $1::json) ON CONFLICT DO NOTHING`;
}

function readEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
}

function storageConfig() {
  const fileEnv = readEnvFile(path.join(ROOT, 'mcp-server', '.env'));
  const get = (k) => process.env[k] || fileEnv[k] || '';
  const url = get('SUPABASE_URL');
  // 2026-10-23 부터 예전 JWT 키(service_role)는 막혔다 — 새 비밀 키 SUPABASE_SECRET_KEY 를 먼저 쓴다
  const key = get('SUPABASE_SECRET_KEY') || get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL · SUPABASE_SECRET_KEY 가 없다 (환경 변수 또는 mcp-server/.env)');
  return { url, key };
}

/** 새 비밀 키(sb_…)는 apikey 머리에만, 옛 JWT 키는 Authorization 에도 */
export function authHeaders(key) {
  const h = { apikey: key };
  if (!key.startsWith('sb_')) h.Authorization = `Bearer ${key}`;
  return h;
}

/** 버킷 안 폴더의 파일 이름 모두 (1,000개씩) */
async function listNames(cfg, prefix) {
  const names = new Set();
  for (let offset = 0; ; offset += 1000) {
    const res = await fetch(`${cfg.url}/storage/v1/object/list/${BUCKET}`, {
      method: 'POST',
      headers: { ...authHeaders(cfg.key), 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!res.ok) throw new Error(`버킷 목록 ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const rows = await res.json();
    for (const r of rows) if (r && r.name) names.add(`${prefix}${r.name}`);
    if (rows.length < 1000) return names;
  }
}

async function uploadOne(cfg, rel, file) {
  const res = await fetch(`${cfg.url}/storage/v1/object/${BUCKET}/${rel}`, {
    method: 'POST',
    headers: {
      ...authHeaders(cfg.key),
      'Content-Type': 'image/jpeg',
      'x-upsert': 'true',
      'Cache-Control': 'private, max-age=3600',
    },
    body: fs.readFileSync(file),
  });
  if (!res.ok) throw new Error(`올리기 ${res.status} (${rel}): ${(await res.text()).slice(0, 160)}`);
}

async function countRows(client) {
  const out = {};
  for (const t of ['site_archive_sites', 'site_archive_photos', 'site_archive_measures']) {
    const r = await client.query(`select count(*)::int as n from public.${t}`);
    out[t] = r.rows[0].n;
  }
  return out;
}

async function main(argv) {
  const dir = argv.find((a) => !a.startsWith('--'));
  const go = argv.includes('--go');
  if (!dir) {
    console.log('쓰는 법: node scripts/site-archive-upload.mjs <묶음 폴더> [--go]');
    process.exit(2);
  }
  const data = JSON.parse(fs.readFileSync(path.join(dir, 'data.json'), 'utf8'));
  const { errors, counts } = checkBundle(data, (rel) => fs.existsSync(path.join(dir, rel)));
  console.log(`묶음: 현장 ${counts.sites} · 사진 ${counts.photos} · 치수 ${counts.measures}`);
  if (errors.length) {
    console.log(`검사에서 멈춤 — 틀린 것 ${errors.length}${errors.length >= 30 ? '+' : ''}:`);
    for (const e of errors) console.log(`  · ${e}`);
    process.exit(1);
  }
  console.log('검사 통과 (제약 · 동 · 호수 · 전화번호 · 파일)');

  const client = await connect();
  try {
    let before;
    try {
      before = await countRows(client);
    } catch (e) {
      if (/does not exist/.test(String(e.message))) {
        console.log('DB 0107 적용 전이다 — 먼저 0107 을 적용한다.');
        process.exit(1);
      }
      throw e;
    }
    console.log(`지금 DB: 현장 ${before.site_archive_sites} · 사진 ${before.site_archive_photos} · 치수 ${before.site_archive_measures}`);
    if (!go) {
      console.log('바꾼 것 없음. 넣으려면 끝에 --go');
      return;
    }

    const cfg = storageConfig();
    const have = new Set([...(await listNames(cfg, 'p/')), ...(await listNames(cfg, 't/'))]);
    const todo = [];
    for (const p of data.photos) for (const rel of [p.path, p.thumb_path]) if (rel && !have.has(rel)) todo.push(rel);
    console.log(`사진 파일: 이미 있음 ${have.size} · 올릴 것 ${todo.length}`);
    let done = 0;
    const queue = todo.slice();
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (queue.length) {
          const rel = queue.shift();
          await uploadOne(cfg, rel, path.join(dir, rel));
          done += 1;
          if (done % 100 === 0 || done === todo.length) process.stdout.write(`\r  올림 ${done}/${todo.length}`);
        }
      })
    );
    if (todo.length) process.stdout.write('\n');

    await client.query('BEGIN');
    try {
      await client.query(insertSql('site_archive_sites', SITE_COLS), [JSON.stringify(pick(data.sites, SITE_COLS))]);
      await client.query(insertSql('site_archive_photos', PHOTO_COLS), [JSON.stringify(pick(data.photos, PHOTO_COLS))]);
      await client.query(insertSql('site_archive_measures', MEASURE_COLS), [JSON.stringify(pick(data.measures, MEASURE_COLS))]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
    const after = await countRows(client);
    console.log(
      `넣음: 현장 +${after.site_archive_sites - before.site_archive_sites} · 사진 +${after.site_archive_photos - before.site_archive_photos} · 치수 +${after.site_archive_measures - before.site_archive_measures}`
    );
    console.log(`지금 DB: 현장 ${after.site_archive_sites} · 사진 ${after.site_archive_photos} · 치수 ${after.site_archive_measures}`);
  } finally {
    await client.end();
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`멈춤: ${e.message}`);
    // process.exit 는 열린 요청이 남은 윈도에서 libuv 단언 실패를 낸다 — 코드만 적고 스스로 끝나게 둔다
    process.exitCode = 1;
  });
}

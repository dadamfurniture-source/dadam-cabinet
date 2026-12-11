#!/usr/bin/env node
// ============================================================
// 옛 학습 내보내기 파일 세기 · 지우기 (2026-12-11, 점검 결정 q8 ① 「옛 파일을 지우고, 정리한 표본으로 다시 만든다」).
//
//   내보내기(workers/dataset-api/src/export.js)는 밤마다 비공개 버킷 datasets 에
//     exports/{날짜}.jsonl   그날 dataset_exportable 전부 (날마다 하나씩 쌓인다)
//     exports/latest.jsonl   같은 내용 (늘 같은 이름)
//   을 쓴다. 날짜 파일에는 그 뒤에 지운 표본(동의를 내린 · 지운 연출컷 · 탈퇴 · 화면에서 지운 시공사례)이 그대로 남는다.
//   저장소 안에서 이 파일을 읽는 곳은 없다 (관리자 화면 admin/dataset.html 은 「지금 내보내기」 단추와 건수만).
//
// 쓰는 법:
//   node scripts/dataset-reexport.mjs          세기만 — 옛 파일 수 · 크기, 옛 파일에 든 표본 가운데 이제 빠지는 수,
//                                              지금 다시 만들면 몇 줄인지 (읽기 전용, 건수 · 날짜 · 크기만 찍는다)
//   node scripts/dataset-reexport.mjs --go     다시 센 뒤 exports/ 의 파일을 모두 지운다.
//                                              다시 만들기는 기존 내보내기 그대로 — 관리자 화면 「지금 내보내기」 단추
//                                              (안 누르면 오늘 밤 KST 03:30 cron 이 만든다)
//
// exports/ 밖의 파일은 세기만 하고 건드리지 않는다.
// 접속값: SUPABASE_URL · SUPABASE_DB_PASSWORD (DB, scripts/db-connect.mjs) ·
//         SUPABASE_SECRET_KEY (파일 읽기 · 지우기 — 없으면 SUPABASE_SERVICE_ROLE_KEY. site-archive-upload.mjs 와 같다).
//         환경 변수가 먼저, 없으면 mcp-server/.env. 비밀값 · 파일 내용 · 표본 id 는 어디에도 찍지 않는다.
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, connect } from './db-connect.mjs';

/** 내보내기 버킷 · 폴더 — workers/dataset-api/wrangler.toml EXPORT_BUCKET · export.js prefix 기본값 */
export const EXPORT_BUCKET = 'datasets';
export const EXPORT_PREFIX = 'exports/';
export const STORAGE_CHUNK = 100;
const DAY_RE = /^exports\/(\d{4}-\d{2}-\d{2})\.jsonl$/;

// ── 순수 부분 (시험한다) ─────────────────────────────

/** JSONL 본문 → sample_id 들 (읽지 못하는 줄은 센다) */
export function sampleIdsOf(text) {
  const ids = [];
  let bad = 0;
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && typeof r.sample_id === 'string') ids.push(r.sample_id);
      else bad += 1;
    } catch {
      bad += 1;
    }
  }
  return { ids, bad };
}

/**
 * 버킷 파일 목록 → 나눔.
 * @param {Array<{name: string, size: number}>} objects
 */
export function splitObjects(objects) {
  const exports = [];
  const other = [];
  for (const o of objects || []) (String(o.name).startsWith(EXPORT_PREFIX) ? exports : other).push(o);
  const days = exports.map((o) => DAY_RE.exec(o.name)).filter(Boolean).map((m) => m[1]).sort();
  const bytes = exports.reduce((s, o) => s + (Number(o.size) || 0), 0);
  return { exports, other, days, bytes };
}

/** 옛 파일에 든 표본(겹치지 않게)과 지금 내보낼 표본 → 견줌 */
export function compareSamples(oldIds, nowIds) {
  const now = new Set(nowIds);
  const old = new Set(oldIds);
  let kept = 0;
  for (const id of old) if (now.has(id)) kept += 1;
  let added = 0;
  for (const id of now) if (!old.has(id)) added += 1;
  return { old: old.size, kept, dropped: old.size - kept, added };
}

const mb = (n) => `${(n / 1024 / 1024).toFixed(2)}MB`;

/** 센 결과 → 찍을 줄들 (건수 · 날짜 · 크기만) */
export function reportLines(c) {
  const s = c.split;
  const lines = [];
  lines.push(
    `  옛 내보내기 파일 (버킷 ${EXPORT_BUCKET}/${EXPORT_PREFIX}): ${s.exports.length}개 · ${mb(s.bytes)}` +
      (s.days.length ? ` — 날짜 파일 ${s.days.length}개 (${s.days[0]} ~ ${s.days[s.days.length - 1]})` : '')
  );
  if (s.other.length) lines.push(`  ${EXPORT_PREFIX} 밖 파일: ${s.other.length}개 (건드리지 않는다)`);
  if (c.diff) {
    lines.push(
      `  옛 파일에 든 표본 (겹치지 않게): ${c.diff.old}개 — 지금도 내보내는 것 ${c.diff.kept}개 · 이제 빠지는 것 ${c.diff.dropped}개` +
        (c.badLines ? ` (읽지 못한 줄 ${c.badLines})` : '')
    );
  } else {
    lines.push('  옛 파일 안은 읽지 않았다 (SUPABASE_SECRET_KEY 없음) — 파일 수 · 크기만');
  }
  const by = Object.entries(c.now.bySource)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k} ${v}`)
    .join(' · ');
  lines.push(`  지금 다시 만들면: ${c.now.total}줄${by ? ` (${by})` : ''}${c.diff ? ` — 옛 파일에 없던 것 ${c.diff.added}개` : ''}`);
  return lines;
}

// ── DB · 버킷 ─────────────────────────────

/**
 * @param {object} client pg Client
 * @param {{download: (name: string) => Promise<string>}|null} storage 없으면 파일 안은 읽지 않는다
 */
export async function countAll(client, storage) {
  const objs = await client.query(
    `SELECT name, COALESCE((metadata->>'size')::bigint, 0) AS size FROM storage.objects WHERE bucket_id = $1 ORDER BY name`,
    [EXPORT_BUCKET]
  );
  const split = splitObjects(objs.rows.map((r) => ({ name: r.name, size: Number(r.size) })));
  const nowRows = await client.query('SELECT sample_id, source FROM public.dataset_exportable');
  const bySource = {};
  for (const r of nowRows.rows) bySource[r.source] = (bySource[r.source] || 0) + 1;
  const out = { split, now: { total: nowRows.rows.length, bySource }, diff: null, badLines: 0 };
  if (storage) {
    const oldIds = [];
    for (const o of split.exports) {
      const { ids, bad } = sampleIdsOf(await storage.download(o.name));
      oldIds.push(...ids);
      out.badLines += bad;
    }
    out.diff = compareSamples(
      oldIds,
      nowRows.rows.map((r) => r.sample_id)
    );
  }
  return out;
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

/** Storage API — 키가 없으면 null (세기는 파일 수 · 크기만 한다) */
export function makeStorage(fetchImpl = fetch) {
  const fileEnv = readEnvFile(path.join(ROOT, 'mcp-server', '.env'));
  const get = (k) => process.env[k] || fileEnv[k] || '';
  const url = get('SUPABASE_URL');
  // 2026-10-23 부터 예전 JWT 키(service_role)는 막혔다 — 새 비밀 키를 먼저 쓴다 (site-archive-upload.mjs 와 같다)
  const key = get('SUPABASE_SECRET_KEY') || get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return null;
  const auth = { apikey: key };
  if (!key.startsWith('sb_')) auth.Authorization = `Bearer ${key}`;
  const enc = (name) => name.split('/').map(encodeURIComponent).join('/');
  return {
    async download(name) {
      const res = await fetchImpl(`${url}/storage/v1/object/${EXPORT_BUCKET}/${enc(name)}`, { headers: auth });
      if (!res.ok) throw new Error(`버킷 ${EXPORT_BUCKET} 파일 읽기 ${res.status}`);
      return res.text();
    },
    async remove(names) {
      let n = 0;
      for (let i = 0; i < names.length; i += STORAGE_CHUNK) {
        const res = await fetchImpl(`${url}/storage/v1/object/${EXPORT_BUCKET}`, {
          method: 'DELETE',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefixes: names.slice(i, i + STORAGE_CHUNK) }),
        });
        if (!res.ok) throw new Error(`버킷 ${EXPORT_BUCKET} 지우기 ${res.status}`);
        const rows = await res.json();
        n += Array.isArray(rows) ? rows.length : 0;
      }
      return n;
    },
  };
}

/**
 * @param {string[]} argv
 * @param {{client: object, storage: object|null, log?: Function}} deps
 */
export async function run(argv, deps) {
  const log = deps.log || console.log;
  const go = argv.includes('--go');
  const { client, storage } = deps;
  if (go && !storage) throw new Error('SUPABASE_URL · SUPABASE_SECRET_KEY 가 없다 (환경 변수 또는 mcp-server/.env) — 파일을 지울 수 없다');
  log(go ? '옛 학습 내보내기 — 다시 센 뒤 지운다' : '옛 학습 내보내기 세기 (읽기만 — 아무것도 바꾸지 않는다)');
  const before = await countAll(client, storage);
  for (const l of reportLines(before)) log(l);
  if (!go) {
    log('바꾼 것 없음. 옛 파일을 지우려면 끝에 --go');
    return { before };
  }
  const removed = before.split.exports.length ? await storage.remove(before.split.exports.map((o) => o.name)) : 0;
  log(`지움: 옛 내보내기 파일 ${removed}개`);
  const after = await countAll(client, storage);
  log(`남은 ${EXPORT_PREFIX} 파일: ${after.split.exports.length}개`);
  log('다시 만들기: 관리자 화면 「학습 데이터셋」의 「지금 내보내기」를 누른다 (안 누르면 오늘 밤 KST 03:30 에 만든다)');
  return { before, removed, after };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  (async () => {
    const client = await connect();
    try {
      await run(process.argv.slice(2), { client, storage: makeStorage() });
    } finally {
      await client.end();
    }
  })().catch((e) => {
    console.error(`멈춤: ${e.message}`);
    // process.exit 는 열린 요청이 남은 윈도에서 libuv 단언 실패를 낸다 — 코드만 적고 스스로 끝나게 둔다
    process.exitCode = 1;
  });
}

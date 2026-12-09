#!/usr/bin/env node
// ============================================================
// 이미 남은 옛 자료 세기 · 지우기 (2026-12-10, 점검 결정 r7 「치웁니다 — 먼저 세고, 본 뒤 지운다」).
//
//   #2067 은 앞으로 생기는 것만 막았다. 그 앞에 이미 남았을 수 있는 것 넷:
//     1) 학습 표본 (dataset_samples) — 원본 연출컷 · 시공사례가 없다 (지운 연출컷 · 탈퇴한 회원 · 화면에서 지운 시공사례)
//     2) 학습 표본 — 원본은 있는데 「AI 학습」이 꺼졌다 (수집이 같은 시각 묶음을 건너뛰던 때)
//     3) 관문 사본 — 「AI 학습 허용」 연출컷의 방 사진을 관문이 복사해 둔 것 (버킷 generations 의 gate/…), 원본이 없거나 동의가 꺼졌다
//     4) 사업자등록증 사진 (버킷 business-certs) — 폴더의 회원이 이제 없다 (탈퇴)
//   1 ~ 3 을 가르는 기준은 수집 서버의 밤 정리(workers/dataset-api/src/cleanup.js)와 같은 함수다 — workers/dataset-api/src/orphans.mjs.
//
// 쓰는 법 (저장소 루트에서, 또는 경로째로):
//   node scripts/dataset-orphans.mjs          세기만 — 읽기 전용, 종류마다 건수만 찍는다
//   node scripts/dataset-orphans.mjs --go     다시 센 뒤 지운다 — DB 행 + 버킷 파일, 무엇을 몇 건 지웠는지 찍는다
//
// 지키는 것:
//   - 개인 정보 · id · 경로는 찍지 않는다. 건수만.
//   - 표본을 지우는 DELETE 는 문장 안에서 기준을 한 번 더 본다 — 센 뒤에 동의를 다시 켰거나 원본이 생겼으면 남는다.
//   - 관문 사본은 파일을 먼저 지우고 회차 기록(path 빼고 withdrawn)을 고친다. 사업자등록증 줄(business_certificates)은
//     회원을 지울 때 FK CASCADE 로 이미 지워졌다 — 남은 사진 파일만 지운다.
// 접속값: SUPABASE_URL · SUPABASE_DB_PASSWORD (DB, scripts/db-connect.mjs 와 같다) ·
//         SUPABASE_SECRET_KEY (버킷 파일 지우기, --go 때만 — 없으면 SUPABASE_SERVICE_ROLE_KEY. site-archive-upload.mjs 와 같다).
//         환경 변수가 먼저, 없으면 mcp-server/.env. 비밀값은 어디에도 찍지 않는다.
// 드라이버 pg 는 mcp-server/node_modules 에서 싣는다 (db-connect.mjs).
// ============================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, connect } from './db-connect.mjs';
import {
  GATE_BUCKET,
  SAMPLE_SRC_TABLES,
  gateConsentCopies,
  markWithdrawn,
  planGateCleanup,
  planSampleCleanup,
} from '../workers/dataset-api/src/orphans.mjs';

export const CERT_BUCKET = 'business-certs';
/** 버킷 파일을 한 번에 지우는 수 */
export const STORAGE_CHUNK = 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TABLE_LABEL = { generations: '연출컷', collection_posts: '시공사례' };

// ── 순수 부분 (시험한다) ─────────────────────────────

/**
 * 사업자등록증 사진 가운데 회원이 없는 것 — 경로가 '{user_id}/{연도}/{파일}' (account-api biz-cert.js).
 * 첫 마디가 회원 id 모양이 아니면 건드리지 않는다.
 * @param {string[]} names 버킷 안 경로
 * @param {Set<string>} userIds 지금 있는 회원 id (소문자)
 */
export function orphanCertPaths(names, userIds) {
  return (names || []).filter((n) => {
    const top = String(n || '').split('/')[0];
    return UUID_RE.test(top) && !userIds.has(top.toLowerCase());
  });
}

/** 센 결과 → 찍을 줄들 (건수만) */
export function reportLines(c) {
  const lines = [];
  for (const t of SAMPLE_SRC_TABLES) {
    const k = c.samples.counts[t];
    lines.push(
      `  학습 표본 — ${TABLE_LABEL[t]}: 원본 없음 ${k.missing}건(표본 ${k.samples_missing}줄) · 「AI 학습」 꺼짐 ${k.no_consent}건(표본 ${k.samples_no_consent}줄)`
    );
  }
  lines.push(
    c.gate.table
      ? `  관문 사본 (동의한 연출컷의 방 사진): 원본 없음 ${c.gate.counts.missing}장 · 「AI 학습」 꺼짐 ${c.gate.counts.no_consent}장`
      : '  관문 사본: 표가 없다 (DB 0085 앞) — 0장'
  );
  lines.push(`  사업자등록증 사진 — 회원이 없는 것(탈퇴): ${c.certs.length}장`);
  return lines;
}

// ── DB · 버킷 ─────────────────────────────

/** 지금 남은 것을 센다 — 읽기만 */
export async function countAll(client) {
  // 1 · 2) 표본 — 원본마다 표본 수 · 원본이 있나 · 동의
  const g = await client.query(
    `SELECT s.src_table, s.src_id::text AS src_id, count(*)::int AS n,
            (g.id IS NOT NULL OR p.id IS NOT NULL) AS present,
            COALESCE(g.consent_training, p.consent_training) AS consent
       FROM public.dataset_samples s
       LEFT JOIN public.generations g ON s.src_table = 'generations' AND g.id = s.src_id
       LEFT JOIN public.collection_posts p ON s.src_table = 'collection_posts' AND p.id = s.src_id
      WHERE s.src_table = ANY($1::text[]) AND s.src_id IS NOT NULL
      GROUP BY 1, 2, 4, 5`,
    [SAMPLE_SRC_TABLES]
  );
  const src = new Map(g.rows.map((r) => [`${r.src_table}:${r.src_id}`, r.present ? { consent_training: r.consent } : null]));
  const samples = planSampleCleanup(g.rows, (t, id) => src.get(`${t}:${id}`) || null);

  // 3) 관문 사본
  let gate = { table: false, drop: [], counts: { missing: 0, no_consent: 0 } };
  const runs = await client.query(`SELECT to_regclass('public.fusion_gate_runs') IS NOT NULL AS ok`);
  if (runs.rows[0] && runs.rows[0].ok) {
    const r = await client.query('SELECT id::text AS id, photos FROM public.fusion_gate_runs');
    const copies = r.rows.flatMap(gateConsentCopies);
    const ids = [...new Set(copies.map((c) => c.generation_id))];
    const gens = ids.length
      ? (await client.query('SELECT id::text AS id, consent_training FROM public.generations WHERE id = ANY($1::uuid[])', [ids])).rows
      : [];
    const byId = new Map(gens.map((x) => [x.id, x]));
    gate = { table: true, ...planGateCleanup(copies, (id) => byId.get(id) || null) };
  }

  // 4) 사업자등록증 사진 — 회원 폴더의 회원이 없다
  const objs = await client.query(`SELECT name FROM storage.objects WHERE bucket_id = $1`, [CERT_BUCKET]);
  const users = await client.query('SELECT id::text AS id FROM auth.users');
  const certs = orphanCertPaths(
    objs.rows.map((o) => o.name),
    new Set(users.rows.map((u) => String(u.id).toLowerCase()))
  );
  return { samples, gate, certs };
}

/** 표본 지우기 — 문장 안에서 기준을 한 번 더 본다 (원본이 있고 동의가 켜졌으면 남는다). 지운 줄 수 */
export async function deleteSamples(client, drop) {
  const out = {};
  await client.query('BEGIN');
  try {
    for (const t of SAMPLE_SRC_TABLES) {
      const ids = drop.filter((d) => d.src_table === t).map((d) => d.src_id);
      out[t] = 0;
      if (!ids.length) continue;
      const r = await client.query(
        `DELETE FROM public.dataset_samples s
          WHERE s.src_table = $1 AND s.src_id = ANY($2::uuid[])
            AND NOT EXISTS (SELECT 1 FROM public.${t} o WHERE o.id = s.src_id AND o.consent_training IS TRUE)`,
        [t, ids]
      );
      out[t] = r.rowCount;
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
  return out;
}

/** 관문 사본 — 파일을 지운 뒤 회차 기록을 고친다. 지운 장 수 */
export async function deleteGateCopies(client, storage, drop, at) {
  if (!drop.length) return 0;
  await storage.remove(GATE_BUCKET, drop.map((d) => d.path));
  const byRun = new Map();
  for (const d of drop) {
    if (!byRun.has(d.run_id)) byRun.set(d.run_id, new Map());
    byRun.get(d.run_id).set(d.key, d.reason);
  }
  let marked = 0;
  for (const [runId, removed] of byRun) {
    await client.query('BEGIN');
    try {
      const r = await client.query('SELECT photos FROM public.fusion_gate_runs WHERE id = $1 FOR UPDATE', [runId]);
      if (r.rows[0]) {
        await client.query('UPDATE public.fusion_gate_runs SET photos = $2::jsonb WHERE id = $1', [
          runId,
          JSON.stringify(markWithdrawn(r.rows[0].photos, removed, at)),
        ]);
        marked += removed.size;
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
  }
  return marked;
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

/** Storage API 로 지우는 것 (--go 때만 만든다) — remove(bucket, paths) → 지운 파일 수 */
export function makeStorage(fetchImpl = fetch) {
  const fileEnv = readEnvFile(path.join(ROOT, 'mcp-server', '.env'));
  const get = (k) => process.env[k] || fileEnv[k] || '';
  const url = get('SUPABASE_URL');
  // 2026-10-23 부터 예전 JWT 키(service_role)는 막혔다 — 새 비밀 키를 먼저 쓴다 (site-archive-upload.mjs 와 같다)
  const key = get('SUPABASE_SECRET_KEY') || get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL · SUPABASE_SECRET_KEY 가 없다 (환경 변수 또는 mcp-server/.env)');
  const auth = { apikey: key };
  if (!key.startsWith('sb_')) auth.Authorization = `Bearer ${key}`;
  return {
    async remove(bucket, paths) {
      let n = 0;
      for (let i = 0; i < paths.length; i += STORAGE_CHUNK) {
        const res = await fetchImpl(`${url}/storage/v1/object/${bucket}`, {
          method: 'DELETE',
          headers: { ...auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefixes: paths.slice(i, i + STORAGE_CHUNK) }),
        });
        if (!res.ok) throw new Error(`버킷 ${bucket} 지우기 ${res.status}`);
        const rows = await res.json();
        n += Array.isArray(rows) ? rows.length : 0;
      }
      return n;
    },
  };
}

/**
 * @param {string[]} argv
 * @param {{client: object, storage?: () => object, log?: Function, now?: () => string}} deps
 */
export async function run(argv, deps) {
  const log = deps.log || console.log;
  const go = argv.includes('--go');
  const { client } = deps;
  log(go ? '옛 자료 — 다시 센 뒤 지운다' : '옛 자료 세기 (읽기만 — 아무것도 바꾸지 않는다)');
  const before = await countAll(client);
  for (const l of reportLines(before)) log(l);
  if (!go) {
    log('바꾼 것 없음. 지우려면 끝에 --go');
    return { before };
  }

  const storage = deps.storage();
  const at = (deps.now || (() => new Date().toISOString()))();
  const samples = await deleteSamples(client, before.samples.drop);
  log(`지움: 학습 표본 — 연출컷 ${samples.generations}줄 · 시공사례 ${samples.collection_posts}줄`);
  const gate = await deleteGateCopies(client, storage, before.gate.drop, at);
  log(`지움: 관문 사본 ${gate}장`);
  const certs = before.certs.length ? await storage.remove(CERT_BUCKET, before.certs) : 0;
  log(`지움: 사업자등록증 사진 ${certs}장`);

  const after = await countAll(client);
  log('지운 뒤 다시 셈:');
  for (const l of reportLines(after)) log(l);
  return { before, deleted: { samples, gate, certs }, after };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  (async () => {
    const client = await connect();
    try {
      await run(process.argv.slice(2), { client, storage: () => makeStorage() });
    } finally {
      await client.end();
    }
  })().catch((e) => {
    console.error(`멈춤: ${e.message}`);
    // process.exit 는 열린 요청이 남은 윈도에서 libuv 단언 실패를 낸다 — 코드만 적고 스스로 끝나게 둔다
    process.exitCode = 1;
  });
}

/**
 * 정리 단계 — 원본 없는 학습 표본 · 관문 사본을 하루 한 번 지운다 (2026-12-10, 점검 결정 r8 「정리 작업을 만듭니다」).
 *
 * 왜: #2067 이 연출컷 지우기 · 탈퇴 · 「AI 학습」 끄기의 길을 막았지만, 서버를 거치지 않는 길이 둘 남았다.
 *   ① 고객이 자기 시공사례를 화면에서 바로 지운다 (Supabase 클라이언트 → collection_posts DELETE) — 표본이 남는다
 *   ② 관문 화면이 「AI 학습 허용」 연출컷의 방 사진을 gate/<회차>/ 로 복사해 둔다 (generate-api fusion-gate.js) —
 *      동의를 내리거나 연출컷을 지우거나 탈퇴해도 사본이 남는다
 *   어느 길로 지워도 여기서 한 번에 덮는다. 무엇을 지우나는 orphans.mjs 한 곳 — 옛 자료 명령(scripts/dataset-orphans.mjs)과 같다.
 *
 * 언제: 밤 cron (KST 03:30, worker.js) — 수집 뒤 · 내보내기 앞 (지운 표본이 그날 내보내기에 들어가지 않게).
 *
 * 상한 (워커 한 실행의 하위 요청 한도 안에서 수집 · 내보내기 몫을 남긴다):
 *   요청 CLEANUP.MAX_REQUESTS 번까지 — 표본 목록 읽기 · 원본 찾기 · 지우기 · 관문 모두 합쳐서
 *   한 번에 지우는 원본 CLEANUP.MAX_SOURCES 개 · 관문 사본 CLEANUP.MAX_GATE_COPIES 장. 넘치면 capped 를 적고 다음 날 이어 한다.
 *   원본을 끝내 찾아보지 못한 표본은 지우지 않는다 (못 찾은 것을 「없음」으로 치지 않는다).
 * 기록: 건수만 (id · 경로 · 회원은 남기지 않는다).
 */
import { GATE_BUCKET, SAMPLE_SRC_TABLES, gateConsentCopies, markWithdrawn, planGateCleanup, planSampleCleanup } from './orphans.mjs';

export const CLEANUP = Object.freeze({
  SCAN_PAGE: 1000, // 표본 목록 한 번에 읽는 줄 수
  ID_CHUNK: 100, // id 를 in.(…) 으로 묶는 수 (URL 길이)
  MAX_REQUESTS: 400,
  MAX_SOURCES: 500,
  MAX_GATE_COPIES: 50,
  MAX_RUNS: 200, // 관문 회차 읽는 수
});

const esc = (s) => encodeURIComponent(s);
const msg = (e) => String((e && e.message) || e).slice(0, 200);
const chunks = (list, n) => {
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};

class Budget extends Error {}

/**
 * @param {object} env
 * @param {{select: Function, removeReturning: Function, patch: Function, removeObjects: Function}} h supabase.js
 * @param {{now?: () => string}} [opts] 시험이 시계를 세운다
 */
export async function cleanupOrphans(env, h, opts = {}) {
  const now = opts.now || (() => new Date().toISOString());
  let requests = 0;
  const spend = () => {
    if (requests >= CLEANUP.MAX_REQUESTS) throw new Budget();
    requests += 1;
  };
  const call =
    (fn) =>
    async (...a) => {
      spend();
      return fn(...a);
    };
  const io = { select: call(h.select), removeReturning: call(h.removeReturning), patch: call(h.patch), removeObjects: call(h.removeObjects) };

  const out = {
    samples: { scanned: 0, sources: 0, checked: 0, missing: 0, no_consent: 0, deleted_sources: 0, deleted: 0, capped: false },
    gate: { copies: 0, missing: 0, no_consent: 0, removed: 0, capped: false },
    requests: 0,
  };
  // 관문 사본 먼저 — 요청이 몇 번 들지 않고(회차 목록 · 원본 찾기 · 지우기 · 회차마다 둘), 사진 파일이라 더 급하다
  try {
    await cleanGate(env, io, out.gate, now);
  } catch (e) {
    if (e instanceof Budget) out.gate.capped = true;
    else out.gate.error = msg(e);
  }
  try {
    await cleanSamples(env, io, out.samples);
  } catch (e) {
    if (e instanceof Budget) out.samples.capped = true;
    else out.samples.error = msg(e);
  }
  out.requests = requests;
  return out;
}

async function cleanSamples(env, io, o) {
  // 1) 표본 목록 — 원본(src_table · src_id)마다 표본 수. sample_id 차례로 이어 읽는다
  const groups = new Map();
  let scanDone = false;
  try {
    for (let after = ''; ; ) {
      const rows = await io.select(
        env,
        `dataset_samples?select=sample_id,src_table,src_id&src_table=in.(${SAMPLE_SRC_TABLES.join(',')})` +
          `${after ? `&sample_id=gt.${esc(after)}` : ''}&order=sample_id.asc&limit=${CLEANUP.SCAN_PAGE}`
      );
      o.scanned += rows.length;
      for (const r of rows) {
        if (!r || !r.src_id) continue;
        const k = `${r.src_table}:${r.src_id}`;
        const g = groups.get(k);
        if (g) g.n += 1;
        else groups.set(k, { src_table: r.src_table, src_id: r.src_id, n: 1 });
      }
      if (rows.length < CLEANUP.SCAN_PAGE) break;
      after = rows[rows.length - 1].sample_id;
    }
    scanDone = true;
  } catch (e) {
    if (!(e instanceof Budget)) throw e;
    o.capped = true; // 읽은 데까지만 본다
  }
  o.sources = groups.size;

  // 2) 원본 찾기 — 찾아본 원본만 가른다
  const found = new Map(); // key → 원본 행
  const checked = new Set();
  try {
    for (const table of SAMPLE_SRC_TABLES) {
      const ids = [...groups.values()].filter((g) => g.src_table === table).map((g) => g.src_id);
      for (const part of chunks(ids, CLEANUP.ID_CHUNK)) {
        const rows = await io.select(env, `${table}?id=in.(${part.join(',')})&select=id,consent_training`);
        for (const r of rows) found.set(`${table}:${r.id}`, r);
        for (const id of part) checked.add(`${table}:${id}`);
      }
    }
  } catch (e) {
    if (!(e instanceof Budget)) throw e;
    o.capped = true;
  }
  o.checked = checked.size;
  const plan = planSampleCleanup(
    [...groups.values()].filter((g) => checked.has(`${g.src_table}:${g.src_id}`)),
    (t, id) => found.get(`${t}:${id}`) || null
  );
  for (const t of SAMPLE_SRC_TABLES) {
    o.missing += plan.counts[t].missing;
    o.no_consent += plan.counts[t].no_consent;
  }

  // 3) 지우기 — 원본 하나의 표본을 모두 (스캔에서 못 본 같은 원본의 표본도 같이 간다)
  let drop = plan.drop;
  if (drop.length > CLEANUP.MAX_SOURCES) {
    drop = drop.slice(0, CLEANUP.MAX_SOURCES);
    o.capped = true;
  }
  for (const table of SAMPLE_SRC_TABLES) {
    const ids = drop.filter((d) => d.src_table === table).map((d) => d.src_id);
    for (const part of chunks(ids, CLEANUP.ID_CHUNK)) {
      const rows = await io.removeReturning(env, `dataset_samples?src_table=eq.${table}&src_id=in.(${part.join(',')})&select=sample_id`);
      o.deleted += rows.length;
      o.deleted_sources += part.length;
    }
  }
  if (!scanDone) o.capped = true;
}

async function cleanGate(env, io, o, now) {
  let runs;
  try {
    runs = await io.select(env, `fusion_gate_runs?select=id,photos&order=created_at.asc&limit=${CLEANUP.MAX_RUNS}`);
  } catch (e) {
    // DB 0085 앞이면 표가 없다 — 할 일 없음
    if (/ 404|PGRST205|42P01/.test(String((e && e.message) || ''))) return;
    throw e;
  }
  const copies = runs.flatMap(gateConsentCopies);
  o.copies = copies.length;
  if (!copies.length) return;

  const gens = new Map();
  const ids = [...new Set(copies.map((c) => c.generation_id))];
  for (const part of chunks(ids, CLEANUP.ID_CHUNK)) {
    const rows = await io.select(env, `generations?id=in.(${part.join(',')})&select=id,consent_training`);
    for (const r of rows) gens.set(r.id, r);
  }
  const plan = planGateCleanup(copies, (id) => gens.get(id) || null);
  o.missing = plan.counts.missing;
  o.no_consent = plan.counts.no_consent;
  let drop = plan.drop;
  if (drop.length > CLEANUP.MAX_GATE_COPIES) {
    drop = drop.slice(0, CLEANUP.MAX_GATE_COPIES);
    o.capped = true;
  }
  if (!drop.length) return;

  // 파일을 먼저 지우고 기록을 고친다 — 기록을 먼저 고치면 파일을 못 지웠을 때 경로를 잃어 다시 찾을 수 없다
  await io.removeObjects(env, GATE_BUCKET, drop.map((d) => d.path));
  const byRun = new Map();
  for (const d of drop) {
    if (!byRun.has(d.run_id)) byRun.set(d.run_id, new Map());
    byRun.get(d.run_id).set(d.key, d.reason);
  }
  const at = now();
  for (const [runId, removed] of byRun) {
    // 회차 기록은 지우기 바로 앞에 다시 읽는다 — 그 사이 관문 화면이 사진을 더했을 수 있다
    const [fresh] = await io.select(env, `fusion_gate_runs?id=eq.${runId}&select=id,photos`);
    if (!fresh) continue;
    await io.patch(env, `fusion_gate_runs?id=eq.${runId}`, { photos: markWithdrawn(fresh.photos, removed, at) });
    o.removed += removed.size;
  }
}

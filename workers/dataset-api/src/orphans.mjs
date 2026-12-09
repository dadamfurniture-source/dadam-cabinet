/**
 * 원본 없는 표본 · 사본 — 무엇을 지우나 (2026-12-10, 점검 결정 r7 · r8).
 *
 * 같은 기준을 두 곳이 나눠 쓴다:
 *   - 하루 한 번 도는 정리 단계 — workers/dataset-api/src/cleanup.js (수집 서버의 밤 cron)
 *   - 이미 남은 옛 자료를 세고 지우는 명령 — scripts/dataset-orphans.mjs (대표님이 원본 폴더에서 돌린다)
 *
 * 무엇이 남나 (#2067 이 앞으로 생기는 것만 막았다):
 *   1) 학습 표본 (dataset_samples) — 원본 행과 FK 가 없다 (src_table · src_id 만).
 *        원본이 없다(missing)    연출컷을 지웠거나, 탈퇴로 연출컷이 CASCADE 로 사라졌거나,
 *                                고객이 시공사례를 화면에서 바로 지웠다(서버를 거치지 않는 길)
 *        동의가 없다(no_consent) 「AI 학습」을 껐는데 수집이 놓쳤다 (같은 시각 묶음 — #2067 앞)
 *      수집(ingest.js)이 표본을 넣는 조건과 같다 — consent_training === true 인 원본 행만 남긴다.
 *      사람이 검수한 표본도 지운다 (수집이 동의 내린 행을 지울 때 · 탈퇴 때와 같다).
 *   2) 관문 사본 (fusion_gate_runs.photos.sites[] 의 source 'consent:<연출컷 id>') — 관문 화면이 「AI 학습 허용」
 *      연출컷의 방 사진을 버킷 generations 의 gate/<회차>/<key>.jpg 로 복사해 둔다
 *      (workers/generate-api/src/fusion-gate.js addPhoto). 원본 연출컷이 없거나 동의가 내려가면 지운다.
 *      지운 사진은 회차 기록에서 path 를 빼고 withdrawn · withdrawn_at 을 적는다 (관문이 그 사진을 다시 쓰지 않는다).
 *
 * import 가 없다 — 시험(__tests__/dataset-orphans.test.js)이 export 를 떼고 평가하고, 명령은 그대로 import 한다.
 */

/** 표본을 살피는 원본 표 — 수집(ingest.js ingestAll)이 동의를 보는 둘. 웹판 플래너 묶음(planner_drafts)은 따로 지운다 */
export const SAMPLE_SRC_TABLES = ['generations', 'collection_posts'];
/** 관문 사본이 들어 있는 버킷 (generate-api bucketName 의 기본값) */
export const GATE_BUCKET = 'generations';
const CONSENT_PREFIX = 'consent:';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 원본 행 하나 → 지울 까닭. 표본과 관문 사본이 같은 기준이다.
 * @param {{consent_training?: boolean|null}|null|undefined} src 원본 행 (없으면 null)
 * @returns {'missing'|'no_consent'|null} null 이면 둔다
 */
export function orphanReason(src) {
  if (!src) return 'missing';
  return src.consent_training === true ? null : 'no_consent';
}

/**
 * 원본별 묶음 → 지울 원본 목록.
 * @param {Array<{src_table: string, src_id: string, n?: number}>} groups 표본 묶음 (원본 하나 = 한 줄, n = 표본 수)
 * @param {(table: string, id: string) => object|null} lookup 원본 행 찾기 (없으면 null)
 * @returns {{drop: Array<{src_table, src_id, n, reason}>, counts: Object<string, {missing, no_consent, samples_missing, samples_no_consent}>}}
 */
export function planSampleCleanup(groups, lookup) {
  const drop = [];
  const counts = {};
  for (const t of SAMPLE_SRC_TABLES) counts[t] = { missing: 0, no_consent: 0, samples_missing: 0, samples_no_consent: 0 };
  for (const g of groups || []) {
    if (!g || !counts[g.src_table] || typeof g.src_id !== 'string' || !UUID_RE.test(g.src_id)) continue;
    const reason = orphanReason(lookup(g.src_table, g.src_id));
    if (!reason) continue;
    const n = Number.isInteger(g.n) && g.n > 0 ? g.n : 1;
    counts[g.src_table][reason] += 1;
    counts[g.src_table][`samples_${reason}`] += n;
    drop.push({ src_table: g.src_table, src_id: g.src_id, n, reason });
  }
  return { drop, counts };
}

/**
 * 회차 하나의 관문 사본 — 동의한 연출컷에서 복사한 현장 사진 가운데 아직 지우지 않은 것.
 * @param {{id: string, photos?: object}} run fusion_gate_runs 한 줄
 * @returns {Array<{run_id: string, key: string, generation_id: string, path: string}>}
 */
export function gateConsentCopies(run) {
  const sites = run && run.photos && Array.isArray(run.photos.sites) ? run.photos.sites : [];
  const out = [];
  for (const s of sites) {
    if (!s || s.withdrawn || typeof s.path !== 'string' || !s.path.startsWith('gate/')) continue;
    const src = String(s.source || '');
    if (!src.startsWith(CONSENT_PREFIX)) continue;
    const gid = src.slice(CONSENT_PREFIX.length);
    if (!UUID_RE.test(gid)) continue;
    out.push({ run_id: run.id, key: String(s.key), generation_id: gid, path: s.path });
  }
  return out;
}

/**
 * 관문 사본 → 지울 것 목록.
 * @param {Array<{run_id, key, generation_id, path}>} copies gateConsentCopies 를 모은 것
 * @param {(id: string) => object|null} lookupGeneration 원본 연출컷 행 (없으면 null)
 */
export function planGateCleanup(copies, lookupGeneration) {
  const drop = [];
  const counts = { missing: 0, no_consent: 0 };
  for (const c of copies || []) {
    const reason = orphanReason(lookupGeneration(c.generation_id));
    if (!reason) continue;
    counts[reason] += 1;
    drop.push({ ...c, reason });
  }
  return { drop, counts };
}

/**
 * 지운 사본을 회차 기록에 적는다 — photos 를 새로 만들어 돌려준다 (받은 것은 바꾸지 않는다).
 * path 를 빼고 withdrawn(까닭) · withdrawn_at 을 적는다. 다른 사진 · 칸은 그대로다.
 * @param {object} photos fusion_gate_runs.photos
 * @param {Map<string, string>} removed key → 까닭
 * @param {string} at ISO 시각
 */
export function markWithdrawn(photos, removed, at) {
  const p = photos && typeof photos === 'object' ? photos : {};
  const sites = Array.isArray(p.sites) ? p.sites : [];
  return {
    ...p,
    sites: sites.map((s) => {
      if (!s || !removed.has(String(s.key))) return s;
      const rest = { ...s };
      delete rest.path;
      return { ...rest, withdrawn: removed.get(String(s.key)), withdrawn_at: at };
    }),
  };
}

/**
 * @jest-environment node
 *
 * 원본 없는 학습 표본 · 관문 사본 · 탈퇴 회원의 사업자등록증 사진 (2026-12-10, 점검 결정 r7 · r8).
 *
 *   workers/dataset-api/src/orphans.mjs   무엇을 지우나 — 정리 단계와 옛 자료 명령이 같이 쓴다
 *   workers/dataset-api/src/cleanup.js    하루 한 번 도는 정리 단계 (수집 서버 밤 cron)
 *   scripts/dataset-orphans.mjs           옛 자료 세기(기본) · 지우기(--go) — 대표님이 원본 폴더에서 돌린다
 *
 * 고정하는 것:
 *   1) 기준 하나 — 원본 행이 없거나(missing) 「AI 학습」이 켜져 있지 않으면(no_consent) 지운다. 켜져 있으면 둔다.
 *      표본은 연출컷 · 시공사례 것만 본다 (웹판 플래너 표본은 따로 지운다)
 *   2) 관문 사본 — 동의한 연출컷에서 복사한 현장 사진만 (올린 사진 · 참고 사진 · 이미 지운 것은 빼고),
 *      지우면 회차 기록에서 path 를 빼고 withdrawn · withdrawn_at 을 적는다 (다른 사진 · 칸은 그대로)
 *   3) 정리 단계 — 원본을 찾아보지 못한 표본은 지우지 않는다 · 상한(요청 수 · 원본 수 · 사본 수) · 기록은 건수만 ·
 *      파일을 먼저 지우고 기록을 고친다 · 회차 기록은 고치기 바로 앞에 다시 읽는다
 *   4) 명령 — 기본은 읽기만(쓰기 문장 · 버킷 호출 없음) · 건수만 찍는다(id · 경로 없음) · --go 는 다시 센 뒤 지우고
 *      지운 건수 · 지운 뒤 다시 센 것을 찍는다 · 표본 DELETE 는 문장 안에서 기준을 한 번 더 본다 ·
 *      사업자등록증 사진은 폴더의 회원이 없는 것만 (회원 id 모양이 아닌 폴더는 건드리지 않는다)
 *
 * 시계는 세워 둔다 (now 를 넣는다). 행 · id 는 모두 지어낸 시험 값이다. 실DB · 실제 버킷에 닿지 않는다.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
function loadEsm(rel, names, deps = {}) {
  const src = read(rel)
    .replace(/^import [\s\S]*?;\n/gm, '')
    .replace(/^export /gm, '');
  const keys = Object.keys(deps);
  return new Function(...keys, src + `\nreturn { ${names.join(', ')} };`)(...keys.map((k) => deps[k]));
}

const O = loadEsm('workers/dataset-api/src/orphans.mjs', [
  'SAMPLE_SRC_TABLES',
  'GATE_BUCKET',
  'orphanReason',
  'planSampleCleanup',
  'gateConsentCopies',
  'planGateCleanup',
  'markWithdrawn',
]);
const C = loadEsm('workers/dataset-api/src/cleanup.js', ['CLEANUP', 'cleanupOrphans'], O);

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const G = { keep: id(1), off: id(2), nul: id(3), gone: id(4) };
const P = { keep: id(11), gone: id(12) };
const RUN = id(21);
const RUN2 = id(22);
const U = { here: id(31), gone: id(32) };
const AT = '2026-12-10T18:30:00.000Z';

describe('orphans.mjs — 기준 하나', () => {
  test('원본이 없으면 missing, 「AI 학습」이 true 가 아니면 no_consent, true 면 둔다', () => {
    expect([null, undefined, { consent_training: false }, { consent_training: null }, {}, { consent_training: true }].map(O.orphanReason)).toEqual([
      'missing',
      'missing',
      'no_consent',
      'no_consent',
      'no_consent',
      null,
    ]);
    expect(O.SAMPLE_SRC_TABLES).toEqual(['generations', 'collection_posts']);
    expect(O.GATE_BUCKET).toBe('generations');
  });

  test('planSampleCleanup — 원본마다 까닭 · 표본 수를 세고, 모르는 표 · id 모양이 아닌 것은 건너뛴다', () => {
    const rows = { [G.keep]: { consent_training: true }, [G.off]: { consent_training: false }, [P.keep]: { consent_training: true } };
    const plan = O.planSampleCleanup(
      [
        { src_table: 'generations', src_id: G.keep, n: 2 },
        { src_table: 'generations', src_id: G.off, n: 2 },
        { src_table: 'generations', src_id: G.gone, n: 3 },
        { src_table: 'collection_posts', src_id: P.keep, n: 1 },
        { src_table: 'collection_posts', src_id: P.gone },
        { src_table: 'planner_drafts', src_id: id(99), n: 5 },
        { src_table: 'generations', src_id: 'not-a-uuid', n: 1 },
      ],
      (t, i) => rows[i] || null
    );
    expect(plan.drop).toEqual([
      { src_table: 'generations', src_id: G.off, n: 2, reason: 'no_consent' },
      { src_table: 'generations', src_id: G.gone, n: 3, reason: 'missing' },
      { src_table: 'collection_posts', src_id: P.gone, n: 1, reason: 'missing' },
    ]);
    expect(plan.counts).toEqual({
      generations: { missing: 1, no_consent: 1, samples_missing: 3, samples_no_consent: 2 },
      collection_posts: { missing: 1, no_consent: 0, samples_missing: 1, samples_no_consent: 0 },
    });
  });

  test('gateConsentCopies — 동의한 연출컷에서 복사한 현장 사진만 (올린 것 · 참고 사진 · 이미 지운 것 · gate/ 밖 경로는 빼고)', () => {
    const run = {
      id: RUN,
      photos: {
        sites: [
          { key: 's01', source: `consent:${G.keep}`, path: `gate/${RUN}/s01.jpg` },
          { key: 's02', source: 'upload', path: `gate/${RUN}/s02.jpg` },
          { key: 's03', source: `consent:${G.off}`, withdrawn: 'no_consent' },
          { key: 's04', source: 'consent:bad', path: `gate/${RUN}/s04.jpg` },
          { key: 's05', source: `consent:${G.gone}`, path: `${U.here}/${G.gone}/room.jpg` },
          { key: 's06', source: `archive:${id(40)}`, path: `gate/${RUN}/s06.jpg` },
        ],
        refs: [{ key: 'r01', source: `consent:${G.keep}`, path: `gate/${RUN}/r01.jpg` }],
      },
    };
    expect(O.gateConsentCopies(run)).toEqual([{ run_id: RUN, key: 's01', generation_id: G.keep, path: `gate/${RUN}/s01.jpg` }]);
    expect(O.gateConsentCopies({ id: RUN })).toEqual([]);
    expect(O.gateConsentCopies(null)).toEqual([]);
  });

  test('markWithdrawn — 지운 사진만 path 를 빼고 까닭 · 시각을 적는다, 받은 것은 바꾸지 않는다', () => {
    const photos = { sites: [{ key: 's01', label: '주방', source: `consent:${G.off}`, path: `gate/${RUN}/s01.jpg`, categories: ['sink'] }, { key: 's02', path: `gate/${RUN}/s02.jpg` }], refs: [{ key: 'r01', path: 'x' }] };
    const copy = JSON.parse(JSON.stringify(photos));
    const out = O.markWithdrawn(photos, new Map([['s01', 'no_consent']]), AT);
    expect(out).toEqual({
      sites: [{ key: 's01', label: '주방', source: `consent:${G.off}`, categories: ['sink'], withdrawn: 'no_consent', withdrawn_at: AT }, { key: 's02', path: `gate/${RUN}/s02.jpg` }],
      refs: [{ key: 'r01', path: 'x' }],
    });
    expect(photos).toEqual(copy);
  });
});

// ─── 정리 단계 (cleanup.js) ───

/** 수집 서버 supabase.js 흉내 — cleanup.js 가 보내는 질의만 안다 */
function fakeSupabase(state) {
  const seen = { selects: [], deletes: [], patches: [], removed: [] };
  const inIds = (q, col) => {
    const m = new RegExp(`${col}=in\\.\\(([^)]*)\\)`).exec(q);
    return m ? m[1].split(',') : [];
  };
  const h = {
    async select(env, q) {
      seen.selects.push(q);
      if (q.startsWith('dataset_samples?')) {
        const after = /sample_id=gt\.([^&]+)/.exec(q);
        const from = after ? decodeURIComponent(after[1]) : '';
        const limit = Number(/limit=(\d+)/.exec(q)[1]);
        return state.samples
          .filter((s) => ['generations', 'collection_posts'].includes(s.src_table) && s.sample_id > from)
          .sort((a, b) => (a.sample_id < b.sample_id ? -1 : 1))
          .slice(0, limit)
          .map(({ sample_id, src_table, src_id }) => ({ sample_id, src_table, src_id }));
      }
      for (const t of ['generations', 'collection_posts']) {
        if (q.startsWith(`${t}?id=in.`)) {
          const ids = inIds(q, 'id');
          return state[t].filter((r) => ids.includes(r.id)).map((r) => ({ id: r.id, consent_training: r.consent_training }));
        }
      }
      if (q.startsWith('fusion_gate_runs?')) {
        if (state.noGateTable) throw new Error('select fusion_gate_runs 404: {"code":"PGRST205"}');
        const one = /id=eq\.([0-9a-f-]+)/.exec(q);
        const runs = one ? state.runs.filter((r) => r.id === one[1]) : state.runs;
        return JSON.parse(JSON.stringify(runs));
      }
      throw new Error(`unexpected select ${q}`);
    },
    async removeReturning(env, q) {
      seen.deletes.push(q);
      const t = /src_table=eq\.(\w+)/.exec(q)[1];
      const ids = inIds(q, 'src_id');
      const gone = state.samples.filter((s) => s.src_table === t && ids.includes(s.src_id));
      state.samples = state.samples.filter((s) => !gone.includes(s));
      return gone.map((s) => ({ sample_id: s.sample_id }));
    },
    async patch(env, q, values) {
      seen.patches.push({ q, values });
      const rid = /id=eq\.([0-9a-f-]+)/.exec(q)[1];
      const run = state.runs.find((r) => r.id === rid);
      Object.assign(run, values);
    },
    async removeObjects(env, bucket, paths) {
      seen.removed.push({ bucket, paths });
      return paths.length;
    },
  };
  return { h, seen };
}

function world() {
  const gen = (gid, consent) => ({ id: gid, consent_training: consent });
  const sampleOf = (t, sid, slot) => ({ sample_id: `dadam:${t === 'generations' ? 'gen' : 'post'}:${sid}${slot ? `:${slot}` : ''}`, src_table: t, src_id: sid });
  return {
    generations: [gen(G.keep, true), gen(G.off, false), gen(G.nul, null)],
    collection_posts: [{ id: P.keep, consent_training: true }],
    samples: [
      sampleOf('generations', G.keep, 'base'),
      sampleOf('generations', G.keep, 'room'),
      sampleOf('generations', G.off, 'base'),
      sampleOf('generations', G.off, 'room'),
      sampleOf('generations', G.nul, 'room'),
      sampleOf('generations', G.gone, 'base'),
      sampleOf('generations', G.gone, 'room'),
      sampleOf('collection_posts', P.keep),
      sampleOf('collection_posts', P.gone),
      { sample_id: `planner-web:x:${id(50)}`, src_table: 'planner_drafts', src_id: id(50) },
    ],
    runs: [
      {
        id: RUN,
        photos: {
          sites: [
            { key: 's01', source: `consent:${G.keep}`, path: `gate/${RUN}/s01.jpg` },
            { key: 's02', source: `consent:${G.gone}`, path: `gate/${RUN}/s02.jpg` },
            { key: 's03', source: `consent:${G.off}`, path: `gate/${RUN}/s03.jpg` },
            { key: 's04', source: 'upload', path: `gate/${RUN}/s04.jpg` },
          ],
          refs: [{ key: 'r01', source: 'portfolio:luxe-01', path: `gate/${RUN}/r01.jpg` }],
        },
      },
      { id: RUN2, photos: { sites: [{ key: 's01', source: `consent:${G.keep}`, path: `gate/${RUN2}/s01.jpg` }], refs: [] } },
    ],
  };
}

describe('cleanup.js — 하루 한 번 정리', () => {
  test('원본 없는 표본 · 동의 꺼진 표본을 원본째 지우고, 관문 사본은 파일 → 기록 차례로 지운다 (기록은 건수만)', async () => {
    const state = world();
    const { h, seen } = fakeSupabase(state);
    const out = await C.cleanupOrphans({}, h, { now: () => AT });
    expect(out.gate).toEqual({ copies: 4, missing: 1, no_consent: 1, removed: 2, capped: false });
    expect(out.samples).toEqual({ scanned: 9, sources: 6, checked: 6, missing: 2, no_consent: 2, deleted_sources: 4, deleted: 6, capped: false });
    expect(state.samples.map((s) => s.src_id).sort()).toEqual([G.keep, G.keep, P.keep, id(50)].sort());
    // 사본 파일: 버킷 generations, 원본 없는 것 · 동의 꺼진 것만
    expect(seen.removed).toEqual([{ bucket: 'generations', paths: [`gate/${RUN}/s02.jpg`, `gate/${RUN}/s03.jpg`] }]);
    const sites = state.runs[0].photos.sites;
    expect(sites.map((s) => [s.key, s.path || null, s.withdrawn || null, s.withdrawn_at || null])).toEqual([
      ['s01', `gate/${RUN}/s01.jpg`, null, null],
      ['s02', null, 'missing', AT],
      ['s03', null, 'no_consent', AT],
      ['s04', `gate/${RUN}/s04.jpg`, null, null],
    ]);
    expect(state.runs[1].photos.sites[0].path).toBe(`gate/${RUN2}/s01.jpg`);
    // 회차 기록은 고치기 바로 앞에 다시 읽는다 · 파일을 먼저 지운다
    expect(seen.selects.filter((q) => q.startsWith(`fusion_gate_runs?id=eq.${RUN}`))).toHaveLength(1);
    // 기록에는 id · 경로가 없다
    expect(JSON.stringify(out)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}|gate\//);
    // 한 번 더 돌면 할 일이 없다
    const again = await C.cleanupOrphans({}, h, { now: () => AT });
    expect([again.gate.copies, again.gate.removed, again.samples.missing, again.samples.no_consent, again.samples.deleted]).toEqual([2, 0, 0, 0, 0]);
  });

  test('요청 상한에 닿으면 찾아본 원본까지만 가르고, 찾아보지 못한 원본의 표본은 지우지 않는다', async () => {
    const state = world();
    // 연출컷 원본을 100개씩 찾는다 — 원본 150개(없는 것), 시공사례는 찾아보지 못하게 상한을 맞춘다
    for (let i = 0; i < 150; i++) state.samples.push({ sample_id: `dadam:gen:${id(1000 + i)}:base`, src_table: 'generations', src_id: id(1000 + i) });
    const { h, seen } = fakeSupabase(state);
    // 상한만 바꿔 평가한다 — 관문 5번(회차 목록 · 연출컷 찾기 · 파일 · 회차 다시 읽기 · 고치기) + 표본 목록 1번 + 연출컷 찾기 1번 = 7
    const src = read('workers/dataset-api/src/cleanup.js').replace(/MAX_REQUESTS: \d+/, 'MAX_REQUESTS: 7');
    expect(src).toContain('MAX_REQUESTS: 7');
    const small = new Function(...Object.keys(O), src.replace(/^import [\s\S]*?;\n/gm, '').replace(/^export /gm, '') + '\nreturn { cleanupOrphans };')(...Object.values(O));
    const out = await small.cleanupOrphans({}, h, { now: () => AT });
    expect(out.requests).toBe(7);
    expect(out.samples.capped).toBe(true);
    // 연출컷 원본 154개 가운데 찾아본 것은 앞 100개뿐 · 나머지 54개와 시공사례 원본은 찾아보지 못했다 → 그 표본은 그대로
    expect(out.samples.checked).toBe(100);
    expect(state.samples.filter((s) => s.src_table === 'collection_posts')).toHaveLength(2);
    expect(seen.deletes).toEqual([]); // 지우기 요청을 낼 몫이 남지 않았다 — 다음 날 이어 한다
    expect(state.samples).toHaveLength(160);
  });

  test('한 번에 지우는 원본 수 · 사본 수에 상한이 있고, 넘치면 capped 를 적는다 · 관문 표가 없으면 건너뛴다', async () => {
    const state = world();
    for (let i = 0; i < C.CLEANUP.MAX_SOURCES + 20; i++) state.samples.push({ sample_id: `dadam:gen:${id(5000 + i)}:base`, src_table: 'generations', src_id: id(5000 + i) });
    state.noGateTable = true;
    const { h } = fakeSupabase(state);
    const out = await C.cleanupOrphans({}, h, { now: () => AT });
    expect(out.gate).toEqual({ copies: 0, missing: 0, no_consent: 0, removed: 0, capped: false });
    expect(out.samples.deleted_sources).toBe(C.CLEANUP.MAX_SOURCES);
    expect(out.samples.capped).toBe(true);
    expect(out.samples.error).toBeUndefined();

    const s2 = world();
    s2.runs[0].photos.sites = Array.from({ length: C.CLEANUP.MAX_GATE_COPIES + 3 }, (_, i) => ({ key: `s${i}`, source: `consent:${G.gone}`, path: `gate/${RUN}/s${i}.jpg` }));
    const f2 = fakeSupabase(s2);
    const o2 = await C.cleanupOrphans({}, f2.h, { now: () => AT });
    expect([o2.gate.removed, o2.gate.capped]).toEqual([C.CLEANUP.MAX_GATE_COPIES, true]);
    expect(f2.seen.removed[0].paths).toHaveLength(C.CLEANUP.MAX_GATE_COPIES);
  });

  test('worker.js — 밤 cron 에서만 수집 뒤 · 내보내기 앞에 돌고, 실패해도 내보내기는 돈다', () => {
    const w = read('workers/dataset-api/src/worker.js');
    const nightly = w.slice(w.indexOf('if (nightly) {'));
    expect(nightly.indexOf('cleanupOrphans(')).toBeGreaterThan(-1);
    expect(nightly.indexOf('cleanupOrphans(')).toBeLessThan(nightly.indexOf('exportDataset(env)'));
    expect(nightly.slice(0, nightly.indexOf('exportDataset(env)'))).toMatch(/try \{[\s\S]*cleanupOrphans[\s\S]*\} catch/);
    expect(w.indexOf('ingestEverything(env);\n')).toBeLessThan(w.indexOf('if (nightly) {'));
  });
});

// ─── 옛 자료 명령 (scripts/dataset-orphans.mjs) ───

const SCRIPT = pathToFileURL(path.join(ROOT, 'scripts/dataset-orphans.mjs')).href;

/**
 * 가짜 DB(pg Client 흉내) · 가짜 버킷으로 명령을 돌린다 — 자식 node 에서 (ESM).
 * 가짜 DB 는 명령이 보내는 문장만 안다 (모르는 문장은 던진다 — 문장 모양이 곧 고정하는 것).
 */
function runScript(argv, state, extra = '') {
  const code = `import * as m from ${JSON.stringify(SCRIPT)};
const state = ${JSON.stringify(state)};
const sql = [];
const storageCalls = [];
const T = ['generations', 'collection_posts'];
const src = (t, i) => state[t].find((r) => r.id === i) || null;
const client = {
  async query(text, params = []) {
    const s = text.replace(/\\s+/g, ' ').trim();
    sql.push(s);
    if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(s)) return { rows: [], rowCount: 0 };
    if (s.includes('FROM public.dataset_samples s LEFT JOIN')) {
      const g = new Map();
      for (const x of state.samples) {
        if (!params[0].includes(x.src_table) || !x.src_id) continue;
        const k = x.src_table + ':' + x.src_id;
        const o = src(x.src_table, x.src_id);
        if (!g.has(k)) g.set(k, { src_table: x.src_table, src_id: x.src_id, n: 0, present: !!o, consent: o ? o.consent_training : null });
        g.get(k).n += 1;
      }
      return { rows: [...g.values()] };
    }
    if (s.includes("to_regclass('public.fusion_gate_runs')")) return { rows: [{ ok: !state.noGateTable }] };
    if (s === 'SELECT id::text AS id, photos FROM public.fusion_gate_runs') return { rows: JSON.parse(JSON.stringify(state.runs)) };
    if (s.startsWith('SELECT id::text AS id, consent_training FROM public.generations WHERE id = ANY')) {
      return { rows: state.generations.filter((r) => params[0].includes(r.id)) };
    }
    if (s.startsWith('SELECT name FROM storage.objects WHERE bucket_id = $1')) {
      return { rows: (state.objects[params[0]] || []).map((name) => ({ name })) };
    }
    if (s === 'SELECT id::text AS id FROM auth.users') return { rows: state.users.map((id) => ({ id })) };
    if (s.startsWith('DELETE FROM public.dataset_samples s WHERE s.src_table = $1 AND s.src_id = ANY($2::uuid[]) AND NOT EXISTS')) {
      const [t, ids] = params;
      const gone = state.samples.filter((x) => x.src_table === t && ids.includes(x.src_id) && !((src(t, x.src_id) || {}).consent_training === true));
      state.samples = state.samples.filter((x) => !gone.includes(x));
      return { rows: [], rowCount: gone.length };
    }
    if (s.startsWith('SELECT photos FROM public.fusion_gate_runs WHERE id = $1 FOR UPDATE')) {
      const r = state.runs.find((x) => x.id === params[0]);
      return { rows: r ? [{ photos: r.photos }] : [] };
    }
    if (s.startsWith('UPDATE public.fusion_gate_runs SET photos = $2::jsonb WHERE id = $1')) {
      state.runs.find((x) => x.id === params[0]).photos = JSON.parse(params[1]);
      return { rows: [], rowCount: 1 };
    }
    throw new Error('unexpected sql: ' + s);
  },
};
const storage = {
  async remove(bucket, paths) {
    storageCalls.push({ bucket, paths });
    const have = state.objects[bucket] || [];
    const gone = paths.filter((p) => have.includes(p));
    state.objects[bucket] = have.filter((p) => !paths.includes(p));
    return gone.length;
  },
};
const lines = [];
${extra}
const res = await m.run(${JSON.stringify(argv)}, { client, storage: () => storage, log: (l) => lines.push(l), now: () => ${JSON.stringify(AT)} });
console.log(JSON.stringify({ lines, sql, storageCalls, state, deleted: res.deleted || null }));`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(out);
}

function scriptWorld() {
  const w = world();
  return {
    ...w,
    users: [U.here],
    objects: {
      'business-certs': [`${U.here}/2026/${id(60)}.jpg`, `${U.gone}/2026/${id(61)}.jpg`, `${U.gone}/2025/${id(62)}.png`, `misc/${id(63)}.jpg`],
      generations: w.runs.flatMap((r) => r.photos.sites.map((s) => s.path)),
    },
  };
}
const UUIDISH = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/;

describe('scripts/dataset-orphans.mjs — 옛 자료', () => {
  test('orphanCertPaths — 폴더의 회원이 없는 것만, 회원 id 모양이 아닌 폴더는 건드리지 않는다', () => {
    const r = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import * as m from ${JSON.stringify(SCRIPT)};
         console.log(JSON.stringify(m.orphanCertPaths(['${U.here}/2026/a.jpg', '${U.gone.toUpperCase()}/2026/b.jpg', 'misc/c.jpg', '', null], new Set(['${U.here}']))));`,
      ],
      { cwd: ROOT, encoding: 'utf8' }
    );
    expect(JSON.parse(r)).toEqual([`${U.gone.toUpperCase()}/2026/b.jpg`]);
  });

  test('기본은 세기만 — 쓰기 문장 · 버킷 호출 없이 종류마다 건수만 찍는다 (id · 경로 없음)', () => {
    const r = runScript([], scriptWorld());
    expect(r.lines).toEqual([
      '옛 자료 세기 (읽기만 — 아무것도 바꾸지 않는다)',
      '  학습 표본 — 연출컷: 원본 없음 1건(표본 2줄) · 「AI 학습」 꺼짐 2건(표본 3줄)',
      '  학습 표본 — 시공사례: 원본 없음 1건(표본 1줄) · 「AI 학습」 꺼짐 0건(표본 0줄)',
      '  관문 사본 (동의한 연출컷의 방 사진): 원본 없음 1장 · 「AI 학습」 꺼짐 1장',
      '  사업자등록증 사진 — 회원이 없는 것(탈퇴): 2장',
      '바꾼 것 없음. 지우려면 끝에 --go',
    ]);
    expect(r.sql.filter((s) => /^(BEGIN|DELETE|UPDATE|INSERT)/.test(s))).toEqual([]);
    expect(r.storageCalls).toEqual([]);
    expect(r.lines.join('\n')).not.toMatch(UUIDISH);
    expect(r.state.samples).toHaveLength(10);
  });

  test('--go — 다시 센 뒤 지우고, 지운 건수와 지운 뒤 다시 센 것을 찍는다', () => {
    const r = runScript(['--go'], scriptWorld());
    expect(r.lines).toEqual([
      '옛 자료 — 다시 센 뒤 지운다',
      '  학습 표본 — 연출컷: 원본 없음 1건(표본 2줄) · 「AI 학습」 꺼짐 2건(표본 3줄)',
      '  학습 표본 — 시공사례: 원본 없음 1건(표본 1줄) · 「AI 학습」 꺼짐 0건(표본 0줄)',
      '  관문 사본 (동의한 연출컷의 방 사진): 원본 없음 1장 · 「AI 학습」 꺼짐 1장',
      '  사업자등록증 사진 — 회원이 없는 것(탈퇴): 2장',
      '지움: 학습 표본 — 연출컷 5줄 · 시공사례 1줄',
      '지움: 관문 사본 2장',
      '지움: 사업자등록증 사진 2장',
      '지운 뒤 다시 셈:',
      '  학습 표본 — 연출컷: 원본 없음 0건(표본 0줄) · 「AI 학습」 꺼짐 0건(표본 0줄)',
      '  학습 표본 — 시공사례: 원본 없음 0건(표본 0줄) · 「AI 학습」 꺼짐 0건(표본 0줄)',
      '  관문 사본 (동의한 연출컷의 방 사진): 원본 없음 0장 · 「AI 학습」 꺼짐 0장',
      '  사업자등록증 사진 — 회원이 없는 것(탈퇴): 0장',
    ]);
    expect(r.lines.join('\n')).not.toMatch(UUIDISH);
    // 남은 표본: 동의한 연출컷 · 시공사례 · 웹판 플래너 것
    expect(r.state.samples.map((s) => s.src_id).sort()).toEqual([G.keep, G.keep, P.keep, id(50)].sort());
    // 버킷: 관문 사본은 generations, 등록증은 business-certs — 회원이 있는 것 · 모양이 다른 폴더는 남는다
    expect(r.storageCalls).toEqual([
      { bucket: 'generations', paths: [`gate/${RUN}/s02.jpg`, `gate/${RUN}/s03.jpg`] },
      { bucket: 'business-certs', paths: [`${U.gone}/2026/${id(61)}.jpg`, `${U.gone}/2025/${id(62)}.png`] },
    ]);
    expect(r.state.objects['business-certs']).toEqual([`${U.here}/2026/${id(60)}.jpg`, `misc/${id(63)}.jpg`]);
    const sites = r.state.runs[0].photos.sites;
    expect(sites.map((s) => [s.key, s.path || null, s.withdrawn || null, s.withdrawn_at || null])).toEqual([
      ['s01', `gate/${RUN}/s01.jpg`, null, null],
      ['s02', null, 'missing', AT],
      ['s03', null, 'no_consent', AT],
      ['s04', `gate/${RUN}/s04.jpg`, null, null],
    ]);
    // 회차 기록은 잠그고 읽은 뒤 고친다 (한 트랜잭션)
    const i = r.sql.findIndex((s) => s.startsWith('SELECT photos FROM public.fusion_gate_runs WHERE id = $1 FOR UPDATE'));
    expect(r.sql.slice(i - 1, i + 3).map((s) => s.split(' ')[0])).toEqual(['BEGIN', 'SELECT', 'UPDATE', 'COMMIT']);
    expect(r.deleted).toEqual({ samples: { generations: 5, collection_posts: 1 }, gate: 2, certs: 2 });
  });

  test('--go — 센 뒤에 「AI 학습」을 다시 켠 원본의 표본은 DELETE 가 남긴다 (문장 안에서 기준을 한 번 더 본다)', () => {
    // 첫 셈(표본 묶음 읽기) 바로 뒤에 G.off 의 동의를 켠다
    const r = runScript(
      ['--go'],
      scriptWorld(),
      `const q0 = client.query.bind(client);
       let flipped = false;
       client.query = async (text, params) => {
         const res = await q0(text, params);
         if (!flipped && text.includes('LEFT JOIN')) { flipped = true; state.generations.find((g) => g.id === ${JSON.stringify(G.off)}).consent_training = true; }
         return res;
       };`
    );
    expect(r.deleted.samples).toEqual({ generations: 3, collection_posts: 1 });
    expect(r.state.samples.filter((s) => s.src_id === G.off)).toHaveLength(2);
    const del = r.sql.find((s) => s.startsWith('DELETE FROM public.dataset_samples'));
    expect(del).toContain('NOT EXISTS (SELECT 1 FROM public.generations o WHERE o.id = s.src_id AND o.consent_training IS TRUE)');
  });

  test('관문 표가 없으면(DB 0085 앞) 관문 사본은 0장으로 센다', () => {
    const r = runScript([], { ...scriptWorld(), noGateTable: true });
    expect(r.lines[3]).toBe('  관문 사본: 표가 없다 (DB 0085 앞) — 0장');
  });
});

/**
 * @jest-environment node
 *
 * 수집의 쪽 넘김 — 같은 시각의 행을 빠뜨리지 않는다 (workers/dataset-api/src/ingest.js, 2026-12-09).
 *
 * 설정에서 「AI 학습」을 끄면 한 문장 UPDATE 라 그 회원 연출컷의 updated_at 이 모두 같은 시각이 된다
 * (segan/settings.js — generations_touch_updated_at 의 now() 는 한 트랜잭션에서 같은 값).
 * 시각 하나로 다음 쪽을 읽으면 같은 시각의 201번째부터 건너뛰어, 동의를 내렸는데도 표본이 남는다.
 *
 * 고정하는 것:
 *   1) 같은 시각 250줄 — 동의를 내린 것은 250줄의 표본이 모두 지워지고, 동의한 것은 250줄이 모두 들어간다
 *   2) 쪽 넘김은 (updated_at, id) 두 값 · 차례는 updated_at · id 오름차순
 *   3) 쪽수 상한(5쪽 = 1,000줄)이 같은 시각 묶음 가운데에 걸리면 그 묶음은 마저 읽는다 —
 *      저장하는 워터마크가 시각 하나라, 가운데서 멈추면 다음 실행이 나머지를 건너뛴다
 *   4) 시각이 다른 밀린 줄은 예전대로 한 실행에 1,000줄까지만 읽고 다음 실행이 이어받는다
 *   5) 지우기는 줄마다 보내지 않고 나눠 묶어 보낸다
 *
 * ESM 을 jest(CJS) 에서 읽기 위해 import · export 를 떼고, import 하던 것은 인자로 넣어 평가한다
 * (dataset-planner-web.test.js 방식). 행은 모두 지어낸 시험 값이다. 실제 시계는 보지 않는다 (last_run 만 적는다).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
function loadEsm(rel, names, deps = {}) {
  const src = read(rel)
    .replace(/^import [\s\S]*?;\n/gm, '')
    .replace(/^export /gm, '');
  const keys = Object.keys(deps);
  return new Function(...keys, src + `\nreturn { ${names.join(', ')} };`)(...keys.map((k) => deps[k]));
}

const A = loadEsm('workers/dataset-api/src/adapters.js', ['fromCollectionPost', 'fromGeneration', 'rootOf']);

const ENV = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service' };
const PAGE = 200;

/** 차례가 넣은 순서와 다른 id — id 로 정렬해 넘기는지 본다 */
function uuidOf(n) {
  const h = crypto.createHash('sha256').update(`row-${n}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
/** PostgREST 가 주는 모양 (마이크로초 · +00:00) */
const at = (sec) => `2026-12-09T00:${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}.123456+00:00`;
const T = '2026-12-09T03:00:00.654321+00:00';

function generation(n, updatedAt, consent) {
  const id = uuidOf(n);
  return {
    id,
    parent_id: null,
    category: 'sink',
    options: { request: '시험 요청' },
    inputs: { room: { url: `https://example.supabase.co/storage/v1/object/public/generations/u/${id}/room.jpg`, path: `u/${id}/room.jpg` } },
    images: [{ slot: 'base', url: `https://example.supabase.co/storage/v1/object/public/generations/u/${id}/base.png` }],
    layout: null,
    quote: null,
    consent_training: consent,
    created_at: updatedAt,
    updated_at: updatedAt,
  };
}
/** 수집이 이미 넣어 둔 표본 (연출컷 한 건 = 결과 1 + 방 사진 1) */
function samplesOf(rows) {
  return rows.flatMap((r) => A.fromGeneration({ ...r, consent_training: true }, r.id, null));
}

/**
 * Supabase 흉내 — ingest.js 가 보내는 질의만 안다. 모르는 질의는 던진다 (질의 모양이 곧 고정하는 것).
 */
function fakeDb({ generations = [], samples = [], watermark = null } = {}) {
  const db = {
    generations: generations.map((r) => ({ ...r })),
    collection_posts: [],
    samples: new Map(samples.map((s) => [s.sample_id, { ...s }])),
    state: new Map(watermark ? [['generations', { src_table: 'generations', watermark }]] : []),
    pages: [], // 원본 표를 읽은 질의 (차례대로)
    removes: [],
  };
  const sourcePage = (table, q) => {
    expect(q.get('order')).toBe('updated_at.asc,id.asc');
    const limit = Number(q.get('limit'));
    let keep;
    const or = q.get('or');
    if (or) {
      const m = /^\(updated_at\.gt\."([^"]+)",and\(updated_at\.eq\."([^"]+)",id\.gt\.([0-9a-f-]{36})\)\)$/.exec(or);
      if (!m || m[1] !== m[2]) throw new Error(`or 모양이 다르다: ${or}`);
      keep = (r) => r.updated_at > m[1] || (r.updated_at === m[1] && r.id > m[3]);
    } else {
      const u = /^(gt|eq)\.(.+)$/.exec(q.get('updated_at') || '');
      if (!u) throw new Error('updated_at 조건이 없다');
      const idGt = q.get('id') ? /^gt\.([0-9a-f-]{36})$/.exec(q.get('id'))[1] : null;
      if (u[1] === 'gt') {
        if (idGt) throw new Error('gt 에는 id 조건을 붙이지 않는다');
        // 저장된 워터마크(EPOCH 'Z' 꼴 포함)와 견준다 — 시각으로
        keep = (r) => Date.parse(r.updated_at) > Date.parse(u[2]) || (Date.parse(r.updated_at) === Date.parse(u[2]) && r.updated_at > u[2]);
      } else {
        if (!idGt) throw new Error('eq 에는 id 조건이 있어야 한다');
        keep = (r) => r.updated_at === u[2] && r.id > idGt;
      }
    }
    const hit = db[table]
      .filter(keep)
      .sort((a, b) => (a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : a.id < b.id ? -1 : 1));
    db.pages.push({ table, mode: or ? 'after' : q.get('updated_at').startsWith('eq.') ? 'tie' : 'first', rows: Math.min(hit.length, limit) });
    return hit.slice(0, limit);
  };
  const select = async (_env, p) => {
    const [table, qs] = p.split('?');
    const q = new URLSearchParams(qs);
    if (table === 'dataset_ingest_state') {
      const row = db.state.get(/^eq\.(.+)$/.exec(q.get('src_table'))[1]);
      return row ? [row] : [];
    }
    if (table === 'dataset_samples') {
      if (q.get('label_source') !== 'eq.human') throw new Error(`모르는 질의 ${p}`);
      const t = /^eq\.(.+)$/.exec(q.get('src_table'))[1];
      return [...db.samples.values()].filter((s) => s.label_source === 'human' && s.src_table === t).map((s) => ({ sample_id: s.sample_id }));
    }
    if (table === 'designs') return []; // 이 시험에는 설계가 없다
    if (table === 'generations' && q.get('id')?.startsWith('in.')) return []; // 부모 찾기 — 시험 행은 부모가 없다
    if (table === 'generations' || table === 'collection_posts') return sourcePage(table, q);
    throw new Error(`모르는 질의 ${p}`);
  };
  const upsert = async (_env, table, rows) => {
    if (table === 'dataset_ingest_state') {
      for (const r of rows) db.state.set(r.src_table, { ...(db.state.get(r.src_table) || {}), ...r });
      return rows.length;
    }
    if (table !== 'dataset_samples') throw new Error(`모르는 upsert ${table}`);
    for (const r of rows) db.samples.set(r.sample_id, { ...r });
    return rows.length;
  };
  const remove = async (_env, p) => {
    const [table, qs] = p.split('?');
    if (table !== 'dataset_samples') throw new Error(`모르는 delete ${p}`);
    const q = new URLSearchParams(qs);
    const t = /^eq\.(.+)$/.exec(q.get('src_table'))[1];
    const m = /^in\.\(([0-9a-f,-]+)\)$/.exec(q.get('src_id') || '');
    if (!m) throw new Error(`src_id 조건이 다르다: ${p}`);
    const ids = new Set(m[1].split(','));
    db.removes.push(ids.size);
    for (const [k, s] of db.samples) if (s.src_table === t && ids.has(s.src_id)) db.samples.delete(k);
  };
  const patch = async () => {};
  const I = loadEsm('workers/dataset-api/src/ingest.js', ['ingestAll'], {
    select,
    upsert,
    remove,
    patch,
    fromCollectionPost: A.fromCollectionPost,
    fromGeneration: A.fromGeneration,
    rootOf: A.rootOf,
  });
  return { db, run: () => I.ingestAll(ENV) };
}

const resultOf = (results, table) => results.find((r) => r.table === table);

describe('같은 시각 250줄', () => {
  test('「AI 학습」을 한 번에 끈 250건 — 표본 500줄이 모두 지워진다 (201번째부터 남지 않는다)', async () => {
    const rows = Array.from({ length: 250 }, (_, i) => generation(i, T, false));
    const { db, run } = fakeDb({ generations: rows, samples: samplesOf(rows) });
    expect(db.samples.size).toBe(500);

    const r = resultOf(await run(), 'generations');
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ read: 250, written: 0, deleted: 250, watermark: T });
    expect(db.samples.size).toBe(0);
    expect(db.state.get('generations').watermark).toBe(T);
    // 첫 쪽 200 → 같은 (시각, id) 뒤 50
    expect(db.pages.filter((p) => p.table === 'generations')).toEqual([
      { table: 'generations', mode: 'first', rows: 200 },
      { table: 'generations', mode: 'after', rows: 50 },
    ]);
  });

  test('동의한 250건 — 250건이 모두 들어간다', async () => {
    const rows = Array.from({ length: 250 }, (_, i) => generation(i, T, true));
    const { db, run } = fakeDb({ generations: rows });
    const r = resultOf(await run(), 'generations');
    expect(r).toMatchObject({ read: 250, written: 500, deleted: 0, watermark: T });
    const got = new Set([...db.samples.values()].map((s) => s.src_id));
    expect(got.size).toBe(250);
    for (const row of rows) expect(got.has(row.id)).toBe(true);
  });

  test('켠 것과 끈 것이 같은 시각에 섞여 있어도 줄마다 맞게 — 다음 실행은 읽을 것이 없다', async () => {
    const rows = Array.from({ length: 250 }, (_, i) => generation(i, T, i % 2 === 0));
    const { db, run } = fakeDb({ generations: rows, samples: samplesOf(rows) });
    const r = resultOf(await run(), 'generations');
    expect(r).toMatchObject({ read: 250, deleted: 125 });
    const left = new Set([...db.samples.values()].map((s) => s.src_id));
    for (const row of rows) expect(left.has(row.id)).toBe(row.consent_training);

    const again = resultOf(await run(), 'generations');
    expect(again).toMatchObject({ read: 0, written: 0, deleted: 0, watermark: T });
  });

  test('지우기는 나눠 묶어 보낸다 — 250줄을 250번 보내지 않는다', async () => {
    const rows = Array.from({ length: 250 }, (_, i) => generation(i, T, false));
    const { db, run } = fakeDb({ generations: rows, samples: samplesOf(rows) });
    await run();
    expect(db.removes.reduce((a, b) => a + b, 0)).toBe(250);
    expect(Math.max(...db.removes)).toBe(50);
    expect(db.removes).toHaveLength(5);
  });
});

describe('쪽수 상한 (5쪽)', () => {
  test('상한이 같은 시각 묶음 가운데에 걸리면 그 묶음은 마저 읽는다 — 다음 실행이 건너뛸 줄이 없다', async () => {
    // 시각이 다른 900줄 뒤에 같은 시각 250줄 — 1,000번째 줄이 묶음 가운데다
    const early = Array.from({ length: 900 }, (_, i) => generation(i, at(i), false));
    const tie = Array.from({ length: 250 }, (_, i) => generation(1000 + i, T, false));
    const rows = [...early, ...tie];
    const { db, run } = fakeDb({ generations: rows, samples: samplesOf(rows) });

    const r = resultOf(await run(), 'generations');
    expect(r).toMatchObject({ read: 1150, deleted: 1150, watermark: T });
    expect(db.samples.size).toBe(0);
    const modes = db.pages.filter((p) => p.table === 'generations').map((p) => `${p.mode}:${p.rows}`);
    expect(modes).toEqual(['first:200', 'after:200', 'after:200', 'after:200', 'after:200', 'tie:150']);

    const again = resultOf(await run(), 'generations');
    expect(again.read).toBe(0);
  });

  test('같은 시각 묶음이 상한보다 커도 끝까지 읽는다 (1,300줄)', async () => {
    const rows = Array.from({ length: 1300 }, (_, i) => generation(i, T, false));
    const { db, run } = fakeDb({ generations: rows, samples: samplesOf(rows) });
    const r = resultOf(await run(), 'generations');
    expect(r).toMatchObject({ read: 1300, deleted: 1300, watermark: T });
    expect(db.samples.size).toBe(0);
    expect(db.pages.filter((p) => p.mode === 'tie').map((p) => p.rows)).toEqual([200, 100]);
  });

  test('시각이 다른 밀린 줄은 예전대로 1,000줄까지 — 나머지는 다음 실행이 이어받는다', async () => {
    const rows = Array.from({ length: 1300 }, (_, i) => generation(i, at(i), false));
    const { db, run } = fakeDb({ generations: rows, samples: samplesOf(rows) });

    const first = resultOf(await run(), 'generations');
    expect(first).toMatchObject({ read: 1000, deleted: 1000, watermark: at(999) });
    expect(db.samples.size).toBe(600);
    // 상한 뒤에는 마지막 시각과 같은 줄만 한 번 더 묻는다 (없다)
    expect(db.pages[db.pages.length - 1]).toEqual({ table: 'generations', mode: 'tie', rows: 0 });

    const second = resultOf(await run(), 'generations');
    expect(second).toMatchObject({ read: 300, deleted: 300, watermark: at(1299) });
    expect(db.samples.size).toBe(0);
  });
});

describe('질의 모양', () => {
  test('사람이 검수한 표본은 예전대로 덮어쓰지 않는다 — 같은 시각 묶음의 둘째 쪽에서도', async () => {
    const rows = Array.from({ length: 250 }, (_, i) => generation(i, T, true));
    const sorted = [...rows].sort((a, b) => (a.id < b.id ? -1 : 1));
    const lockedRow = sorted[230]; // 둘째 쪽에 든다
    const human = { ...A.fromGeneration(lockedRow, lockedRow.id, null)[0], label_source: 'human', space: 'dining' };
    const { db, run } = fakeDb({ generations: rows, samples: [human] });
    const r = resultOf(await run(), 'generations');
    expect(r.skipped).toBe(1);
    expect(db.samples.get(human.sample_id)).toMatchObject({ label_source: 'human', space: 'dining' });
  });

  test('ingest.js — 차례는 updated_at · id, 조건은 pageFilter 한 곳', () => {
    const src = read('workers/dataset-api/src/ingest.js');
    const body = src.slice(src.indexOf('async function ingestTable'), src.indexOf('async function backfillDesignLinks'));
    expect(body).toContain('order=updated_at.asc,id.asc');
    expect(body).toContain('pageFilter(watermark, cursor, tieOnly)');
    expect(body).not.toMatch(/updated_at=gt\./);
  });
});

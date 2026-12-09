/**
 * 현장 자료 — 본사 전용 라우트 (src/site-archive.js, DB 0107 · 2026-12-09 대표님 「데이터베이스로 사용」).
 *
 * 고정하는 것:
 *   1) 누가: 본사 대표 · 실장 · 사이트 관리자만 (아니면 403 not_hq) · 로그인 없으면 401 · DB 0107 전이면 409 db_pending
 *   2) 목록 — 현장 · 사진 · 치수를 1,000줄씩 끝까지 읽는다. 버킷 경로를 응답에 싣지 않는다
 *   3) 서명 주소 — 60장까지 · 사진 id 만 · 작은 그림(thumb) 또는 큰 그림(full) · 버킷 site-archive
 *   4) 공간 열쇠 = DB 0107 의 CHECK 열다섯 가지 · 같은 차례, 관문 공간은 fusion-gate.js GATE_SPACES 안의 것
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.js';
import { ARCHIVE_SPACES, ARCHIVE_URL_MAX } from '../src/site-archive.js';
import { GATE_SPACES } from '../src/fusion-gate.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SB = 'https://example.supabase.co';
const HQ = '11111111-1111-4111-8111-111111111111';
const PLATFORM = '55555555-5555-4555-8555-555555555555';
const SITE = '77777777-7777-4777-8777-777777777777';
const P1 = '66666666-6666-4666-8666-666666666661';
const P2 = '66666666-6666-4666-8666-666666666662';
const ENV = { SUPABASE_URL: SB, SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', CORS_ORIGINS: 'https://dadamfurniture.com' };

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const jsonRes = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function install(o = {}) {
  const seen = { rest: [], signs: [] };
  globalThis.fetch = async (url, init = {}) => {
    const u = decodeURIComponent(String(url));
    if (u.includes('/auth/v1/user')) return o.noAuth ? jsonRes({ msg: 'no' }, 401) : jsonRes({ id: HQ, email: 'hq@example.com' });
    if (u.includes('/rest/v1/admin_roles')) return jsonRes(o.admin ? [{ role: o.admin }] : []);
    if (u.includes('/rest/v1/companies')) return jsonRes([{ id: PLATFORM }]);
    if (u.includes('/rest/v1/company_members')) return jsonRes(o.members || []);
    const t = u.match(/\/rest\/v1\/(site_archive_\w+)\?/);
    if (t) {
      seen.rest.push(u);
      if (o.missing) return jsonRes({ code: 'PGRST205', message: `Could not find the table 'public.${t[1]}' in the schema cache` }, 404);
      const rows = (o.tables || {})[t[1]] || [];
      const offset = Number((u.match(/offset=(\d+)/) || [])[1] || 0);
      const limit = Number((u.match(/limit=(\d+)/) || [])[1] || 1000);
      return jsonRes(u.includes('id=in.(') ? rows.filter((r) => u.includes(r.id)) : rows.slice(offset, offset + limit));
    }
    if (u.includes('/storage/v1/object/sign/')) {
      const { paths, expiresIn } = JSON.parse(init.body);
      seen.signs.push({ bucket: u.split('/object/sign/')[1], paths, expiresIn });
      return jsonRes(paths.map((p) => ({ path: p, signedURL: `/object/sign/site-archive/${p}?token=t` })));
    }
    throw new Error(`unexpected fetch ${init.method || 'GET'} ${u}`);
  };
  return seen;
}

const call = (p, { method = 'GET', body, token = 'tok' } = {}) =>
  worker.fetch(
    new Request(`https://api.test/api/admin/site-archive${p}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    }),
    ENV
  );

const photoRow = (id, extra = {}) => ({ id, site_id: SITE, source_ref: `002_p01_0${id.slice(-1)}`, space: 'kitchen', path: `p/${id.slice(-1)}.jpg`, thumb_path: `t/${id.slice(-1)}.jpg`, width: 2048, height: 1536, description: '주방 전경', ...extra });

test('로그인 없으면 401 · 본사가 아니면 403 not_hq · 본사 실장 · 사이트 관리자는 된다', async () => {
  install({ noAuth: true });
  assert.equal((await call('/index')).status, 401);
  install({ members: [{ role: 'staff' }] });
  const no = await call('/index');
  assert.equal(no.status, 403);
  assert.equal((await no.json()).code, 'not_hq');
  install({ members: [{ role: 'manager' }] });
  assert.equal((await call('/index')).status, 200);
  install({ admin: 'admin' });
  assert.equal((await call('/index')).status, 200);
});

test('DB 0107 전이면 409 db_pending · 모르는 길은 404', async () => {
  install({ admin: 'admin', missing: true });
  const r = await call('/index');
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, 'db_pending');
  install({ admin: 'admin' });
  assert.equal((await call('/nope')).status, 404);
  assert.equal((await call('/index', { method: 'POST', body: {} })).status, 404);
});

test('목록 — 1,000줄씩 끝까지 · 짧은 칸 이름 · 버킷 경로가 응답에 없다', async () => {
  const measures = Array.from({ length: 2345 }, (_, i) => ({ id: `m${i}`, site_id: SITE, photo_id: i % 2 ? P1 : null, source_ref: '002_p01_01', seq: i + 1, space: 'kitchen', raw: `W${2000 + i} (벽 폭)`, label: '벽 폭', axis: 'W', mm: 2000 + i, mm2: null, uncertain: i === 0, check_note: i === 0 ? '확인' : null }));
  const seen = install({
    admin: 'admin',
    tables: {
      site_archive_sites: [{ id: SITE, source: 'samsung_notes', source_ref: '002', measured_on: '2023-12-06', site_name: '가람주공', spaces: ['kitchen'], memo: '메모' }],
      site_archive_photos: [photoRow(P1), photoRow(P2, { space: 'wardrobe' })],
      site_archive_measures: measures,
    },
  });
  const res = await call('/index');
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.deepEqual(j.sites, [{ id: SITE, src: 'samsung_notes', ref: '002', date: '2023-12-06', name: '가람주공', spaces: ['kitchen'], memo: '메모' }]);
  assert.deepEqual(j.photos[0], { id: P1, site: SITE, ref: '002_p01_01', space: 'kitchen', w: 2048, h: 1536, desc: '주방 전경' });
  assert.equal(j.measures.length, 2345, '1,000줄 한도를 넘어 끝까지');
  assert.deepEqual(j.measures[0], { site: SITE, photo: null, ref: '002_p01_01', seq: 1, space: 'kitchen', raw: 'W2000 (벽 폭)', label: '벽 폭', axis: 'W', mm: 2000, mm2: null, unc: true, check: '확인' });
  assert.equal(seen.rest.filter((u) => u.includes('site_archive_measures')).length, 3);
  const text = JSON.stringify(j);
  assert.ok(!/"p\/|"t\/|path/.test(text), '버킷 경로 · path 칸이 없다');
  assert.ok(!seen.rest.some((u) => /site_archive_photos\?[^ ]*select=[^&]*path/.test(u)), '목록은 경로 칸을 읽지도 않는다');
  assert.deepEqual(Object.keys(j.spaces), Object.keys(ARCHIVE_SPACES));
});

test('서명 주소 — 작은 그림이 기본 · full 은 큰 그림 · 버킷 site-archive · 1시간', async () => {
  let seen = install({ admin: 'admin', tables: { site_archive_photos: [photoRow(P1), photoRow(P2)] } });
  let r = await call('/urls', { method: 'POST', body: { ids: [P1, P2, P1] } });
  assert.equal(r.status, 200);
  let j = await r.json();
  assert.deepEqual(Object.keys(j.urls).sort(), [P1, P2]);
  assert.equal(seen.signs[0].bucket, 'site-archive');
  assert.deepEqual(seen.signs[0].paths.sort(), ['t/1.jpg', 't/2.jpg']);
  assert.equal(seen.signs[0].expiresIn, 3600);
  assert.equal(j.urls[P1], `${SB}/storage/v1/object/sign/site-archive/t/1.jpg?token=t`);

  seen = install({ admin: 'admin', tables: { site_archive_photos: [photoRow(P1)] } });
  j = await (await call('/urls', { method: 'POST', body: { ids: [P1], size: 'full' } })).json();
  assert.deepEqual(seen.signs[0].paths, ['p/1.jpg']);

  install({ admin: 'admin' });
  assert.deepEqual((await (await call('/urls', { method: 'POST', body: { ids: [] } })).json()).urls, {});
});

test('서명 주소 — 60장 넘음 · id 아님 · 모르는 크기 · JSON 아님은 400', async () => {
  install({ admin: 'admin' });
  const many = Array.from({ length: ARCHIVE_URL_MAX + 1 }, (_, i) => `66666666-6666-4666-8666-${String(i).padStart(12, '0')}`);
  for (const [body, code] of [
    [{ ids: many }, 'too_many'],
    [{ ids: ['nope'] }, 'bad_id'],
    [{ ids: [P1], size: 'huge' }, 'bad_size'],
  ]) {
    const r = await call('/urls', { method: 'POST', body });
    assert.equal(r.status, 400);
    assert.equal((await r.json()).code, code);
  }
  const r = await worker.fetch(new Request('https://api.test/api/admin/site-archive/urls', { method: 'POST', headers: { Authorization: 'Bearer tok' }, body: 'x' }), ENV);
  assert.equal(r.status, 400);
});

test('공간 열쇠 — DB 0107 CHECK · 올리기 도구와 같은 열다섯 가지, 관문 공간은 GATE_SPACES 안', async () => {
  const keys = Object.keys(ARCHIVE_SPACES);
  assert.equal(keys.length, 15);
  for (const s of Object.values(ARCHIVE_SPACES)) assert.ok(s.gate in GATE_SPACES, s.gate);
  const { SPACES } = await import('../../../scripts/site-archive-upload.mjs');
  assert.deepEqual(keys, SPACES);
  const mig = path.join(HERE, '..', '..', '..', 'database', 'migrations', '0107_site_archive.sql');
  if (fs.existsSync(mig)) {
    const m = fs.readFileSync(mig, 'utf8').match(/site_archive_photos_space_check CHECK \(space = ANY \(ARRAY\[([^\]]*)\]/);
    assert.deepEqual([...m[1].matchAll(/'([a-z_]+)'::text/g)].map((x) => x[1]), keys);
  }
});

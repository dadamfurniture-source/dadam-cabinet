/**
 * POST /api/generate 의 house_room_id (2026-12-08 공간 맵, DB 0102).
 *
 * 고정하는 것:
 *   1) 본인 집의 공간이면 generations 행에 house_room_id 가 들어간다
 *   2) 남의 공간 · 없는 공간 · uuid 가 아닌 값은 400 bad_house_room 이고, **크레딧은 차감되지 않는다**
 *   3) 없으면 칸을 두지 않는다 (예전 행과 같은 모양 — DB 0102 적용 전에도 그대로 돈다)
 *   4) 다시 생성은 새 값이 없으면 원본의 공간을 잇는다
 */
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '99999999-9999-4999-8999-999999999999';
const ROW_ID = '22222222-2222-4222-8222-222222222222';
const ROOM_MINE = '33333333-3333-4333-8333-333333333333';
const ROOM_OTHER = '44444444-4444-4444-8444-444444444444';
const HOUSE_MINE = '55555555-5555-4555-8555-555555555555';
const HOUSE_OTHER = '66666666-6666-4666-8666-666666666666';
const PARENT_ID = '77777777-7777-4777-8777-777777777777';

const ENV = {
  GEMINI_API_KEY: 'test-key',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  GENERATIONS_BUCKET: 'generations',
};

const ROOMS = { [ROOM_MINE]: HOUSE_MINE, [ROOM_OTHER]: HOUSE_OTHER };
const HOUSES = { [HOUSE_MINE]: USER_ID, [HOUSE_OTHER]: OTHER_ID };

let calls;
let realFetch;

const jsonRes = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const idOf = (u) => (decodeURIComponent(u).match(/id=eq\.([0-9a-f-]{36})/) || [])[1];

function install({ parent = null } = {}) {
  calls = { rpc: [], inserted: null };
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('/auth/v1/user')) return jsonRes({ id: USER_ID, email: 'a@b.c' });
    if (u.includes('/rest/v1/rpc/')) {
      const fn = u.split('/rpc/')[1];
      calls.rpc.push(fn);
      if (fn === 'consume_credit') return jsonRes([{ ref: 'credit-ref-1', balance: 80, cost: 20 }]);
      return jsonRes({});
    }
    if (u.includes('/storage/v1/object/')) return jsonRes({ Key: 'ok' });
    if (u.includes('/rest/v1/house_rooms')) {
      const id = idOf(u);
      return jsonRes(ROOMS[id] ? [{ id, house_id: ROOMS[id] }] : []);
    }
    if (u.includes('/rest/v1/houses')) {
      const id = idOf(u);
      return jsonRes(HOUSES[id] ? [{ user_id: HOUSES[id] }] : []);
    }
    if (u.includes('/rest/v1/profiles')) return jsonRes([]);
    if (u.includes('/rest/v1/generations')) {
      const method = init.method || 'GET';
      if (method === 'GET') return jsonRes(parent && u.includes(`id=eq.${parent.id}`) ? [parent] : []);
      if (method === 'POST') {
        calls.inserted = JSON.parse(init.body);
        return jsonRes([{ id: ROW_ID, ...calls.inserted }]);
      }
      return jsonRes([{ id: ROW_ID }]);
    }
    throw new Error(`unexpected fetch ${u}`);
  };
}

const env = () => ({
  ...ENV,
  GENERATE_JOB: {
    idFromName: (n) => ({ name: n }),
    get: () => ({ fetch: async () => new Response('{"ok":true}', { status: 202 }) }),
  },
});

const post = (body) =>
  worker.fetch(
    new Request('https://generate.example/api/generate', {
      method: 'POST',
      headers: { Authorization: 'Bearer token', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    env()
  );

const ROOM_IMAGE =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const base = { room_image: ROOM_IMAGE, image_type: 'image/png', category: 'sink' };

beforeEach(() => {
  realFetch = globalThis.fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('본인 집의 공간 — 행에 house_room_id 가 들어간다', async () => {
  install();
  const res = await post({ ...base, house_room_id: ROOM_MINE });
  assert.equal(res.status, 202);
  assert.equal(calls.inserted.house_room_id, ROOM_MINE);
});

for (const [name, value] of [
  ['남의 공간', ROOM_OTHER],
  ['없는 공간', '88888888-8888-4888-8888-888888888888'],
  ['uuid 가 아닌 값', 'kitchen'],
  ['글이 아닌 값', 12],
]) {
  test(`${name} — 400 bad_house_room · 크레딧 차감 없음 · 행 없음`, async () => {
    install();
    const res = await post({ ...base, house_room_id: value });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.code, 'bad_house_room');
    assert.ok(!calls.rpc.includes('consume_credit'));
    assert.equal(calls.inserted, null);
  });
}

test('없으면 칸을 두지 않는다 — 예전 모양 그대로', async () => {
  install();
  const res = await post(base);
  assert.equal(res.status, 202);
  assert.ok(!('house_room_id' in calls.inserted));
});

test('다시 생성 — 새 값이 없으면 원본의 공간을 잇는다', async () => {
  const parent = {
    id: PARENT_ID,
    user_id: USER_ID,
    category: 'sink',
    options: {},
    inputs: { room: 'x' },
    house_room_id: ROOM_MINE,
  };
  install({ parent });
  const res = await post({ parent_id: PARENT_ID });
  assert.equal(res.status, 202);
  assert.equal(calls.inserted.house_room_id, ROOM_MINE);
});

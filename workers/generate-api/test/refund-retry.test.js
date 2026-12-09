/**
 * 실패한 잡의 환불 다시 하기 (src/job.js settleRefund — 2026-12-09 앱 코드 점검).
 *
 * 화면은 「만들지 못한 연출컷의 크레딧은 돌려드립니다」라고 안내한다. 환불 호출이 한 번 안 됐다고 끝내지 않는다.
 *
 * 고정하는 것:
 *   1) 환불이 되면 credit_refunded 를 적고 storage 를 비운다 (전과 같다)
 *   2) 환불이 안 되면 storage 를 지우지 않고 alarm 을 건다 — 간격은 REFUND_RETRY_DELAYS_MS 차례대로
 *   3) 다시 온 alarm 은 파이프라인을 다시 돌리지 않고 환불만 한다. 되면 credit_refunded · storage 비움
 *   4) 끝내 안 되면 options.refund_failed = { at, tries, reason:'error' } 를 적고 닫는다 (다른 options 키는 그대로)
 *   5) DB 가 refund_not_applicable 이라고 답하면 다시 부르지 않고 바로 적는다 (reason 'not_applicable')
 *   6) 환불 창(시작 + 30분)을 넘길 재시도는 잡지 않는다
 *   7) 기본안이 있어 done 으로 닫은 잡은 환불하지 않는다 (전과 같다)
 *
 * 시계는 세워 둔다. Supabase 는 global fetch 하나로.
 */
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { GenerateJob, REFUND_RETRY_DELAYS_MS, REFUND_WINDOW_MS } from '../src/job.js';

const ROW_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const T0 = Date.parse('2026-12-09T03:00:00Z');
const ENV = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  GENERATIONS_BUCKET: 'generations',
};

let calls;
let realFetch;
let quiet;

const jsonRes = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** @param {(n:number)=>Response} refund 환불 호출 n 번째(1부터)의 답 */
function install(refund) {
  calls = { refunds: 0, patched: [], other: [] };
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (u.includes('/rest/v1/rpc/refund_credit_svc')) {
      calls.refunds += 1;
      return refund(calls.refunds);
    }
    if (u.includes('/rest/v1/generations')) {
      if ((init.method || 'GET') === 'GET')
        return jsonRes([{ id: ROW_ID, options: { mode: 'fusion', space: 'dressroom' } }]);
      calls.patched.push(JSON.parse(init.body));
      return jsonRes([{ id: ROW_ID }]);
    }
    calls.other.push(u);
    throw new Error(`unexpected fetch ${u}`);
  };
}

function fakeState() {
  const m = new Map();
  const alarms = [];
  return {
    m,
    alarms,
    storage: {
      get: async (k) => m.get(k),
      put: async (k, v) => void m.set(k, structuredClone(v)),
      setAlarm: async (t) => void alarms.push(t),
      deleteAll: async () => m.clear(),
      deleteAlarm: async () => void alarms.push(null),
    },
  };
}

const JOB = {
  id: ROW_ID,
  userId: USER_ID,
  creditRef: 'credit-1',
  category: 'wardrobe',
  options: { mode: 'planner' },
  inputs: {},
  startedAt: T0,
};
const CK = { step: 'rendering', attempt: 2, images: {} };

/** 잡을 넣어 두고 실패로 닫는다 (fail 은 alarm 이 부르는 그 함수다) */
async function failed(job = JOB, ck = CK) {
  const state = fakeState();
  await state.storage.put('job', job);
  await state.storage.put('ckpt', ck);
  const dobj = new GenerateJob(state, { ...ENV });
  await dobj.fail(job, ck, 'attempts exhausted (boom)');
  return { state, dobj };
}

const ok = () => jsonRes(7);
const down = () => new Response('upstream down', { status: 503 });
const refundFlags = () => calls.patched.filter((p) => p.credit_refunded === true).length;
const failRecord = () => calls.patched.find((p) => p.options && p.options.refund_failed);

beforeEach(() => {
  realFetch = globalThis.fetch;
  mock.timers.enable({ apis: ['Date'], now: T0 + 60_000 });
  quiet = { error: console.error, log: console.log };
  console.error = () => {};
  console.log = () => {};
});
afterEach(() => {
  globalThis.fetch = realFetch;
  mock.timers.reset();
  Object.assign(console, quiet);
});

test('환불이 되면 credit_refunded 를 적고 storage 를 비운다 — alarm 을 다시 걸지 않는다', async () => {
  install(ok);
  const { state } = await failed();
  assert.equal(calls.refunds, 1);
  assert.equal(calls.patched[0].status, 'failed');
  assert.equal(refundFlags(), 1);
  assert.equal(state.m.size, 0);
  assert.deepEqual(state.alarms, [null]);
  assert.equal(failRecord(), undefined);
});

test('환불이 안 되면 storage 를 두고 alarm 을 건다 — 다시 온 alarm 은 환불만 하고, 되면 닫는다', async () => {
  install((n) => (n === 1 ? down() : ok()));
  const { state, dobj } = await failed();
  assert.equal(calls.refunds, 1);
  assert.equal(refundFlags(), 0);
  assert.ok(state.m.has('job'), '잡을 지우지 않는다');
  assert.equal(state.m.get('refund').tries, 1);
  assert.deepEqual(state.alarms, [T0 + 60_000 + REFUND_RETRY_DELAYS_MS[0]]);

  const patchedBefore = calls.patched.length;
  mock.timers.setTime(state.alarms[0]);
  await dobj.alarm();
  assert.equal(calls.refunds, 2);
  assert.equal(refundFlags(), 1);
  assert.equal(calls.patched.length, patchedBefore + 1, '행은 환불 표시만 고친다 (파이프라인 · 실패 패치를 다시 돌리지 않는다)');
  assert.equal(state.m.size, 0);
  assert.equal(failRecord(), undefined);
});

test('간격은 상수 차례대로 — 끝내 안 되면 options.refund_failed 를 적고 닫는다 (다른 options 키는 그대로)', async () => {
  install(down);
  const { state, dobj } = await failed();
  const fired = [];
  for (let i = 0; i < REFUND_RETRY_DELAYS_MS.length; i++) {
    const at = state.alarms.at(-1);
    assert.equal(at, Date.now() + REFUND_RETRY_DELAYS_MS[i], `재시도 ${i + 1}`);
    fired.push(at);
    mock.timers.setTime(at);
    await dobj.alarm();
  }
  assert.equal(calls.refunds, 1 + REFUND_RETRY_DELAYS_MS.length);
  assert.equal(refundFlags(), 0);
  const rec = failRecord();
  assert.ok(rec, '기록을 남긴다');
  assert.deepEqual(rec.options, {
    mode: 'fusion',
    space: 'dressroom',
    refund_failed: {
      at: new Date(fired.at(-1)).toISOString(),
      tries: 1 + REFUND_RETRY_DELAYS_MS.length,
      reason: 'error',
    },
  });
  assert.equal(state.m.size, 0, '닫는다');
  // 닫힌 뒤의 alarm 은 아무것도 하지 않는다
  await dobj.alarm();
  assert.equal(calls.refunds, 1 + REFUND_RETRY_DELAYS_MS.length);
});

test('재시도를 모두 더해도 잡 마감(10분) 뒤 환불 창(30분) 안이다', () => {
  const sum = REFUND_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0);
  assert.ok(10 * 60_000 + sum < REFUND_WINDOW_MS);
});

test('DB 가 refund_not_applicable 이라고 답하면 다시 부르지 않고 바로 적는다', async () => {
  install(() => jsonRes({ code: 'P0001', message: 'refund_not_applicable' }, 400));
  const { state } = await failed();
  assert.equal(calls.refunds, 1);
  assert.equal(failRecord().options.refund_failed.reason, 'not_applicable');
  assert.equal(failRecord().options.refund_failed.tries, 1);
  assert.equal(state.m.size, 0);
  assert.ok(!state.alarms.some((a) => typeof a === 'number'), 'alarm 을 걸지 않는다');
});

test('환불 창(시작 + 30분)을 넘길 재시도는 잡지 않는다 — 그 자리에서 적고 닫는다', async () => {
  install(down);
  mock.timers.setTime(T0 + REFUND_WINDOW_MS - 10_000); // 창이 10초 남았다 — 첫 간격(30초)은 창 밖
  const { state } = await failed();
  assert.equal(calls.refunds, 1);
  assert.equal(failRecord().options.refund_failed.reason, 'error');
  assert.equal(state.m.size, 0);
  assert.ok(!state.alarms.some((a) => typeof a === 'number'));
});

test('기본안이 있어 done 으로 닫은 잡은 환불하지 않는다', async () => {
  install(ok);
  const ck = { step: 'variants', attempt: 2, images: { base: { path: 'p', url: 'u', label: '기본안' } } };
  const { state } = await failed(JOB, ck);
  assert.equal(calls.refunds, 0);
  assert.equal(calls.patched[0].status, 'done');
  assert.equal(state.m.size, 0);
});

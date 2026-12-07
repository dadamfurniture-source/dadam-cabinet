/**
 * 앱 안 알림함 · 알림 켬 상태 (src/push/inbox.js — 2026-12-03 전체 워크플로우 잇기 1차, 읽음 칸은 DB 0094).
 *
 * 고정하는 것
 *   1) GET /me/notifications — 내 줄만, 업체가 없거나 지금 구성원인 업체의 것만, 30일 · 새 것부터.
 *      기기로 못 보낸 줄(skipped)도 보인다. 읽음 칸이 없으면(0094 전) ready false · read null · unread 0
 *   2) POST /me/notifications/read — 내 줄 · 안 읽은 줄만, ids 가 없으면 모두. 모양이 틀리면 422
 *   3) GET /push/status — 알림을 받는 사람인가 · 그 묶음에 등록한 기기 수
 *   4) GET /admin/push/coverage — 관리자만. 대표 · 실장 누구도 기기가 없는 활동 업체(다담 공장이 맨 앞),
 *      직원 기기 · 본사(platform) · Standard 업체는 세지 않는다
 * 시험 데이터는 모두 가짜다.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { INBOX_DAYS, ITEM_LIMIT } from '../src/push/inbox.js';
import { createFake, withFake, SB } from './helpers/push-fake.js';

const ENV = { SUPABASE_URL: SB, SUPABASE_SERVICE_ROLE_KEY: 'service' };
const id = (p, i) => `${p}000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const AT = Date.parse('2026-12-03T12:00:00+09:00');
const ago = (days, hours = 0) => new Date(AT - days * 86400000 - hours * 3600000).toISOString();

const HQ = id('c0', 1); // 다담 공장
const MGR = id('c0', 2); // 영업 사원 업체
const OLD = id('c0', 3); // 예전에 속했던 업체
const PLAT = id('c0', 4); // 다담 본사
const FREE = id('c0', 5); // Standard (일 넘김 알림 없음)
const EXP = id('c0', 6); // Expert — 대표 기기 있음
const F_OWNER = id('a0', 1);
const F_STAFF = id('a0', 2);
const M_OWNER = id('a0', 3);
const ADMIN = id('a0', 4);
const NOBODY = id('a0', 5);
const E_OWNER = id('a0', 6);

const row = (user_id, company_id, kind, extra = {}) => ({
  id: extra.id || id('0b', Math.floor(Math.random() * 1e6)),
  user_id,
  company_id,
  kind,
  title: '새 제작 의뢰',
  body: '붙박이장 제작 의뢰가 왔습니다',
  url: '/segan/me.html#p-make',
  ref_id: null,
  dedupe_key: null,
  state: 'skipped',
  attempts: 1,
  sent_at: null,
  last_error: 'no_subscription',
  created_at: ago(0, 1),
  ...extra,
});

function tables({ readCol = true } = {}) {
  const outbox = [
    row(F_OWNER, HQ, 'production_offered', { id: id('0b', 1), created_at: ago(0, 1) }),
    row(F_OWNER, HQ, 'consult_assigned', {
      id: id('0b', 2),
      state: 'sent',
      sent_at: ago(0, 3),
      last_error: null,
      created_at: ago(0, 3),
      read_at: ago(0, 2),
    }),
    row(F_OWNER, OLD, 'consult_assigned', { id: id('0b', 3), created_at: ago(0, 2) }), // 예전 업체 — 안 보인다
    row(F_OWNER, HQ, 'consult_assigned', { id: id('0b', 4), created_at: ago(31) }), // 30일 밖
    row(F_OWNER, null, 'biz_cert_decided', { id: id('0b', 5), created_at: ago(1) }), // 업체 없는 줄 — 보인다
    row(M_OWNER, MGR, 'production_recommended', { id: id('0b', 6) }), // 남의 줄
  ];
  if (!readCol) for (const r of outbox) delete r.read_at;
  return {
    companies: [
      { id: HQ, kind: 'hq', name: '다담 공장', plan: 'agent', status: 'active' },
      { id: MGR, kind: 'partner', name: '황 영업 공간', plan: 'manager', status: 'active' },
      { id: OLD, kind: 'partner', name: '예전 업체', plan: 'expert', status: 'active' },
      { id: PLAT, kind: 'platform', name: '다담 본사', plan: null, status: 'active' },
      { id: FREE, kind: 'partner', name: '무료 업체', plan: 'standard', status: 'active' },
      { id: EXP, kind: 'partner', name: '가 팩토리', plan: 'expert', status: 'active' },
    ],
    company_members: [
      { id: 'm1', user_id: F_OWNER, company_id: HQ, role: 'owner', status: 'active' },
      { id: 'm2', user_id: F_STAFF, company_id: HQ, role: 'staff', status: 'active' },
      { id: 'm3', user_id: M_OWNER, company_id: MGR, role: 'owner', status: 'active' },
      { id: 'm4', user_id: F_OWNER, company_id: OLD, role: 'owner', status: 'removed' },
      { id: 'm5', user_id: ADMIN, company_id: PLAT, role: 'owner', status: 'active' },
      { id: 'm6', user_id: NOBODY, company_id: FREE, role: 'owner', status: 'active' },
      { id: 'm7', user_id: E_OWNER, company_id: EXP, role: 'owner', status: 'active' },
    ],
    push_subscriptions: [
      // 다담 공장 직원 기기 — 대표 · 실장이 아니라 「알림 켠 업체」로 세지 않는다
      {
        id: 's1',
        user_id: F_STAFF,
        company_id: HQ,
        endpoint: 'https://fcm.googleapis.com/fcm/send/x1',
        p256dh: 'p',
        auth: 'a',
      },
      {
        id: 's2',
        user_id: E_OWNER,
        company_id: EXP,
        endpoint: 'https://fcm.googleapis.com/fcm/send/x2',
        p256dh: 'p',
        auth: 'a',
      },
      // 영업 사원 대표의 기기 — 다른 묶음(업체 없음)에 등록돼 있어 업체 알림을 못 받는다
      {
        id: 's3',
        user_id: M_OWNER,
        company_id: null,
        endpoint: 'https://fcm.googleapis.com/fcm/send/x3',
        p256dh: 'p',
        auth: 'a',
      },
    ],
    admin_roles: [{ user_id: ADMIN, role: 'admin' }],
    partner_applications: [],
    workers: [],
    notification_outbox: outbox,
  };
}

const USERS = {
  t_f: { id: F_OWNER },
  t_s: { id: F_STAFF },
  t_m: { id: M_OWNER },
  t_a: { id: ADMIN },
  t_e: { id: E_OWNER },
  t_x: { id: id('a9', 9) },
};

async function call(fake, token, path, { method = 'GET', body } = {}) {
  const realNow = Date.now;
  Date.now = () => AT;
  clearAdminCache();
  try {
    return await withFake(fake, async () => {
      const init = {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      };
      if (body !== undefined) init.body = JSON.stringify(body);
      const res = await worker.fetch(new Request(`https://api.test${path}`, init), ENV, {
        waitUntil() {},
      });
      const text = await res.text();
      return {
        status: res.status,
        json: text ? JSON.parse(text) : null,
        cache: res.headers.get('Cache-Control'),
      };
    });
  } finally {
    Date.now = realNow;
  }
}

/** 읽음 칸이 없는 DB(0094 전) — read_at 을 묻거나 고치면 42703 */
function withoutReadColumn(fake) {
  const plain = fake.fetch;
  fake.fetch = async (input, init = {}) => {
    const url = decodeURIComponent(String(input));
    const body = typeof init.body === 'string' ? init.body : '';
    if (
      url.includes('/notification_outbox') &&
      (url.includes('read_at') || body.includes('read_at'))
    ) {
      return new Response(
        JSON.stringify({
          code: '42703',
          message: 'column notification_outbox.read_at does not exist',
        }),
        { status: 400 }
      );
    }
    return plain(input, init);
  };
  return fake;
}

test('값 — 30일 · 50줄', () => {
  assert.deepEqual([INBOX_DAYS, ITEM_LIMIT], [30, 50]);
});

test('내 알림 — 내 줄 · 지금 업체 · 업체 없는 줄만, 30일, 새 것부터. 기기로 못 보낸 줄도 보이고 안 읽은 수를 센다', async () => {
  const r = await call(
    createFake({ tables: tables(), users: USERS, nowMs: AT }),
    't_f',
    '/me/notifications'
  );
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.cache, 'no-store, private');
  const d = r.json.data;
  assert.equal(d.ready, true);
  assert.deepEqual(
    d.items.map((i) => [i.id, i.read, i.delivered]),
    [
      [id('0b', 1), false, false], // 1시간 전 — 기기로 못 보냄
      [id('0b', 2), true, true], // 3시간 전 — 보냈고 읽음
      [id('0b', 5), false, false], // 1일 전 — 업체 없는 줄
    ]
  );
  assert.equal(d.unread, 2);
  assert.deepEqual(Object.keys(d.items[0]).sort(), [
    'at',
    'body',
    'delivered',
    'id',
    'kind',
    'read',
    'title',
    'url',
  ]);
  assert.equal(
    JSON.stringify(d).includes('no_subscription'),
    false,
    '실패 이름 · 받는 주소는 싣지 않는다'
  );
});

test('내 알림 — 읽음 칸이 없으면(DB 0094 전) ready false · read null · unread 0, 목록은 그대로', async () => {
  const fake = withoutReadColumn(
    createFake({ tables: tables({ readCol: false }), users: USERS, nowMs: AT })
  );
  const d = (await call(fake, 't_f', '/me/notifications')).json.data;
  assert.equal(d.ready, false);
  assert.equal(d.unread, 0);
  assert.deepEqual(
    d.items.map((i) => i.read),
    [null, null, null]
  );
  const w = (await call(fake, 't_f', '/me/notifications/read', { method: 'POST', body: {} })).json
    .data;
  assert.deepEqual(w, { ready: false, read: 0 });
});

test('읽음 — ids 가 없으면 내 안 읽은 줄 모두, 있으면 그 줄만. 남의 줄 · 읽은 줄은 그대로', async () => {
  const fake = createFake({ tables: tables(), users: USERS, nowMs: AT });
  const one = (
    await call(fake, 't_f', '/me/notifications/read', {
      method: 'POST',
      body: { ids: [id('0b', 1), id('0b', 6)] },
    })
  ).json.data;
  assert.deepEqual(one, { ready: true, read: 1 }, '남의 줄(0b-6)은 고치지 않는다');
  const all = (await call(fake, 't_f', '/me/notifications/read', { method: 'POST', body: {} })).json
    .data;
  assert.equal(all.read, 3, '남은 안 읽은 내 줄 (예전 업체 · 30일 밖 · 업체 없는 줄)');
  const byId = new Map(fake.db.notification_outbox.map((r) => [r.id, r]));
  assert.equal(byId.get(id('0b', 6)).read_at, undefined);
  assert.equal(byId.get(id('0b', 2)).read_at, ago(0, 2), '이미 읽은 줄의 때는 그대로');
  assert.equal((await call(fake, 't_f', '/me/notifications')).json.data.unread, 0);
});

test('읽음 — ids 모양이 틀리면 422, 빈 목록은 아무것도 안 고친다', async () => {
  const fake = createFake({ tables: tables(), users: USERS, nowMs: AT });
  for (const ids of [
    'x',
    ['not-a-uuid'],
    Array.from({ length: 101 }, (_, i) => id('0b', i + 10)),
  ]) {
    const r = await call(fake, 't_f', '/me/notifications/read', { method: 'POST', body: { ids } });
    assert.equal(r.status, 422, JSON.stringify(ids).slice(0, 30));
  }
  const r = await call(fake, 't_f', '/me/notifications/read', {
    method: 'POST',
    body: { ids: [] },
  });
  assert.deepEqual(r.json.data, { ready: true, read: 0 });
  assert.equal(
    fake.calls.rest.some((c) => c.method === 'PATCH'),
    false
  );
});

test('알림 켬 상태 — 그 묶음(업체 / 업체 없음)에 등록한 기기 수, 알림을 받는 사람이 아니면 eligible false', async () => {
  const fake = createFake({ tables: tables(), users: USERS, nowMs: AT });
  assert.deepEqual((await call(fake, 't_f', '/push/status')).json.data, {
    eligible: true,
    devices: 0,
    who: 'member',
  });
  assert.deepEqual((await call(fake, 't_s', '/push/status')).json.data, {
    eligible: true,
    devices: 1,
    who: 'member',
  });
  // 영업 사원 대표 — 기기는 있지만 업체 없는 묶음이라 업체 알림을 못 받는다
  assert.deepEqual((await call(fake, 't_m', '/push/status')).json.data, {
    eligible: true,
    devices: 0,
    who: 'member',
  });
  assert.deepEqual((await call(fake, 't_x', '/push/status')).json.data, {
    eligible: false,
    devices: 0,
  });
  // 고객 — 어느 업체의 고객 줄이 이 사람이면 업체 없는 묶음으로 받는다 (customer_update, 2026-12-07 D5)
  const withCustomer = createFake({ tables: { ...tables(), customers: [{ id: 'c0000000-0000-4000-8000-000000000999', company_id: HQ, user_id: USERS.t_x.id }] }, users: USERS, nowMs: AT });
  assert.deepEqual((await call(withCustomer, 't_x', '/push/status')).json.data, {
    eligible: true,
    devices: 0,
    who: 'customer',
  });
});

test('관리자 — 대표 · 실장 누구도 기기가 없는 활동 업체 (다담 공장 먼저), 관리자가 아니면 403', async () => {
  const fake = createFake({ tables: tables(), users: USERS, nowMs: AT });
  const r = await call(fake, 't_a', '/admin/push/coverage');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.data, {
    companies: [
      { id: HQ, name: '다담 공장', kind: 'hq', plan: 'agent', managers: 1, devices: 0 },
      { id: MGR, name: '황 영업 공간', kind: 'partner', plan: 'manager', managers: 1, devices: 0 },
    ],
    total: 2,
  });
  assert.equal((await call(fake, 't_f', '/admin/push/coverage')).status, 403);
});

test('내 알림 — 아직 보내는 중(queued)인 줄은 delivered null (「기기로 못 보냄」 아님 — 2026-12-05 리허설 F37)', async () => {
  const t = tables();
  t.notification_outbox.push(
    row(F_OWNER, HQ, 'production_stage', { id: id('0b', 7), state: 'queued', attempts: 0, last_error: null, created_at: ago(0, 0.5) })
  );
  const r = await call(createFake({ tables: t, users: USERS, nowMs: AT }), 't_f', '/me/notifications');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const it = r.json.data.items.find((i) => i.id === id('0b', 7));
  assert.equal(it.delivered, null);
  assert.equal(r.json.data.items.find((i) => i.id === id('0b', 1)).delivered, false);
});

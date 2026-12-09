/**
 * 계약금이 들어오면 생산 시작 (src/deposit-produce.js — 2026-12-08 대표님 「고객 확인하고 계약금 받았으면 생산단계로 넘어가도록 해줘」).
 *
 *   스스로 생산하는 업체(다담 공장 · Expert · Agent)의 승인된 고객 확인서 수주가 접수일 때, 수금에서 계약금이 처음 들어오면
 *   같은 요청 안에서 「생산 시작」(PATCH /orders/:id 와 같은 changeOrder)으로 생산 중 — 기록 · 일지까지 같다.
 *   영업 사원 업체 · 제작 의뢰로 생긴 프로젝트 · 승인 없는 확인서 · 이미 생산 중 · 날짜만 고침은 그대로.
 *   시계에 기대지 않는다 — 받은 날 · 기록 시각은 모두 적어 둔 값.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { eventKind, EVENT_LABEL } from '../src/project-history.js';
import worker from '../src/worker.js';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's' };

const HQ = 'f0000000-0000-4000-8000-0000000000aa';
const AGENT = 'f0000000-0000-4000-8000-0000000000bb'; // 다담 공장처럼 스스로 생산 (Agent)
const MANAGER = 'f0000000-0000-4000-8000-0000000000cc'; // 영업 사원 업체 (생산은 제작 의뢰로)
const OWNER = 'a0000000-0000-4000-8000-000000000001';
const M_OWNER = 'a0000000-0000-4000-8000-000000000002';
const STAFF = 'a0000000-0000-4000-8000-000000000003';
const ORDER = 'b0000000-0000-4000-8000-000000000001';
const PROJECT = 'c0000000-0000-4000-8000-000000000001';
const DOC = 'd0000000-0000-4000-8000-000000000001';
const PAY = 'e0000000-0000-4000-8000-000000000001';
const PAY2 = 'e0000000-0000-4000-8000-000000000002';

const json = (rows, status = 200) => ({
  ok: status < 300,
  status,
  headers: { get: () => 'application/json' },
  json: async () => rows,
  text: async () => JSON.stringify(rows),
});

/** PostgREST 필터 흉내 — eq · neq · in · is.null · not.is.null */
function matches(row, q) {
  for (const [k, v] of q) {
    if (['select', 'order', 'limit', 'or', 'offset'].includes(k)) continue;
    const cell = row[k];
    if (v === 'not.is.null') {
      if (cell === null || cell === undefined) return false;
      continue;
    }
    if (v === 'is.null') {
      if (cell !== null && cell !== undefined) return false;
      continue;
    }
    const dot = v.indexOf('.');
    const op = v.slice(0, dot);
    const val = v.slice(dot + 1);
    if (op === 'eq' && String(cell) !== val) return false;
    if (op === 'neq' && String(cell) === val) return false;
    if (op === 'in' && !val.replace(/^\(|\)$/g, '').split(',').includes(String(cell))) return false;
  }
  return true;
}

/**
 * 가짜 DB — 표마다 행 배열. 수주 PATCH 는 필터(status=eq.confirmed)를 지킨다 — 겹친 두 요청이 한 번만 옮기는지 본다.
 * company: 수주 업체 · decision: 확인서 답 · status: 수주 상태 · born: 팩토리가 받은 제작 의뢰로 생긴 프로젝트
 */
function fakeDb({ company = AGENT, decision = 'approved', status = 'confirmed', born = false, payments = null } = {}) {
  let seq = 0;
  const t = {
    companies: [
      { id: HQ, kind: 'hq', plan: null, status: 'active' },
      { id: AGENT, kind: 'partner', plan: 'agent', status: 'active' },
      { id: MANAGER, kind: 'partner', plan: 'manager', status: 'active' },
    ],
    company_members: [
      { user_id: OWNER, company_id: AGENT, role: 'owner', status: 'active' },
      { user_id: STAFF, company_id: AGENT, role: 'staff', status: 'active' },
      { user_id: M_OWNER, company_id: MANAGER, role: 'owner', status: 'active' },
    ],
    designs: [{ id: 'dz', user_id: OWNER, company_id: company, project_id: PROJECT, title: '봉덕동 원룸 싱크대' }],
    design_documents: [{ id: DOC, design_id: 'dz', doc_type: 'customer_confirmation', decision }],
    orders: [
      {
        id: ORDER, order_no: 'SO-20261208-AAAA', design_id: 'dz', document_id: DOC, project_id: PROJECT, company_id: company,
        customer_name: '고객', contract_amount: 2000000, received_amount: 0, status, delivered_at: null, completed_at: null, note: null,
      },
    ],
    order_payments: payments || [{ id: PAY, order_id: ORDER, stage: 'deposit', amount: 600000, due_on: '2026-12-08', paid_on: null }],
    order_events: [],
    project_events: [],
    projects: [{ id: PROJECT, company_id: company, status: 'active', trashed_at: null }],
    production_requests: born
      ? [{ id: 'r1', company_id: MANAGER, factory_company_id: company, factory_project_id: PROJECT, status: 'accepted' }]
      : [],
    admin_roles: [],
  };
  const route = (u, method, body) => {
    const url = new URL(u);
    const table = url.pathname.replace('/rest/v1/', '');
    const q = url.searchParams;
    const rows = t[table];
    if (!rows) return null;
    if (method === 'GET') {
      let hit = rows.filter((r) => matches(r, q));
      // order=created_at.desc — 가장 새 것 먼저 (되돌린 수주를 가리는 데 쓴다)
      if (String(q.get('order') || '').startsWith('created_at.desc'))
        hit = hit.slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      if (q.get('limit')) hit = hit.slice(0, Number(q.get('limit')));
      return json(hit.map((r) => ({ ...r })));
    }
    if (method === 'POST') {
      const row = { id: `${table}-${++seq}`, created_at: `2026-12-08T04:47:${String(seq).padStart(2, '0')}Z`, ...body };
      rows.push(row);
      return json([{ ...row }], 201);
    }
    if (method === 'PATCH') {
      const hit = rows.filter((r) => matches(r, q));
      for (const r of hit) Object.assign(r, body);
      return json(hit.map((r) => ({ ...r })));
    }
    return null;
  };
  return { t, route, order: () => t.orders[0] };
}

/** 같은 가짜 DB 로 worker.fetch 여러 번 (겹쳐도 된다) */
async function withDb(db, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = decodeURIComponent(String(url));
    const method = init.method || 'GET';
    if (u.startsWith(`${ENV.SUPABASE_URL}/auth/v1/user`)) {
      return json({ id: String((init.headers && (init.headers.Authorization || init.headers.authorization)) || '').replace(/^Bearer /, '') });
    }
    // 겹친 요청이 서로 끼어들게 한 틈 쉰다
    await new Promise((r) => setImmediate(r));
    const res = db.route(u, method, init.body ? JSON.parse(init.body) : null);
    if (!res) throw new Error(`unexpected fetch ${method} ${u}`);
    return res;
  };
  const req = async (path, token, { method = 'GET', body } = {}) => {
    const pending = [];
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await worker.fetch(
      new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      ENV,
      { waitUntil: (p) => pending.push(p) },
    );
    await Promise.all(pending);
    return { status: res.status, body: JSON.parse(await res.text()) };
  };
  try {
    return await fn(req);
  } finally {
    globalThis.fetch = original;
  }
}

const payPaid = (req, token = OWNER, id = PAY, paid_on = '2026-12-08') =>
  req(`/orders/${ORDER}/payments/${id}`, token, { method: 'PATCH', body: { paid_on } });

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

test('팩토리 자기 수주 — 계약금 받은 날을 적으면 생산 중 · production_started · 생산 시작과 같은 기록 · 일지(by deposit)', async () => {
  const db = fakeDb();
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.status, 200, r.body.message);
    assert.equal(r.body.data.production_started, true);
    assert.equal(r.body.data.payment.paid_on, '2026-12-08');
    assert.ok(!('first_deposit' in r.body.data), '안쪽 표시는 응답에 싣지 않는다');
  });
  assert.equal(db.order().status, 'in_production');
  // 수주 기록 — 「생산 시작」 단추와 같은 한 줄 (계약금을 적은 사람)
  assert.equal(db.t.order_events.length, 1);
  assert.deepEqual(
    (({ kind, from_status, to_status, state, requested_by }) => ({ kind, from_status, to_status, state, requested_by }))(db.t.order_events[0]),
    { kind: 'status', from_status: 'confirmed', to_status: 'in_production', state: 'done', requested_by: OWNER },
  );
  // 프로젝트 일지 — 계약금이 들어왔습니다 + 계약금이 들어와 생산을 시작했습니다
  const types = db.t.project_events.map((e) => e.type);
  assert.deepEqual(types, ['payment_paid', 'order_status']);
  const started = db.t.project_events[1];
  assert.deepEqual(started.payload, { kind: 'status', by: 'deposit' });
  assert.equal(started.actor_user_id, OWNER);
  const k = eventKind(started);
  assert.equal(k.kind, 'order_started_deposit');
  assert.equal(EVENT_LABEL[k.kind], '계약금이 들어와 생산을 시작했습니다');
  // 단추로 시작한 줄은 예전 글 그대로
  assert.equal(eventKind({ ...started, payload: { kind: 'status' } }).kind, 'order_started');
});

test('팩토리 자기 수주 — 계약금 줄을 받은 날과 함께 새로 넣어도 옮긴다 (201)', async () => {
  const db = fakeDb({ payments: [] });
  await withDb(db, async (req) => {
    const r = await req(`/orders/${ORDER}/payments`, OWNER, { method: 'POST', body: { stage: 'deposit', amount: 600000, paid_on: '2026-12-08' } });
    assert.equal(r.status, 201, r.body.message);
    assert.equal(r.body.data.production_started, true);
  });
  assert.equal(db.order().status, 'in_production');
});

test('다담 공장(본사) 수주도 같다', async () => {
  const db = fakeDb({ company: HQ });
  db.t.company_members.push({ user_id: OWNER, company_id: HQ, role: 'owner', status: 'active' });
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.body.data.production_started, true);
  });
  assert.equal(db.order().status, 'in_production');
});

test('옮기지 않는 것 — 중도금 · 받기로 한 날만 · 계약금이 이미 들어온 수주 · 이미 받은 줄 날짜 고침', async () => {
  // 중도금
  let db = fakeDb({ payments: [{ id: PAY, order_id: ORDER, stage: 'interim', amount: 600000, due_on: '2026-12-08', paid_on: null }] });
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.status, 200);
    assert.ok(!('production_started' in r.body.data));
  });
  assert.equal(db.order().status, 'confirmed');
  // 받기로 한 날만 고침
  db = fakeDb();
  await withDb(db, async (req) => {
    const r = await req(`/orders/${ORDER}/payments/${PAY}`, OWNER, { method: 'PATCH', body: { due_on: '2026-12-09' } });
    assert.equal(r.status, 200);
    assert.ok(!('production_started' in r.body.data));
  });
  assert.equal(db.order().status, 'confirmed');
  // 계약금이 이미 들어온 수주 (생산 중 → 접수로 되돌린 수주 등) — 계약금 둘째 줄을 적어도 그대로
  db = fakeDb({
    payments: [
      { id: PAY, order_id: ORDER, stage: 'deposit', amount: 300000, due_on: null, paid_on: '2026-12-01' },
      { id: PAY2, order_id: ORDER, stage: 'deposit', amount: 300000, due_on: '2026-12-08', paid_on: null },
    ],
  });
  await withDb(db, async (req) => {
    const r = await payPaid(req, OWNER, PAY2);
    assert.equal(r.status, 200);
    assert.ok(!('production_started' in r.body.data));
  });
  assert.equal(db.order().status, 'confirmed');
  assert.equal(db.t.order_events.length, 0);
  // 이미 받은 줄의 받은 날 고치기
  db = fakeDb({ payments: [{ id: PAY, order_id: ORDER, stage: 'deposit', amount: 600000, due_on: null, paid_on: '2026-12-07' }] });
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.status, 200);
    assert.ok(!('production_started' in r.body.data));
  });
  assert.equal(db.order().status, 'confirmed');
});

test('영업 사원(Manager) 업체 수주 — 계약금이 들어와도 접수 그대로 (제작 의뢰 · 「제작 시작」 단추 길)', async () => {
  const db = fakeDb({ company: MANAGER });
  db.t.designs[0].user_id = M_OWNER;
  await withDb(db, async (req) => {
    const r = await payPaid(req, M_OWNER);
    assert.equal(r.status, 200, r.body.message);
    assert.ok(!('production_started' in r.body.data));
  });
  assert.equal(db.order().status, 'confirmed');
  assert.equal(db.t.order_events.length, 0);
  assert.equal(db.t.order_payments[0].paid_on, '2026-12-08', '계약금은 적혔다');
});

test('팩토리가 받은 제작 의뢰로 생긴 프로젝트의 수주 — 그대로 (제작 의뢰 길)', async () => {
  const db = fakeDb({ born: true });
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.status, 200);
    assert.ok(!('production_started' in r.body.data));
  });
  assert.equal(db.order().status, 'confirmed');
});

test('고객 승인 없는 확인서의 수주 — 그대로', async () => {
  for (const decision of [null, 'rejected']) {
    const db = fakeDb({ decision });
    await withDb(db, async (req) => {
      const r = await payPaid(req);
      assert.equal(r.status, 200);
      assert.ok(!('production_started' in r.body.data), String(decision));
    });
    assert.equal(db.order().status, 'confirmed', String(decision));
  }
  // 확인서가 아닌 문서
  const db = fakeDb();
  db.t.design_documents[0].doc_type = 'work_order';
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.ok(!('production_started' in r.body.data));
  });
  assert.equal(db.order().status, 'confirmed');
});

test('이미 생산 중 — 그대로, 기록 없음', async () => {
  const db = fakeDb({ status: 'in_production' });
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.status, 200);
    assert.ok(!('production_started' in r.body.data));
  });
  assert.equal(db.order().status, 'in_production');
  assert.equal(db.t.order_events.length, 0);
});

test('두 번 저장 — 같은 줄을 다시 보내도 · 두 계약금 줄을 겹쳐 적어도 한 번만 옮기고 오류 없음', async () => {
  // 같은 줄 두 번 (차례로)
  let db = fakeDb();
  await withDb(db, async (req) => {
    const a = await payPaid(req);
    const b = await payPaid(req);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(a.body.data.production_started, true);
    assert.ok(!('production_started' in b.body.data));
  });
  assert.equal(db.t.order_events.length, 1);
  // 두 계약금 줄을 겹쳐서 (둘 다 아직 안 받음이라 보고 들어온다)
  db = fakeDb({
    payments: [
      { id: PAY, order_id: ORDER, stage: 'deposit', amount: 300000, due_on: '2026-12-08', paid_on: null },
      { id: PAY2, order_id: ORDER, stage: 'deposit', amount: 300000, due_on: '2026-12-08', paid_on: null },
    ],
  });
  await withDb(db, async (req) => {
    const [a, b] = await Promise.all([payPaid(req, OWNER, PAY), payPaid(req, OWNER, PAY2)]);
    assert.equal(a.status, 200, a.body.message);
    assert.equal(b.status, 200, b.body.message);
    const started = [a, b].filter((r) => r.body.data.production_started === true).length;
    assert.equal(started, 1, '한 번만 옮겼다');
  });
  assert.equal(db.order().status, 'in_production');
  assert.equal(db.t.order_events.length, 1);
  assert.equal(db.t.project_events.filter((e) => e.type === 'order_status').length, 1);
});

test('생산 시작이 막혀도 계약금 저장은 성공으로 남는다 (기다리는 대표 승인 요청이 있는 수주)', async () => {
  const db = fakeDb();
  db.t.order_events.push({
    id: 'E0', company_id: AGENT, order_id: ORDER, kind: 'revive', from_status: 'cancelled', to_status: 'confirmed',
    state: 'pending', reason: '다시', requested_by: STAFF, created_at: '2026-12-08T00:00:00Z',
  });
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.status, 200, r.body.message);
    assert.ok(!('production_started' in r.body.data));
  });
  assert.equal(db.order().status, 'confirmed');
  assert.equal(db.t.order_payments[0].paid_on, '2026-12-08', '계약금 기록은 그대로');
});

// ── 프로젝트 기준 (2026-12-10 대표님 결정 r2) — 계약금이 들어오면 같은 프로젝트의 다른 품목 수주도 같이 생산으로 ──────────
const ORDER_B = 'b0000000-0000-4000-8000-000000000002';
const ORDER_C = 'b0000000-0000-4000-8000-000000000003';
const DOC_B = 'd0000000-0000-4000-8000-000000000002';
const DOC_C = 'd0000000-0000-4000-8000-000000000003';

/** 품목 둘 더 — 같은 프로젝트 · 같은 업체의 접수 수주 (각자 계약금 줄은 아직) */
function withSiblings(db, { company = AGENT } = {}) {
  db.t.designs.push(
    { id: 'dy', user_id: OWNER, company_id: company, project_id: PROJECT, title: '봉덕동 붙박이장' },
    { id: 'dx', user_id: OWNER, company_id: company, project_id: PROJECT, title: '봉덕동 신발장' },
  );
  db.t.design_documents.push(
    { id: DOC_B, design_id: 'dy', doc_type: 'customer_confirmation', decision: 'approved' },
    { id: DOC_C, design_id: 'dx', doc_type: 'customer_confirmation', decision: 'approved' },
  );
  const base = db.t.orders[0];
  db.t.orders.push(
    { ...base, id: ORDER_B, order_no: 'SO-20261208-BBBB', design_id: 'dy', document_id: DOC_B },
    { ...base, id: ORDER_C, order_no: 'SO-20261208-CCCC', design_id: 'dx', document_id: DOC_C },
  );
  db.t.order_payments.push(
    { id: 'e0000000-0000-4000-8000-0000000000b1', order_id: ORDER_B, stage: 'deposit', amount: 300000, due_on: '2026-12-08', paid_on: null },
    { id: 'e0000000-0000-4000-8000-0000000000c1', order_id: ORDER_C, stage: 'deposit', amount: 300000, due_on: '2026-12-08', paid_on: null },
  );
  return db;
}
const statusOf = (db, id) => db.t.orders.find((o) => o.id === id).status;

test('프로젝트 기준 — 한 품목에 계약금이 들어오면 같은 프로젝트의 다른 품목 수주도 생산 중 (생산 시작과 같은 기록 · 일지)', async () => {
  const db = withSiblings(fakeDb());
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.status, 200, r.body.message);
    assert.equal(r.body.data.production_started, true);
    assert.equal(r.body.data.production_started_others, 2);
  });
  assert.deepEqual([ORDER, ORDER_B, ORDER_C].map((id) => statusOf(db, id)), ['in_production', 'in_production', 'in_production']);
  // 수주마다 「생산 시작」 한 줄 · 일지 by deposit
  assert.deepEqual(db.t.order_events.map((e) => [e.order_id, e.from_status, e.to_status, e.state]).sort(), [
    [ORDER, 'confirmed', 'in_production', 'done'],
    [ORDER_B, 'confirmed', 'in_production', 'done'],
    [ORDER_C, 'confirmed', 'in_production', 'done'],
  ]);
  const started = db.t.project_events.filter((e) => e.type === 'order_status');
  assert.equal(started.length, 3);
  assert.ok(started.every((e) => e.payload && e.payload.by === 'deposit'));
  // 다른 품목의 계약금 줄은 그대로 (적지 않았다)
  assert.equal(db.t.order_payments.filter((p) => p.paid_on).length, 1);
});

test('프로젝트 기준 — 계약금을 적은 수주가 이미 생산 중이어도 같은 프로젝트의 접수 수주는 넘어간다', async () => {
  const db = withSiblings(fakeDb({ status: 'in_production' }));
  db.t.orders.find((o) => o.id === ORDER_B).status = 'confirmed';
  db.t.orders.find((o) => o.id === ORDER_C).status = 'delivered';
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.status, 200, r.body.message);
    assert.ok(!('production_started' in r.body.data));
    assert.equal(r.body.data.production_started_others, 1);
  });
  assert.deepEqual([ORDER, ORDER_B, ORDER_C].map((id) => statusOf(db, id)), ['in_production', 'in_production', 'delivered']);
});

test('프로젝트 기준 — 넘기지 않는 다른 수주: 사람이 「생산 중 → 접수」로 되돌린 것 · 취소 · 승인 없는 확인서 · 다른 업체 · 다른 프로젝트', async () => {
  const db = withSiblings(fakeDb());
  // B — 사람이 되돌렸다 (가장 최근 상태 바꾸기가 생산 중 → 접수)
  db.t.order_events.push(
    { id: 'E1', company_id: AGENT, order_id: ORDER_B, kind: 'status', from_status: 'confirmed', to_status: 'in_production', state: 'done', requested_by: OWNER, created_at: '2026-12-01T00:00:00Z' },
    { id: 'E2', company_id: AGENT, order_id: ORDER_B, kind: 'status', from_status: 'in_production', to_status: 'confirmed', reason: '도면 다시', state: 'done', requested_by: OWNER, created_at: '2026-12-02T00:00:00Z' },
  );
  // C — 고객 승인이 없는 확인서
  db.t.design_documents.find((d) => d.id === DOC_C).decision = null;
  // 취소 · 다른 업체 · 다른 프로젝트 수주
  const base = db.t.orders[0];
  db.t.orders.push(
    { ...base, id: 'b0000000-0000-4000-8000-000000000004', order_no: 'X4', design_id: 'dz', document_id: DOC, status: 'cancelled' },
    { ...base, id: 'b0000000-0000-4000-8000-000000000005', order_no: 'X5', design_id: 'dz', document_id: DOC, company_id: HQ },
    { ...base, id: 'b0000000-0000-4000-8000-000000000006', order_no: 'X6', design_id: 'dz', document_id: DOC, project_id: 'c0000000-0000-4000-8000-000000000009' },
  );
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.status, 200, r.body.message);
    assert.equal(r.body.data.production_started, true);
    assert.ok(!('production_started_others' in r.body.data));
  });
  assert.equal(statusOf(db, ORDER), 'in_production');
  assert.equal(statusOf(db, ORDER_B), 'confirmed', '되돌린 수주는 그대로');
  assert.equal(statusOf(db, ORDER_C), 'confirmed', '승인 없는 확인서는 그대로');
  for (const id of ['b0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000006'])
    assert.notEqual(statusOf(db, id), 'in_production', id);
});

test('프로젝트 기준 — 계약금을 적은 수주도 사람이 되돌린 것이면 그대로 (다른 품목은 넘어간다)', async () => {
  const db = withSiblings(fakeDb());
  db.t.order_events.push({ id: 'E3', company_id: AGENT, order_id: ORDER, kind: 'status', from_status: 'in_production', to_status: 'confirmed', reason: '다시', state: 'done', requested_by: OWNER, created_at: '2026-12-02T00:00:00Z' });
  await withDb(db, async (req) => {
    const r = await payPaid(req);
    assert.equal(r.status, 200, r.body.message);
    assert.ok(!('production_started' in r.body.data));
    assert.equal(r.body.data.production_started_others, 2);
  });
  assert.equal(statusOf(db, ORDER), 'confirmed');
});

test('프로젝트 기준 — 휴지통 · 보류 · 그만둔 프로젝트는 아무 수주도 넘기지 않는다 (계약금 기록은 그대로)', async () => {
  for (const patch of [{ trashed_at: '2026-12-07T00:00:00Z' }, { status: 'on_hold' }, { status: 'cancelled' }]) {
    const db = withSiblings(fakeDb());
    Object.assign(db.t.projects[0], patch);
    await withDb(db, async (req) => {
      const r = await payPaid(req);
      assert.equal(r.status, 200, r.body.message);
      assert.ok(!('production_started' in r.body.data), JSON.stringify(patch));
      assert.ok(!('production_started_others' in r.body.data), JSON.stringify(patch));
    });
    assert.deepEqual([ORDER, ORDER_B, ORDER_C].map((id) => statusOf(db, id)), ['confirmed', 'confirmed', 'confirmed'], JSON.stringify(patch));
    assert.equal(db.t.order_payments[0].paid_on, '2026-12-08');
  }
});

test('프로젝트 기준 — 영업 사원(Manager) 업체는 같은 프로젝트의 다른 품목도 그대로 (제작 의뢰 길)', async () => {
  const db = withSiblings(fakeDb({ company: MANAGER }), { company: MANAGER });
  for (const d of db.t.designs) d.user_id = M_OWNER;
  await withDb(db, async (req) => {
    const r = await payPaid(req, M_OWNER);
    assert.equal(r.status, 200, r.body.message);
    assert.ok(!('production_started' in r.body.data));
    assert.ok(!('production_started_others' in r.body.data));
  });
  assert.deepEqual([ORDER, ORDER_B, ORDER_C].map((id) => statusOf(db, id)), ['confirmed', 'confirmed', 'confirmed']);
});

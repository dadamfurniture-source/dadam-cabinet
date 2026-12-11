/**
 * 업체(회사) 단위 접근 · 보고.
 *
 * 이 워커는 service_role 로 읽어 RLS 가 걸리지 않는다 — 누가 어느 설계 · 수주를 보는지는 워커가 정한다.
 *   a. 설계 업체의 active 구성원 — 설계 · 견적 · 문서 · 수주(상태 · 계약금)는 누구나,
 *      원가 · 마진 · 수금 · 재작업 비용은 owner · manager 만
 *   b. 본사 설계를 만든 사람 (예전 규칙, 원가 · 수금 포함)
 *   c. 관리자는 본사 설계만 — 협력업체 설계는 못 본다
 * 본사 Slack · 경영 대시보드 · 생산 계획은 본사 일만 다룬다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { assertDesignAccess, clearHqCompanyCache, hqCompanyId, DbError } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { createOrderFromDocument, listOrders, listOwnHqOrders } from '../src/orders.js';
import { getDocumentForOwner, documentForViewer } from '../src/documents.js';
import { getSnapshot, getSnapshotForViewer, quoteForViewer } from '../src/snapshots.js';
import { createSchedules } from '../src/schedules.js';
import { getManagementSummary, hqByOrder, hqByDesign } from '../src/management/service.js';
import worker from '../src/worker.js';
import { HQ, PARTNER, companyRoute } from './fixtures/company.js';

const ENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 's', SLACK_WEBHOOK_URL: 'https://hooks.slack.test/x' };
const OTHER_PARTNER = 'f0000000-0000-4000-8000-0000000000cc';

const CREATOR = 'u-creator';
const ADMIN = 'u-admin';
const P_OWNER = 'u-p-owner';
const P_MANAGER = 'u-p-manager';
const P_STAFF = 'u-p-staff';
const P_REMOVED = 'u-p-removed';
const HQ_STAFF = 'u-hq-staff';
const STRANGER = 'u-stranger';
const OTHER_OWNER = 'u-other-owner';

const MEMBERS = [
  { user_id: P_OWNER, company_id: PARTNER, role: 'owner', status: 'active' },
  { user_id: P_MANAGER, company_id: PARTNER, role: 'manager', status: 'active' },
  { user_id: P_STAFF, company_id: PARTNER, role: 'staff', status: 'active' },
  { user_id: P_REMOVED, company_id: PARTNER, role: 'owner', status: 'removed' },
  { user_id: HQ_STAFF, company_id: HQ, role: 'staff', status: 'active' },
  { user_id: OTHER_OWNER, company_id: OTHER_PARTNER, role: 'owner', status: 'active' },
];

const DESIGNS = {
  'd-hq': { id: 'd-hq', user_id: CREATOR, company_id: HQ, project_id: null, title: '본사 설계' },
  'd-p': { id: 'd-p', user_id: P_STAFF, company_id: PARTNER, project_id: 'proj-1', title: '협력업체 설계' },
};

const json = (rows, status = 200) => ({ ok: status < 300, status, headers: { get: () => 'application/json' }, json: async () => rows, text: async () => JSON.stringify(rows) });

/** 가짜 PostgREST — 설계 · 구성원 · 관리자 + 부르는 쪽이 더하는 route */
function baseRoute({ hq = HQ, extra = () => null } = {}) {
  return (u, method, body) => {
    const company = companyRoute(u, { hq, members: MEMBERS });
    if (company) return company;
    if (u.includes('/admin_roles?')) return json(u.includes(`user_id=eq.${ADMIN}`) ? [{ role: 'admin' }] : []);
    const more = extra(u, method, body);
    if (more) return more;
    if (method === 'GET' && u.includes('/designs?id=eq.')) {
      const id = new URL(u).searchParams.get('id').replace(/^eq\./, '');
      return json(DESIGNS[id] ? [DESIGNS[id]] : []);
    }
    return null;
  };
}

async function withFetch(route, fn) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = decodeURIComponent(String(url));
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url: u, method, body });
    const res = route(u, method, body);
    if (!res) throw new Error(`unexpected fetch ${method} ${u}`);
    return res;
  };
  try {
    return await fn(calls);
  } finally {
    globalThis.fetch = original;
  }
}

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const allowed = (designId, userId, money) => assertDesignAccess(ENV, designId, { id: userId }, { money });
const forbidden = (designId, userId, money) => assert.rejects(allowed(designId, userId, money), (e) => e.statusCode === 403);

// ── 접근 규칙 ────────────────────────────────────────────────────

test('본사 설계를 만든 사람 — 구성원이 아니어도 원가 · 수금까지 (예전 규칙 그대로)', async () => {
  await withFetch(baseRoute(), async (calls) => {
    assert.equal((await allowed('d-hq', CREATOR, true)).id, 'd-hq');
    assert.equal((await allowed('d-hq', CREATOR, false)).id, 'd-hq');
    // 주인이면 구성원 · 관리자 표를 읽지 않는다
    assert.ok(!calls.some((c) => c.url.includes('/company_members?') || c.url.includes('/admin_roles?')));
  });
});

test('협력업체 구성원 — owner · manager 는 원가 · 수금까지, staff 는 원가 · 수금 없는 경로만', async () => {
  await withFetch(baseRoute(), async () => {
    assert.equal((await allowed('d-p', P_OWNER, true)).id, 'd-p');
    assert.equal((await allowed('d-p', P_MANAGER, true)).id, 'd-p');
    assert.equal((await allowed('d-p', P_STAFF, false)).id, 'd-p');
    await forbidden('d-p', P_STAFF, true);
  });
});

test('설계를 만든 staff 라도 협력업체 설계의 원가 · 수금은 못 본다 — 주인 규칙은 본사 설계만', async () => {
  // d-p 의 user_id 는 P_STAFF
  await withFetch(baseRoute(), async () => {
    await forbidden('d-p', P_STAFF, true);
  });
});

test('구성원에서 빠진(removed) 사람 · 다른 업체 구성원 · 모르는 사람은 403', async () => {
  await withFetch(baseRoute(), async (calls) => {
    await forbidden('d-p', P_REMOVED, false);
    await forbidden('d-p', OTHER_OWNER, false);
    await forbidden('d-p', STRANGER, false);
    await forbidden('d-hq', STRANGER, false);
    await forbidden('d-hq', P_OWNER, false);
    // 구성원은 active 만 읽는다
    assert.ok(calls.filter((c) => c.url.includes('/company_members?')).every((c) => c.url.includes('status=eq.active')));
  });
});

test('본사 구성원 — 본사 설계 전부, 원가 · 수금은 역할대로', async () => {
  await withFetch(baseRoute(), async () => {
    assert.equal((await allowed('d-hq', HQ_STAFF, false)).id, 'd-hq');
    await forbidden('d-hq', HQ_STAFF, true);
  });
});

test('관리자 — 본사 설계는 원가 · 수금까지, 협력업체 설계는 못 본다', async () => {
  await withFetch(baseRoute(), async () => {
    assert.equal((await allowed('d-hq', ADMIN, true)).id, 'd-hq');
    await forbidden('d-p', ADMIN, false);
    await forbidden('d-p', ADMIN, true);
  });
});

test('없는 설계는 404', async () => {
  await withFetch(baseRoute(), async () => {
    await assert.rejects(allowed('d-none', CREATOR, false), (e) => e.statusCode === 404);
  });
});

test('본사 행을 못 찾으면 던진다 — 대신할 값이 없다, 다음 호출은 다시 읽는다', async () => {
  await withFetch(baseRoute({ hq: null }), async () => {
    await assert.rejects(allowed('d-hq', CREATOR, false), (e) => e instanceof DbError && /본사/.test(e.message));
    await assert.rejects(hqCompanyId(ENV), DbError);
  });
  await withFetch(baseRoute(), async () => {
    assert.equal((await allowed('d-hq', CREATOR, false)).id, 'd-hq');
  });
});

test('본사 id 는 한 번만 읽는다 (격리 캐시)', async () => {
  await withFetch(baseRoute(), async (calls) => {
    await allowed('d-hq', CREATOR, false);
    await allowed('d-p', P_OWNER, true);
    await allowed('d-hq', ADMIN, true);
    assert.equal(calls.filter((c) => c.url.includes('/companies?')).length, 1);
    assert.ok(calls.find((c) => c.url.includes('/companies?')).url.includes('kind=eq.hq'));
  });
});

// ── 수주 ─────────────────────────────────────────────────────────

const approvedDoc = (designId) => ({
  id: 'DOC1', design_id: designId, snapshot_id: 'S1', doc_type: 'customer_confirmation', decision: 'approved', customer_name: '김고객',
  totals: { subtotal: 1000000, vat: 100000, total: 1100000 },
});

function orderCreateRoute(designId, { installs = [{ id: 'SC1', scheduled_at: '2026-12-20T10:00:00+09:00' }], scheduleTable = true, requests = [] } = {}) {
  return baseRoute({
    extra: (u, method, body) => {
      if (method === 'GET' && u.includes('/production_requests?')) return json(requests);
      if (method === 'GET' && u.includes('/design_documents?')) return json([approvedDoc(designId)]);
      if (method === 'GET' && u.includes('/orders?')) return json([]);
      // 계약을 만들 수 있는 프로젝트인가 (2026-12-09 — 휴지통 · 보류 · 그만둠이면 409). 기본은 진행 중
      if (method === 'GET' && u.includes('/projects?id=eq.')) return json([{ id: 'proj-1', company_id: PARTNER, status: 'active', trashed_at: null }]);
      // 설치일 먼저 (2026-12-08) — 기본은 설치 일정이 이미 있는 설계
      if (method === 'GET' && u.includes('/design_schedules?'))
        return scheduleTable ? json(installs) : json({ code: 'PGRST205', message: 'Could not find the table public.design_schedules' }, 404);
      if (method === 'POST' && u.endsWith('/design_schedules'))
        return json(body.map((r, i) => ({ id: `SC-new-${i}`, ...r })), 201);
      if (method === 'POST' && u.endsWith('/orders')) return json([{ id: 'O-new', received_amount: 0, ...body }], 201);
      return null;
    },
  });
}

test('수주 만들기 — 업체 · 프로젝트를 설계에서 그대로 옮긴다', async () => {
  await withFetch(orderCreateRoute('d-p'), async (calls) => {
    const { order } = await createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: P_OWNER } });
    const post = calls.find((c) => c.method === 'POST').body;
    assert.equal(post.company_id, PARTNER);
    assert.equal(post.project_id, 'proj-1');
    assert.equal(order.company_id, PARTNER);
    assert.equal(order.received_amount, 0, '대표는 수금액까지');
  });
  await withFetch(orderCreateRoute('d-hq'), async (calls) => {
    await createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: CREATOR } });
    const post = calls.find((c) => c.method === 'POST').body;
    assert.equal(post.company_id, HQ);
    assert.equal(post.project_id, null);
  });
});

test('수주 만들기 — staff 도 만든다 (상태는 보고, 계약금 · 수금액은 빠진다)', async () => {
  await withFetch(orderCreateRoute('d-p'), async (calls) => {
    const { order } = await createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: P_STAFF } });
    assert.equal(calls.filter((c) => c.method === 'POST' && c.url.endsWith('/orders')).length, 1);
    assert.equal(calls.find((c) => c.method === 'POST' && c.url.endsWith('/orders')).body.contract_amount, 1100000, '계약금은 저장한다');
    assert.equal(order.status, 'confirmed');
    assert.ok(!('contract_amount' in order));
    assert.ok(!('received_amount' in order));
  });
});

test('수주 만들기 — 협력업체 수주 응답에는 구분 · 거래처 칸이 없다 (본사 수주에는 있다)', async () => {
  await withFetch(orderCreateRoute('d-p'), async () => {
    const { order } = await createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: P_OWNER } });
    assert.ok(!('price_tier' in order));
    assert.equal(order.contract_amount, 1100000, '대표는 계약금을 본다');
  });
  await withFetch(orderCreateRoute('d-hq'), async () => {
    const { order } = await createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: CREATOR } });
    assert.equal(order.price_tier, 'customer');
  });
});

// ── 설치일 먼저 (2026-12-08 대표님 「설치일은 수주, 계약금 받기 전에 정해야함」 — 계약 만들 때 필수 · 모든 업체) ──

const AT = '2026-12-20T10:00:00+09:00';
const orderPosts = (calls) => calls.filter((c) => c.method === 'POST' && c.url.endsWith('/orders'));
const schedulePosts = (calls) => calls.filter((c) => c.method === 'POST' && c.url.endsWith('/design_schedules'));

test('설치일 먼저 — 설치 일정이 없고 설치일도 안 보냈으면 409 install_date_required, 수주를 넣지 않는다', async () => {
  await withFetch(orderCreateRoute('d-p', { installs: [] }), async (calls) => {
    await assert.rejects(
      createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: P_OWNER } }),
      (e) => e.statusCode === 409 && e.code === 'install_date_required'
    );
    assert.equal(orderPosts(calls).length, 0);
    assert.equal(schedulePosts(calls).length, 0);
  });
});

test('설치일 먼저 — 그 설계로 낸 제작 의뢰에 설치일이 있으면 409 details.install_date 로 실어 준다 (창에 미리 채움)', async () => {
  await withFetch(orderCreateRoute('d-p', { installs: [], requests: [{ wanted_done_date: '2027-01-20' }] }), async (calls) => {
    await assert.rejects(
      createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: P_OWNER } }),
      (e) => e.code === 'install_date_required' && e.details && e.details.install_date === '2027-01-20'
    );
    const q = calls.find((c) => c.url.includes('/production_requests?')).url;
    assert.ok(q.includes('design_id.eq.d-p') && q.includes('status=neq.cancelled'), q);
  });
});

test('설치일 먼저 — 설치일을 같이 보내면 설치 일정부터 넣고 수주를 만든다 (돌려주는 install = 그 일정)', async () => {
  await withFetch(orderCreateRoute('d-p', { installs: [] }), async (calls) => {
    const { order, install } = await createOrderFromDocument(ENV, {
      documentId: 'DOC1', user: { id: P_OWNER }, installAt: AT, installNotes: '  엘리베이터 있음 ',
    });
    const posts = calls.filter((c) => c.method === 'POST' && /\/(design_schedules|orders)$/.test(c.url)).map((c) => c.url.split('/').pop());
    assert.deepEqual(posts, ['design_schedules', 'orders'], '일정이 먼저');
    const row = schedulePosts(calls)[0].body[0];
    assert.equal(row.type, 'installation');
    assert.equal(row.design_id, 'd-p');
    assert.equal(row.notes, '엘리베이터 있음');
    assert.equal(install.id, 'SC-new-0');
    assert.equal(order.status, 'confirmed');
  });
});

test('설치일 먼저 — 설치 일정이 이미 있으면 묻지 않고 일정도 더 넣지 않는다 (보낸 설치일은 쓰지 않는다)', async () => {
  await withFetch(orderCreateRoute('d-p'), async (calls) => {
    const { install } = await createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: P_OWNER }, installAt: AT });
    assert.equal(install, null);
    assert.equal(schedulePosts(calls).length, 0);
    assert.equal(orderPosts(calls).length, 1);
  });
});

test('설치일 먼저 — 설치일은 대표 · 실장만 정한다: 직원이 설치일을 보내면 403 not_manager, 수주 · 일정 모두 넣지 않는다', async () => {
  await withFetch(orderCreateRoute('d-p', { installs: [] }), async (calls) => {
    await assert.rejects(
      createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: P_STAFF }, installAt: AT }),
      (e) => e.statusCode === 403 && e.code === 'not_manager'
    );
    assert.equal(orderPosts(calls).length, 0);
    assert.equal(schedulePosts(calls).length, 0);
  });
});

test('설치일 먼저 — 설치일 모양이 틀리면 422, 수주를 넣지 않는다', async () => {
  await withFetch(orderCreateRoute('d-p', { installs: [] }), async (calls) => {
    await assert.rejects(
      createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: P_OWNER }, installAt: '다음 주' }),
      (e) => e.statusCode === 422
    );
    assert.equal(orderPosts(calls).length, 0);
  });
});

test('설치일 먼저 — 일정 표가 없는 옛 DB 면 묻지 않는다 (예전 그대로 수주)', async () => {
  await withFetch(orderCreateRoute('d-p', { scheduleTable: false }), async (calls) => {
    await createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: P_OWNER } });
    assert.equal(orderPosts(calls).length, 1);
  });
});

test('설치일 먼저 — 같은 문서의 수주가 이미 있으면 설치일 없이도 그 수주를 돌려준다', async () => {
  const route = baseRoute({
    extra: (u, method) => {
      if (method === 'GET' && u.includes('/design_documents?')) return json([approvedDoc('d-p')]);
      if (method === 'GET' && u.includes('/orders?')) return json([{ id: 'O-old', status: 'confirmed', company_id: PARTNER }]);
      return null;
    },
  });
  await withFetch(route, async (calls) => {
    const { order, reused } = await createOrderFromDocument(ENV, { documentId: 'DOC1', user: { id: P_OWNER } });
    assert.equal(reused, true);
    assert.equal(order.id, 'O-old');
    assert.ok(!calls.some((c) => c.url.includes('/design_schedules')));
  });
});

/** 수주 목록 가짜 — 내가 만든 본사 설계 · 수주 질의를 기록한다. 수주 줄은 rows 그대로 */
function orderListRoute(ownHqDesigns = [], rows = [{ id: 'O1' }]) {
  return baseRoute({
    extra: (u, method) => {
      if (method === 'GET' && u.includes('/designs?select=id')) return json(ownHqDesigns.map((id) => ({ id })));
      if (method === 'GET' && u.includes('/orders?')) return json(rows);
      return null;
    },
  });
}
const orderQueries = (calls) => calls.filter((c) => c.url.includes('/orders?')).map((c) => new URL(c.url).searchParams);
const row = (id, companyId, designId) => ({ id, company_id: companyId, design_id: designId, contract_amount: 1100000, received_amount: 500000, status: 'confirmed' });

test('수주 목록 — 협력업체 owner 는 그 업체 수주 전부 + 내가 만든 본사 설계 수주, 수금액까지', async () => {
  await withFetch(orderListRoute(['d-mine'], [row('O1', PARTNER, 'd-p'), row('O2', HQ, 'd-mine')]), async (calls) => {
    const items = await listOrders(ENV, { user: { id: P_OWNER } });
    const [q] = orderQueries(calls);
    assert.equal(q.get('or'), `(company_id.in.(${PARTNER}),design_id.in.(d-mine))`);
    const designs = calls.find((c) => c.url.includes('/designs?select=id')).url;
    assert.ok(designs.includes(`user_id=eq.${P_OWNER}`) && designs.includes(`company_id=eq.${HQ}`));
    // 업체 칸은 줄마다 권한을 보는 데만 읽고 응답에서는 뺀다 — 응답 칸은 예전 그대로 (+ 구분)
    assert.equal(q.get('select'), 'id,order_no,design_id,project_id,document_id,snapshot_id,customer_name,contract_amount,vat_included,received_amount,status,ordered_at,delivered_at,completed_at,note,created_at,company_id,price_tier');
    assert.equal(q.get('order'), 'ordered_at.desc');
    assert.equal(q.get('limit'), '200');
    assert.deepEqual(items.map((o) => [o.id, o.received_amount, 'company_id' in o]), [['O1', 500000, false], ['O2', 500000, false]]);
  });
});

test('수주 목록 — staff 는 업체 수주 목록 · 상태만 (계약금 · 수금액은 빠진다)', async () => {
  await withFetch(orderListRoute([], [row('O1', PARTNER, 'd-p')]), async (calls) => {
    const items = await listOrders(ENV, { user: { id: P_STAFF } });
    assert.equal(orderQueries(calls)[0].get('or'), `(company_id.in.(${PARTNER}))`);
    assert.equal(items[0].status, 'confirmed');
    assert.ok(!('contract_amount' in items[0]));
    assert.ok(!('received_amount' in items[0]));
  });
});

test('수주 목록 — 본사 staff 는 본사 수주 전부, 계약금 · 수금액은 내가 만든 설계 줄만', async () => {
  await withFetch(orderListRoute(['d-own'], [row('O1', HQ, 'd-hq'), row('O2', HQ, 'd-own')]), async (calls) => {
    const items = await listOrders(ENV, { user: { id: HQ_STAFF } });
    assert.equal(orderQueries(calls)[0].get('or'), `(company_id.in.(${HQ}))`);
    assert.deepEqual(items.map((o) => [o.id, o.contract_amount, o.received_amount]), [['O1', undefined, undefined], ['O2', 1100000, 500000]]);
  });
});

test('수주 목록 — 협력업체 수주 줄에는 구분 · 거래처 칸이 없다, 본사 수주 줄에는 있다', async () => {
  const tiered = (id, companyId, designId) => ({ ...row(id, companyId, designId), price_tier: 'partner' });
  await withFetch(orderListRoute(['d-mine'], [tiered('O1', PARTNER, 'd-p'), tiered('O2', HQ, 'd-mine')]), async () => {
    const items = await listOrders(ENV, { user: { id: P_OWNER } });
    assert.deepEqual(items.map((o) => [o.id, o.price_tier]), [['O1', undefined], ['O2', 'partner']]);
    assert.ok(!('price_tier' in items[0]));
  });
  await withFetch(orderListRoute([], [tiered('O1', PARTNER, 'd-p')]), async () => {
    const items = await listOrders(ENV, { user: { id: P_MANAGER }, designId: 'd-p' });
    assert.ok(!('price_tier' in items[0]), '설계를 골라도 같다');
  });
});

test('수주 목록 — 관리자는 본사 수주 전부 (설계 주인 질의 없이)', async () => {
  await withFetch(orderListRoute([], [row('O1', HQ, 'd-hq')]), async (calls) => {
    const items = await listOrders(ENV, { user: { id: ADMIN } });
    const [q] = orderQueries(calls);
    assert.equal(q.get('or'), `(company_id.in.(${HQ}))`);
    assert.ok(!calls.some((c) => c.url.includes('/designs?select=id')));
    assert.equal(items[0].received_amount, 500000);
  });
});

test('수주 목록 — 구성원 · 관리자가 아니면 내가 만든 본사 설계의 수주만 (예전과 같다)', async () => {
  await withFetch(orderListRoute(['d-hq'], [row('O1', HQ, 'd-hq')]), async (calls) => {
    const items = await listOrders(ENV, { user: { id: CREATOR } });
    const [q] = orderQueries(calls);
    assert.equal(q.get('or'), '(design_id.in.(d-hq))');
    assert.equal(items[0].received_amount, 500000);
  });
  await withFetch(orderListRoute([]), async (calls) => {
    assert.deepEqual(await listOrders(ENV, { user: { id: STRANGER } }), []);
    assert.equal(orderQueries(calls).length, 0);
  });
});

test('수주 목록 — 설계를 고르면 그 설계의 권한으로, staff 는 계약금 · 수금액이 빠진다', async () => {
  await withFetch(orderListRoute([], [row('O1', PARTNER, 'd-p')]), async (calls) => {
    const forManager = await listOrders(ENV, { user: { id: P_MANAGER }, designId: 'd-p' });
    assert.equal(orderQueries(calls)[0].get('design_id'), 'eq.d-p');
    assert.equal(forManager[0].received_amount, 500000);
    assert.equal(forManager[0].contract_amount, 1100000);
    const forStaff = await listOrders(ENV, { user: { id: P_STAFF }, designId: 'd-p' });
    assert.ok(!('received_amount' in forStaff[0]));
    assert.ok(!('contract_amount' in forStaff[0]));
    await assert.rejects(listOrders(ENV, { user: { id: OTHER_OWNER }, designId: 'd-p' }), (e) => e.statusCode === 403);
  });
});

test('생산 계획 입력 — 내가 만든 본사 설계의 본사 수주만 (본사 Slack 으로 나간다)', async () => {
  await withFetch(orderListRoute(['d-hq']), async (calls) => {
    await listOwnHqOrders(ENV, { user: { id: ADMIN } });
    const [q] = orderQueries(calls);
    assert.equal(q.get('company_id'), `eq.${HQ}`);
    assert.equal(q.get('design_id'), 'in.(d-hq)');
    const designs = calls.find((c) => c.url.includes('/designs?select=id')).url;
    assert.ok(designs.includes(`user_id=eq.${ADMIN}`) && designs.includes(`company_id=eq.${HQ}`));
  });
  await withFetch(orderListRoute([]), async (calls) => {
    assert.deepEqual(await listOwnHqOrders(ENV, { user: { id: P_OWNER } }), []);
    assert.equal(orderQueries(calls).length, 0);
  });
});

/** 수주 상세 · 고치기 가짜 — 협력업체 설계의 수주 하나 + 원가 · 견적 · 재작업 · 문항 · 수금 */
function orderDetailRoute() {
  return baseRoute({
    extra: (u, method, body) => {
      if (method === 'GET' && u.includes('/orders?id=eq.')) return json([{ id: 'O1', order_no: 'SO-1', design_id: 'd-p', company_id: PARTNER, snapshot_id: 'S1', contract_amount: 1100000, received_amount: 500000, status: 'confirmed' }]);
      if (method === 'PATCH' && u.includes('/orders?')) return json([{ id: 'O1', design_id: 'd-p', company_id: PARTNER, contract_amount: 1100000, received_amount: 500000, ...body }]);
      // 상태가 바뀌면 기록 한 줄 (src/order-events.js) — 기다리는 요청은 없다
      if (method === 'GET' && u.includes('/order_events?')) return json([]);
      if (method === 'POST' && u.endsWith('/order_events')) return json([{ id: 'E1', ...body }], 201);
      if (u.includes('/order_costs?')) return json([{ id: 'C1', category: 'material', amount: 300000 }]);
      if (u.includes('/design_snapshots?')) return json([{ rev: 1, quote_payload: { total: 1100000, items: [] } }]);
      if (u.includes('/rework_logs?')) return json([{ id: 'R1', kind: 'as', cause: 'install', cost: 20000 }]);
      if (u.includes('/install_feedback?')) return json([]);
      if (u.includes('/order_payments?')) return json([{ id: 'P1', stage: 'deposit', amount: 500000 }]);
      // 수금 줄의 온라인 결제 (DB 0025) — 없음
      if (u.includes('/payment_transactions?')) return json([]);
      return null;
    },
  });
}

test('GET /orders/:id — staff 는 수주 기본 정보 · 상태만 (계약금 · 원가 · 마진 · 수금 · 재작업 비용 없음), 실장은 전부', async () => {
  const staff = await callWorker('/orders/O1', P_STAFF, orderDetailRoute());
  assert.equal(staff.status, 200, staff.text);
  const s = JSON.parse(staff.text).data;
  assert.equal(s.order.status, 'confirmed');
  assert.ok(!('contract_amount' in s.order));
  assert.ok(!('received_amount' in s.order));
  for (const k of ['costs', 'margin', 'payments', 'money']) assert.ok(!(k in s), `${k} 없음`);
  assert.deepEqual(s.reworks, [{ id: 'R1', kind: 'as', cause: 'install' }]);
  assert.ok(!staff.calls.some((c) => c.url.includes('/order_costs?') || c.url.includes('/order_payments?')), '원가 · 수금 표를 읽지도 않는다');

  const manager = await callWorker('/orders/O1', P_MANAGER, orderDetailRoute());
  const m = JSON.parse(manager.text).data;
  assert.equal(m.order.received_amount, 500000);
  assert.equal(m.costs.length, 1);
  assert.equal(m.margin.cost_total, 300000);
  assert.equal(m.payments.length, 1);
  assert.equal(m.reworks[0].cost, 20000);
  assert.ok(!('money' in m));
});

test('PATCH /orders/:id — staff 는 상태는 고치고 수금액은 403, 응답에 수금액 없음', async () => {
  const ok = await callWorker('/orders/O1', P_STAFF, orderDetailRoute(), { method: 'PATCH', body: { status: 'in_production' } });
  assert.equal(ok.status, 200, ok.text);
  const data = JSON.parse(ok.text).data;
  assert.equal(data.status, 'in_production');
  assert.ok(!('received_amount' in data));
  const denied = await callWorker('/orders/O1', P_STAFF, orderDetailRoute(), { method: 'PATCH', body: { received_amount: 600000 } });
  assert.equal(denied.status, 403);
  assert.ok(!denied.calls.some((c) => c.method === 'PATCH'));
  const owner = await callWorker('/orders/O1', P_OWNER, orderDetailRoute(), { method: 'PATCH', body: { received_amount: 600000 } });
  assert.equal(owner.status, 200);
  assert.equal(JSON.parse(owner.text).data.received_amount, 600000);
});

/** 구분 · 거래처 칸이 있는 수주 하나 — designId 의 업체 수주 */
function tieredOrderRoute(designId, companyId) {
  const inner = orderDetailRoute();
  const order = { id: 'O1', order_no: 'SO-1', design_id: designId, company_id: companyId, snapshot_id: 'S1', contract_amount: 1100000, received_amount: 500000, status: 'confirmed', price_tier: 'partner', partner_id: null };
  return (u, method, body) => {
    if (method === 'GET' && u.includes('/orders?id=eq.')) return json([order]);
    if (method === 'PATCH' && u.includes('/orders?')) return json([{ ...order, ...body }]);
    if (method === 'GET' && u.includes('/counterparties?')) return json([]);
    return inner(u, method, body);
  };
}

test('협력업체 수주 — 구분 · 거래처는 응답에 없고, 적으려 하면 422 (다른 칸도 쓰지 않는다)', async () => {
  for (const who of [P_OWNER, P_MANAGER, P_STAFF]) {
    const got = await callWorker('/orders/O1', who, tieredOrderRoute('d-p', PARTNER));
    assert.equal(got.status, 200, got.text);
    const o = JSON.parse(got.text).data.order;
    assert.ok(!('price_tier' in o) && !('partner_id' in o), who);
    for (const body of [{ price_tier: 'customer' }, { price_tier: null }, { partner_id: null }, { partner_id: '11111111-1111-4111-8111-111111111111', note: '메모' }]) {
      const r = await callWorker('/orders/O1', who, tieredOrderRoute('d-p', PARTNER), { method: 'PATCH', body });
      assert.equal(r.status, 422, `${who} ${JSON.stringify(body)}`);
      assert.match(JSON.parse(r.text).message, /팩토리 수주에는 구분/);
      assert.ok(!r.calls.some((c) => c.method !== 'GET' && !c.url.includes('/auth/')), '아무것도 쓰지 않는다');
    }
    // 다른 칸은 예전처럼
    const note = await callWorker('/orders/O1', who, tieredOrderRoute('d-p', PARTNER), { method: 'PATCH', body: { note: '메모' } });
    assert.equal(note.status, 200, note.text);
    assert.ok(!('price_tier' in JSON.parse(note.text).data));
  }
  // 본사 수주는 예전 그대로 — 칸이 있고 고친다
  const hq = await callWorker('/orders/O1', CREATOR, tieredOrderRoute('d-hq', HQ));
  assert.equal(JSON.parse(hq.text).data.order.price_tier, 'partner');
  const patched = await callWorker('/orders/O1', CREATOR, tieredOrderRoute('d-hq', HQ), { method: 'PATCH', body: { price_tier: 'customer' } });
  assert.equal(patched.status, 200, patched.text);
  assert.equal(JSON.parse(patched.text).data.price_tier, 'customer');
});

test('원가 · 수금 · 재작업 비용을 바꾸는 경로는 staff 403', async () => {
  for (const [method, path, body] of [
    ['POST', '/orders/O1/costs', { category: 'material', amount: 1000 }],
    ['DELETE', '/orders/O1/costs/C1', undefined],
    ['POST', '/orders/O1/payments', { stage: 'deposit', amount: 1000, due_on: '2026-11-01' }],
    ['POST', '/orders/O1/reworks', { kind: 'as', cause: 'install' }],
  ]) {
    const r = await callWorker(path, P_STAFF, orderDetailRoute(), { method, body });
    assert.equal(r.status, 403, `${method} ${path}`);
    assert.ok(!r.calls.some((c) => c.method !== 'GET' && !c.url.includes('/auth/')), `${method} ${path} 쓰기 없음`);
  }
});

// ── 견적 · 문서 ──────────────────────────────────────────────────

const FULL_QUOTE = {
  method: 'sheet', items: [{ name: '싱크대', amount: 1000000 }], subtotal: 1000000, vat: 100000, total: 1100000, margin_rate: 0.2,
  partner: { items: [], subtotal: 900000, vat: 90000, total: 990000, margin_rate: 0.1 },
  cost: { total: 800000, margin_amount: 200000, fixed_recovery: 50000 },
  settings_missing: false,
  settings_used: { standards: {}, crew: {}, costs: { assemblerDay: 200000 }, quote: { marginRate: 0.2 } },
};

test('quoteForViewer — 원가 · 수금 권한이 없으면 원가 내역 · 마진율 · 동결 설정만 뺀다 (고객 금액은 그대로)', () => {
  assert.equal(quoteForViewer(FULL_QUOTE, true), FULL_QUOTE);
  const q = quoteForViewer(FULL_QUOTE, false);
  assert.deepEqual(Object.keys(q).sort(), ['items', 'method', 'partner', 'settings_missing', 'subtotal', 'total', 'vat']);
  assert.deepEqual(q.partner, { items: [], subtotal: 900000, vat: 90000, total: 990000 });
  assert.equal(FULL_QUOTE.cost.total, 800000, '원본은 그대로');
  assert.equal(quoteForViewer(null, false), null);
  // 본사 견적이 아니면 거래처 금액이 null — 그대로 둔다
  assert.equal(quoteForViewer({ ...FULL_QUOTE, partner: null }, false).partner, null);
  // 옛 스냅샷의 legacy 합계는 손대지 않는다
  assert.deepEqual(quoteForViewer({ total: 1, legacy: { method: 'per_meter', total: 2 } }, false).legacy, { method: 'per_meter', total: 2 });
});

function docRoute(designId, docType) {
  return baseRoute({
    extra: (u) => {
      if (u.includes('/design_documents?')) {
        return json([{ id: 'DOC1', design_id: designId, snapshot_id: 'S1', doc_type: docType, totals: { total: 1100000 }, render_payload: { quote: FULL_QUOTE, price_tier: 'customer' } }]);
      }
      if (u.includes('/design_snapshots?')) return json([{ id: 'S1', design_id: designId, rev: 1, content_hash: 'h', quote_payload: FULL_QUOTE }]);
      return null;
    },
  });
}

test('스냅샷 · 문서 — staff 도 읽는다 (견적 · totals 는 그대로, 원가 · 마진만 빠진다)', async () => {
  await withFetch(docRoute('d-p', 'customer_confirmation'), async () => {
    const forStaff = await getDocumentForOwner(ENV, { documentId: 'DOC1', user: { id: P_STAFF } });
    assert.equal(forStaff.money, false);
    const view = documentForViewer(forStaff.doc, forStaff.money);
    assert.equal(view.totals.total, 1100000);
    assert.equal(view.render_payload.quote.total, 1100000);
    assert.ok(!('cost' in view.render_payload.quote));
    assert.equal(view.render_payload.price_tier, 'customer');
    const forManager = await getDocumentForOwner(ENV, { documentId: 'DOC1', user: { id: P_MANAGER } });
    assert.equal(forManager.money, true);
    assert.equal(documentForViewer(forManager.doc, true).render_payload.quote.cost.total, 800000);

    const snap = await getSnapshotForViewer(ENV, { snapshotId: 'S1', user: { id: P_STAFF } });
    assert.equal(snap.quote_payload.total, 1100000);
    assert.ok(!('cost' in snap.quote_payload));
    // 서버 안(문서 발행)에서 쓰는 getSnapshot 은 그대로 — 발행된 문서에 견적 전체가 동결된다
    assert.equal((await getSnapshot(ENV, { snapshotId: 'S1', user: { id: P_STAFF } })).quote_payload.cost.total, 800000);
    await assert.rejects(getSnapshot(ENV, { snapshotId: 'S1', user: { id: OTHER_OWNER } }), (e) => e.statusCode === 403);
  });
});

/**
 * worker.fetch 로 — JWT 확인(/auth/v1/user)은 토큰 이름을 사용자 id 로 돌려준다.
 * 응답 뒤 일(waitUntil)까지 기다린 다음 호출 기록을 돌려준다.
 */
async function callWorker(path, token, route, { method = 'GET', body } = {}) {
  const auth = (u, m, b) => (u.startsWith(`${ENV.SUPABASE_URL}/auth/v1/user`) ? json({ id: token }) : route(u, m, b));
  return withFetch(auth, async (calls) => {
    const pending = [];
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await worker.fetch(
      new Request(`https://api.test${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      ENV,
      { waitUntil: (p) => pending.push(p) },
    );
    await Promise.all(pending);
    return { status: res.status, text: await res.text(), calls };
  });
}

test('GET /documents/:id/print — staff 도 확인서를 인쇄한다, 관리자는 협력업체 문서 403 (예전 관리자 우회 없음)', async () => {
  const staff = await callWorker('/documents/DOC1/print', P_STAFF, docRoute('d-p', 'customer_confirmation'));
  assert.equal(staff.status, 200, staff.text);
  const partner = await callWorker('/documents/DOC1/print', ADMIN, docRoute('d-p', 'work_order'));
  assert.equal(partner.status, 403);
});

test('GET /documents/:id — staff 도 200, 견적의 원가 · 마진만 빠진다', async () => {
  const r = await callWorker('/documents/DOC1', P_STAFF, docRoute('d-p', 'customer_confirmation'));
  assert.equal(r.status, 200, r.text);
  const quote = JSON.parse(r.text).data.render_payload.quote;
  assert.equal(quote.total, 1100000);
  assert.ok(!('cost' in quote) && !('margin_rate' in quote));
  const ok = await callWorker('/documents/DOC1', P_MANAGER, docRoute('d-p', 'customer_confirmation'));
  assert.equal(JSON.parse(ok.text).data.render_payload.quote.cost.total, 800000);
});

test('GET /snapshots/:id — staff 도 200, 견적의 원가 · 마진만 빠진다', async () => {
  const r = await callWorker('/snapshots/S1', P_STAFF, docRoute('d-p', 'customer_confirmation'));
  assert.equal(r.status, 200, r.text);
  const q = JSON.parse(r.text).data.quote_payload;
  assert.equal(q.total, 1100000);
  assert.ok(!('cost' in q));
  const owner = await callWorker('/snapshots/S1', P_OWNER, docRoute('d-p', 'customer_confirmation'));
  assert.equal(JSON.parse(owner.text).data.quote_payload.cost.total, 800000);
});

// ── 본사 Slack ───────────────────────────────────────────────────

function scheduleRoute() {
  return baseRoute({
    extra: (u, method, body) => {
      if (u === ENV.SLACK_WEBHOOK_URL) return { ok: true, status: 200, headers: { get: () => 'text/plain' }, text: async () => 'ok', json: async () => ({}) };
      if (method === 'POST' && u.endsWith('/design_schedules')) return json(body.map((r, i) => ({ id: `SC${i}`, ...r })), 201);
      if (method === 'POST' && u.endsWith('/slack_notifications')) return json([{ id: 'N1', ...body }], 201);
      if (method === 'PATCH' && u.includes('/slack_notifications?')) return json([{ id: 'N1' }]);
      if (method === 'GET' && u.includes('/design_snapshots?')) return json([{ design_title: '주방', quote_payload: { total: 1100000 } }]);
      if (method === 'GET' && u.includes('/design_documents?')) return json([]);
      return null;
    },
  });
}
const ITEMS = [{ type: 'measurement', scheduled_at: '2026-11-03T01:00:00Z' }];

test('일정 등록 — 협력업체 설계면 일정만 넣고 본사 Slack 은 보내지 않는다 (알림 기록도 없음)', async () => {
  await withFetch(scheduleRoute(), async (calls) => {
    const out = await createSchedules(ENV, null, { designId: 'd-p', user: { id: P_OWNER }, body: { items: ITEMS } });
    assert.equal(out.schedules.length, 1);
    assert.equal(out.slack, null);
    assert.ok(calls.some((c) => c.method === 'POST' && c.url.endsWith('/design_schedules')));
    assert.ok(!calls.some((c) => c.url.includes('slack_notifications')));
    assert.ok(!calls.some((c) => c.url === ENV.SLACK_WEBHOOK_URL));
  });
});

test('일정 등록 — 대표 · 실장만 (2026-11-10): 직원은 자기가 만든 설계여도 403 not_manager, 아무것도 쓰지 않는다', async () => {
  await withFetch(scheduleRoute(), async (calls) => {
    await assert.rejects(
      createSchedules(ENV, null, { designId: 'd-p', user: { id: P_STAFF }, body: { items: ITEMS } }),
      (e) => e.statusCode === 403 && e.code === 'not_manager',
    );
    assert.ok(!calls.some((c) => c.method === 'POST'));
    const out = await createSchedules(ENV, null, { designId: 'd-p', user: { id: P_MANAGER }, body: { items: ITEMS } });
    assert.equal(out.schedules.length, 1);
  });
});

test('일정 등록 — 본사 설계면 예전처럼 알림 기록 + 본사 Slack', async () => {
  await withFetch(scheduleRoute(), async (calls) => {
    const out = await createSchedules(ENV, null, { designId: 'd-hq', user: { id: CREATOR }, body: { items: ITEMS } });
    assert.equal(out.slack.status, 'pending');
    assert.ok(calls.some((c) => c.method === 'POST' && c.url.endsWith('/slack_notifications')));
    assert.equal(calls.filter((c) => c.url === ENV.SLACK_WEBHOOK_URL).length, 1);
  });
});

/** 생산 계획까지 도는 경로 — 나머지 표는 비어 있고, 쓰기는 받은 그대로 돌려준다 */
function planRoute(designId) {
  const inner = orderCreateRoute(designId);
  return (u, method, body) => {
    if (u === ENV.SLACK_WEBHOOK_URL) return { ok: true, status: 200, headers: { get: () => 'text/plain' }, text: async () => 'ok', json: async () => ({}) };
    const hit = inner(u, method, body);
    if (hit) return hit;
    if (!u.includes('/rest/v1/')) return null;
    if (method === 'POST') return json([{ id: 'X1', ...(Array.isArray(body) ? body[0] : body) }], 201);
    return json([]);
  };
}
const slackPosts = (calls) => calls.filter((c) => c.url === ENV.SLACK_WEBHOOK_URL);
const proposals = (calls) => calls.filter((c) => c.method === 'POST' && c.url.endsWith('/production_proposals'));

test('새 수주 → 생산 계획 제안(본사 Slack)은 본사 수주일 때만 — 협력업체 수주면 고객 이름이 본사 Slack 으로 가지 않는다', async () => {
  const partner = await callWorker('/documents/DOC1/order', P_OWNER, planRoute('d-p'), { method: 'POST' });
  assert.equal(partner.status, 201, partner.text);
  assert.equal(slackPosts(partner.calls).length, 0);
  assert.equal(proposals(partner.calls).length, 0);

  const hq = await callWorker('/documents/DOC1/order', CREATOR, planRoute('d-hq'), { method: 'POST' });
  assert.equal(hq.status, 201, hq.text);
  assert.equal(proposals(hq.calls).length, 1);
  assert.equal(slackPosts(hq.calls).length, 1);
});

test('설치 일정 등록 → 다시 계획하기도 본사 설계일 때만', async () => {
  const items = [{ type: 'installation', scheduled_at: '2026-11-10T01:00:00Z' }];
  const route = (u, method, body) => scheduleRoute()(u, method, body) || planRoute('d-hq')(u, method, body);
  const partner = await callWorker('/designs/d-p/schedules', P_MANAGER, route, { method: 'POST', body: { items } });
  assert.equal(partner.status, 201, partner.text);
  assert.equal(slackPosts(partner.calls).length, 0, '일정 알림도 계획 제안도 없다');
  assert.equal(proposals(partner.calls).length, 0);

  const hq = await callWorker('/designs/d-hq/schedules', CREATOR, route, { method: 'POST', body: { items } });
  assert.equal(hq.status, 201, hq.text);
  assert.equal(proposals(hq.calls).length, 1);
  assert.equal(slackPosts(hq.calls).length, 2, '일정 알림 + 계획 제안');
});

// ── 경영 대시보드 ────────────────────────────────────────────────

test('본사 거르기 도우미 — 수주 · 설계에 붙은 표는 내장 조인(!inner)으로', () => {
  assert.deepEqual(hqByOrder({ select: 'order_id,amount', limit: '5' }, HQ), {
    select: 'order_id,amount,orders!inner(company_id)', limit: '5', 'orders.company_id': `eq.${HQ}`,
  });
  assert.deepEqual(hqByDesign({ select: 'design_id' }, HQ), { select: 'design_id,designs!inner(company_id)', 'designs.company_id': `eq.${HQ}` });
});

test('경영 대시보드 — 수주 · 연출컷 · 설계와 거기 붙은 표는 본사 것만 읽는다 (상담은 들어온 신청 전체 — 원본 줄)', async () => {
  // 본사 수주 하나 (이달 완료) — 수주에 붙은 작업 기록 · 재단 실측도 읽게
  const done = { id: 'O1', order_no: 'SO-1', design_id: 'd-hq', snapshot_id: null, contract_amount: 0, status: 'completed', ordered_at: '2026-10-01T01:00:00Z', completed_at: '2026-10-10T01:00:00Z' };
  const route = baseRoute({ extra: (u) => (u.includes('/rest/v1/orders?') ? json([done]) : u.includes('/rest/v1/') ? json([]) : null) });
  await withFetch(route, async (calls) => {
    await getManagementSummary(ENV, { user: { id: ADMIN }, month: '2026-10' });
    const reads = calls.filter((c) => c.method === 'GET').map((c) => {
      const url = new URL(c.url);
      return { table: url.pathname.replace('/rest/v1/', ''), q: url.searchParams };
    });
    const of = (t) => reads.filter((r) => r.table === t);
    // 작업 기록 · 거래처 · 공급처 · 외주 발주(공급처 성적표)도 본사 것만 (업체 칸 — 0015)
    for (const t of ['orders', 'generations', 'designs', 'production_worklogs', 'counterparties', 'work_reports']) {
      assert.ok(of(t).length > 0, `${t} 를 읽는다`);
      for (const r of of(t)) assert.equal(r.q.get('company_id'), `eq.${HQ}`, `${t} 는 본사만`);
    }
    // 상담 수 = 들어온 상담 신청 전체 (2026-12-10 결정 r4) — 업체로 거르지 않고 원본 줄만 (배정 사본은 두 번 세지 않는다).
    //   한 번 읽는다 — 건수 · 회원 id 만 (이름 · 연락처 없음). 「연출컷 만든 사람 가운데 상담 신청」의 신청자도 같은 줄에 있다
    assert.deepEqual(
      of('consultations').map((r) => [r.q.get('select'), r.q.get('company_id'), r.q.get('origin_consultation_id')]),
      [['created_at,user_id', null, 'is.null']]
    );
    // 업체가 직접 적은 상담은 다담 공장 것만 (2026-12-11 q1) — 고객 신청(intake 빈 줄) 또는 다담 공장 줄
    assert.equal(of('consultations')[0].q.get('or'), `(intake.is.null,company_id.eq.${HQ})`);
    // 연출컷 수 · 실패율 · 전환율에 퓨전 관문 행(본사가 품질 검증으로 만든 것)이 섞이지 않게 뺀다 (2026-12-02)
    for (const r of of('generations')) assert.equal(r.q.get('options->>gate'), 'is.null');
    // 작업 기록은 수주별 · 이달 · 처리능력 · 재단 실측 네 번 모두
    assert.equal(of('production_worklogs').length, 4);
    for (const t of ['order_costs', 'order_payments', 'rework_logs', 'install_feedback']) {
      assert.ok(of(t).length > 0, `${t} 를 읽는다`);
      for (const r of of(t)) {
        // 본사 수주 id 로 읽는 경우도 있다 — 그때는 수주 id 가 이미 본사 것
        if (r.q.get('order_id')) continue;
        assert.ok(r.q.get('select').endsWith(',orders!inner(company_id)'), `${t} 는 본사 수주로 거른다`);
        assert.equal(r.q.get('orders.company_id'), `eq.${HQ}`);
      }
    }
    for (const t of ['design_documents', 'design_schedules']) {
      assert.ok(of(t).length > 0, `${t} 를 읽는다`);
      for (const r of of(t)) {
        // 일정(설치일)은 본사 수주의 설계 id 로 읽는 경우도 있다 — 그때는 설계 id 가 이미 본사 것
        if (r.q.get('design_id')) continue;
        assert.ok(r.q.get('select').endsWith(',designs!inner(company_id)'), `${t} 는 본사 설계로 거른다`);
        assert.equal(r.q.get('designs.company_id'), `eq.${HQ}`);
      }
    }
    // 원가 설정은 본사 줄 — 보는 사람 개인 설정(production_settings)은 읽지 않는다
    assert.ok(of('company_settings').length > 0, 'company_settings 를 읽는다');
    for (const r of of('company_settings')) assert.equal(r.q.get('company_id'), `eq.${HQ}`);
    assert.equal(of('production_settings').length, 0);
  });
});

test('경영 대시보드 상담 수 — 고객 신청 + 다담 공장이 직접 적은 상담만, 협력 팩토리가 직접 적은 상담 · 배정 사본은 빼고 (q1)', async () => {
  const PLATFORM = 'f0000000-0000-4000-8000-0000000000ff';
  const at = '2026-10-05T01:00:00Z';
  const ROWS = [
    { id: 'c1', company_id: PLATFORM, intake: null, origin_consultation_id: null, created_at: at, user_id: 'u1' }, // 고객 신청 (배정 전)
    { id: 'c2', company_id: PLATFORM, intake: null, origin_consultation_id: null, created_at: at, user_id: 'u2' }, // 고객 신청 (협력 팩토리로 배정)
    { id: 'c2-copy', company_id: PARTNER, intake: null, origin_consultation_id: 'c2', created_at: at, user_id: 'u2' }, // 그 배정 사본
    { id: 'c3', company_id: HQ, intake: 'phone', origin_consultation_id: null, created_at: at, user_id: null }, // 다담 공장 전화
    { id: 'c4', company_id: HQ, intake: 'visit', origin_consultation_id: null, created_at: at, user_id: null }, // 다담 공장 방문
    { id: 'c5', company_id: PARTNER, intake: 'phone', origin_consultation_id: null, created_at: at, user_id: null }, // 협력 팩토리 전화 — 뺀다
    { id: 'c6', company_id: OTHER_PARTNER, intake: 'referral', origin_consultation_id: null, created_at: at, user_id: null }, // 협력 팩토리 소개 — 뺀다
  ];
  // PostgREST 거르기 흉내 — is.null · eq. 와 or=(a.is.null,b.eq.x)
  const cond = (row, col, op) => (op === 'is.null' ? row[col] == null : op.startsWith('eq.') ? String(row[col]) === op.slice(3) : true);
  const filterRows = (q) => ROWS.filter((r) => {
    for (const [k, v] of q) {
      if (k === 'origin_consultation_id' || k === 'intake' || k === 'company_id') { if (!cond(r, k, v)) return false; }
      if (k === 'or') {
        const parts = v.slice(1, -1).split(',').map((p) => { const i = p.indexOf('.'); return [p.slice(0, i), p.slice(i + 1)]; });
        if (!parts.some(([c, op]) => cond(r, c, op))) return false;
      }
    }
    return true;
  });
  const route = baseRoute({
    extra: (u) => {
      if (u.includes('/rest/v1/consultations?')) return json(filterRows(new URL(u).searchParams));
      return u.includes('/rest/v1/') ? json([]) : null;
    },
  });
  await withFetch(route, async () => {
    const s = await getManagementSummary(ENV, { user: { id: ADMIN }, month: '2026-10' });
    // c1 · c2 (고객 신청) + c3 · c4 (다담 공장이 적은 것) = 4 — c2-copy · c5 · c6 은 세지 않는다
    assert.equal(s.tree.leads.value, 4);
  });
});

test('경영 대시보드 — 본사 행이 없으면 숫자를 내지 않는다', async () => {
  const route = baseRoute({ hq: null, extra: (u) => (u.includes('/rest/v1/') ? json([]) : null) });
  await withFetch(route, async () => {
    await assert.rejects(getManagementSummary(ENV, { user: { id: ADMIN }, month: '2026-10' }), DbError);
  });
});

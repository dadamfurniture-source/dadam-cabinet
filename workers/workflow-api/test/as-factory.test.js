/**
 * 영업 사원 업체 고객의 A/S 를 만든 팩토리가 바로 받는다 (src/as-requests.js · DB 0082 as_requests.handler_*).
 * 2026-11-23 대표님 「프로젝트 한 길」 뒤 공정 3차 — 「1번으로 처리」(① 만든 팩토리가 바로 받고 영업 사원 업체는 본다).
 *
 * 고정하는 것
 *   1) 영업 사원 업체(plan manager) 수주 + 받은 제작 의뢰 → 접수가 팩토리로 간다 (팩토리 쪽 프로젝트 담당자에게 as_request,
 *      영업 사원 업체 대표 · 실장 · 담당자에게 as_factory — 글에 내용 · 이름이 없다), 두 프로젝트 일지에 한 줄씩
 *   2) 팩토리 A/S함에 보이고 받기 · 끝을 한다 (완료 보고는 잇지 않는다)
 *   3) 영업 사원 업체 A/S함에는 「만든 팩토리가 처리」로 보이고 단추가 없다 — 받기 · 끝은 403 factory_handles
 *   4) 받은 의뢰가 없으면 · 팩토리 등급 업체면 지금처럼 수주한 업체가 받는다
 *   5) DB 0082 전 — 처리 업체 칸이 없으면 지금처럼 수주한 업체가 받는다
 *   6) A/S 완료 사진 올리기 길 POST /company/as-requests/:id/photo — 받은 접수만, 수주한 업체의 수주 경로에 올린다
 *   7) 팩토리가 끝낸 보고 줄 — 의뢰 · 쓴 팩토리 칸을 함께 적는다 (DB 0097 order_reports_factory_check), 의뢰를 못 찾으면 두 칸 없이
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { createFake, callWorker, ENV } from './helpers/distribution-fake.js';

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const M = cid(1); // 영업 사원 업체 (plan manager)
const F = cid(2); // 만든 팩토리
const E = cid(3); // 직접 만드는 팩토리 (plan expert)
const M_OWNER = uid(11);
const M_STAFF = uid(12); // 영업 사원 업체 프로젝트 담당자
const F_OWNER = uid(21);
const F_STAFF = uid(22); // 팩토리 쪽 프로젝트 담당자
const F_STAFF2 = uid(23);
const E_OWNER = uid(31);
const ME = uid(41); // 고객
const CUS = rid(1);
const CUS_E = rid(2);
const CUS_F = rid(3); // 팩토리 쪽 고객 줄 (= 영업 사원 업체)
const PM = rid(11); // 영업 사원 업체 프로젝트
const PF = rid(12); // 팩토리 쪽 프로젝트 (의뢰를 받아 생김)
const PE = rid(13); // 직접 만드는 팩토리의 프로젝트
const DM = rid(21);
const OM = rid(31); // 영업 사원 업체 수주
const OE = rid(32); // 팩토리 등급 업체의 수주
const REQ = rid(41);
const ORDER_NO = 'SO-20261123-0A01';
const BODY = '서랍이 안 닫혀요 — 김고객';

function tables({ accepted = true } = {}) {
  const project = (id, company_id, customer_id, assignee_id = null) => ({
    id,
    company_id,
    customer_id,
    title: '예시',
    status: 'active',
    created_at: '2026-11-01T00:00:00Z',
    assignee_id,
  });
  return {
    companies: [
      { id: M, kind: 'partner', name: '가나 인테리어', plan: 'manager', status: 'active' },
      { id: F, kind: 'partner', name: '다라 팩토리', plan: 'expert', status: 'active' },
      { id: E, kind: 'partner', name: '마바 가구', plan: 'expert', status: 'active' },
    ],
    company_members: [
      { company_id: M, user_id: M_OWNER, role: 'owner', status: 'active' },
      { company_id: M, user_id: M_STAFF, role: 'staff', status: 'active' },
      { company_id: F, user_id: F_OWNER, role: 'owner', status: 'active' },
      { company_id: F, user_id: F_STAFF, role: 'staff', status: 'active' },
      { company_id: F, user_id: F_STAFF2, role: 'staff', status: 'active' },
      { company_id: E, user_id: E_OWNER, role: 'owner', status: 'active' },
    ],
    customers: [
      { id: CUS, company_id: M, user_id: ME, name: '김고객', phone: null },
      { id: CUS_E, company_id: E, user_id: ME, name: '김고객', phone: null },
      { id: CUS_F, company_id: F, user_id: null, name: '가나 인테리어', phone: null },
    ],
    projects: [project(PM, M, CUS, M_STAFF), project(PF, F, CUS_F, F_STAFF), project(PE, E, CUS_E)],
    orders: [
      { id: OM, company_id: M, project_id: PM, design_id: DM, order_no: ORDER_NO, status: 'completed' },
      { id: OE, company_id: E, project_id: PE, design_id: null, order_no: 'SO-20261123-0E01', status: 'completed' },
    ],
    production_requests: accepted
      ? [
          {
            id: REQ,
            company_id: M,
            project_id: PM,
            design_id: DM,
            status: 'accepted',
            factory_company_id: F,
            factory_project_id: PF,
            created_at: '2026-11-10T00:00:00Z',
          },
        ]
      : [],
    as_requests: [],
    project_events: [],
  };
}

const call = (fake, path, token, opts) => callWorker(worker, fake, path, token, opts);
const file = (fake, orderId = OM) =>
  call(fake, `/me/orders/${orderId}/as-requests`, ME, { method: 'POST', body: { body: BODY } });
const box = async (fake, token) => {
  const r = await call(fake, '/company/as-requests', token);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.data.items;
};
const outbox = (fake, kind) => fake.db.notification_outbox.filter((n) => n.kind === kind);

function png(w = 4, h = 3) {
  const u8 = new Uint8Array(33);
  u8.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(u8.buffer);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return u8;
}
/** A/S 완료 사진 올리기 — 본문이 바이트라 callWorker 를 쓰지 않는다 */
async function upload(fake, id, token) {
  const original = globalThis.fetch;
  globalThis.fetch = fake.fetch;
  try {
    const r = await worker.fetch(
      new Request(`https://api.test/company/as-requests/${id}/photo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
        body: png(),
      }),
      ENV,
      { waitUntil: () => {} }
    );
    const text = await r.text();
    return { status: r.status, json: text ? JSON.parse(text) : null };
  } finally {
    globalThis.fetch = original;
  }
}
const photoPathRe = (company, order) => new RegExp(`^${company}/${order}/[0-9a-f-]{36}\\.png$`);

test('영업 사원 업체 수주 — 접수가 만든 팩토리로 (팩토리 담당자에게 as_request, 영업 사원 업체 대표 · 담당자에게 as_factory), 두 일지에', async () => {
  const fake = createFake({ tables: tables() });
  const r = await file(fake);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const [row] = fake.db.as_requests;
  assert.deepEqual(
    [row.company_id, row.handler_company_id, row.handler_project_id, row.route, row.assignee_id],
    [M, F, PF, 'assignee', F_STAFF]
  );
  assert.deepEqual(outbox(fake, 'as_request').map((n) => [n.user_id, n.company_id]), [[F_STAFF, F]]);
  assert.deepEqual(outbox(fake, 'as_factory').map((n) => n.user_id).sort(), [M_OWNER, M_STAFF].sort());
  for (const n of fake.db.notification_outbox) {
    const text = JSON.stringify(n);
    assert.ok(!text.includes('서랍') && !text.includes('김고객') && !text.includes('다라'), text);
  }
  assert.ok(outbox(fake, 'as_factory')[0].body.includes(ORDER_NO));
  const logged = fake.db.project_events.filter((e) => e.type === 'as_requested').map((e) => [e.company_id, e.project_id]);
  assert.deepEqual(logged.sort(), [[M, PM], [F, PF]].sort());
});

test('팩토리 A/S함 — 보이고 받기 · 끝을 한다 (보고는 메모 · 사진으로, 영업 사원 수주에 쓴 팩토리 표시), 영업 사원 업체는 보기만 (403 factory_handles) — 2026-12-07 D9', async () => {
  const fake = createFake({ tables: tables() });
  await file(fake);
  const id = fake.db.as_requests[0].id;
  // 팩토리 쪽
  const [fRow] = await box(fake, F_STAFF);
  assert.deepEqual([fRow.id, fRow.handled_by, fRow.handler_name, fRow.can_handle, fRow.order_no], [id, 'from_manager', null, true, ORDER_NO]);
  assert.equal((await box(fake, F_STAFF2))[0].can_handle, false, '담당자 아닌 직원은 못 한다');
  // 영업 사원 업체 쪽
  const [mRow] = await box(fake, M_OWNER);
  assert.deepEqual([mRow.id, mRow.handled_by, mRow.handler_name, mRow.can_handle], [id, 'factory', '다라 팩토리', false]);
  // 줄의 프로젝트 — 영업 사원 업체는 자기 프로젝트, 받은 팩토리는 팩토리 쪽 프로젝트 (화면의 색 띠, 2026-12-08)
  assert.equal(mRow.project_id, PM);
  assert.equal(fRow.project_id, fake.db.as_requests[0].handler_project_id || null);
  const no = await call(fake, `/company/as-requests/${id}/receive`, M_OWNER, { method: 'POST' });
  assert.deepEqual([no.status, no.json.code], [403, 'factory_handles']);
  // 남의 업체는 있는지도 모른다
  assert.equal((await call(fake, `/company/as-requests/${id}/receive`, E_OWNER, { method: 'POST' })).status, 404);
  // 사진 올리기 — 받기 전에는 409, 영업 사원 업체 · 남의 업체는 못 올린다
  const early = await upload(fake, id, F_STAFF);
  assert.deepEqual([early.status, early.json.code], [409, 'not_received']);
  const mUp = await upload(fake, id, M_OWNER);
  assert.deepEqual([mUp.status, mUp.json.code], [403, 'factory_handles']);
  assert.equal((await upload(fake, id, E_OWNER)).status, 404);
  assert.equal(fake.calls.filter((c) => c.method === 'UPLOAD').length, 0);
  // 팩토리 담당자가 받고 끝낸다
  const got = await call(fake, `/company/as-requests/${id}/receive`, F_STAFF, { method: 'POST' });
  assert.equal(got.status, 200, JSON.stringify(got.json));
  const rep = await call(fake, `/company/as-requests/${id}/done`, F_STAFF, { method: 'POST', body: { report_id: rid(99) } });
  assert.equal(rep.status, 422, '남의 수주 보고는 고를 수 없다');
  // 보고 없이 끝낼 수 없다 (D9)
  const empty = await call(fake, `/company/as-requests/${id}/done`, F_STAFF, { method: 'POST', body: {} });
  assert.deepEqual([empty.status, empty.json.code], [422, 'report_required']);
  // 메모만으로는 끝낼 수 없다 — 사진 한 장 이상 (2026-12-08 6차 리허설)
  const noPhoto = await call(fake, `/company/as-requests/${id}/done`, F_STAFF, { method: 'POST', body: { note: '경첩 교체' } });
  assert.deepEqual([noPhoto.status, noPhoto.json.code], [422, 'photo_required']);
  assert.match(noPhoto.json.message, /A\/S 완료 보고에는 사진/);
  assert.equal(fake.db.as_requests[0].state, 'received');
  const badPhoto = await call(fake, `/company/as-requests/${id}/done`, F_STAFF, { method: 'POST', body: { photo_paths: [`${F}/${OM}/${rid(5)}.jpg`] } });
  assert.equal(badPhoto.status, 422, '수주한 업체의 수주 경로만');
  // 사진은 올리기 길로 — 수주한 업체의 수주 경로에 (앱 「보고하고 끝내기」가 사진마다 부른다)
  const up = await upload(fake, id, F_STAFF);
  assert.equal(up.status, 201, JSON.stringify(up.json));
  const photo = up.json.data.photo_path;
  assert.match(photo, photoPathRe(M, OM));
  assert.deepEqual(fake.calls.filter((c) => c.method === 'UPLOAD').map((c) => [c.table, c.path]), [['storage:order-report-photos', photo]]);
  const done = await call(fake, `/company/as-requests/${id}/done`, F_STAFF, { method: 'POST', body: { note: '경첩 교체', photo_paths: [photo] } });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(fake.db.as_requests[0].state, 'done');
  const [report] = fake.db.order_reports;
  assert.deepEqual(
    [report.company_id, report.order_id, report.kind, report.note, report.photos, report.reported_by, report.factory_company_id],
    [M, OM, 'as_done', '경첩 교체', [photo], F_STAFF, F]
  );
  // 쓴 팩토리 칸은 그 제작 의뢰와 함께 적는다 (DB 0097 order_reports_factory_check — 둘 다 있거나 둘 다 없다)
  assert.equal(report.production_request_id, REQ);
  assert.equal(fake.db.as_requests[0].done_report_id, report.id);
  assert.equal(done.json.data.report_id, report.id);
  // 고객 「A/S 접수」에 보고 (팩토리 이름 없이)
  const mine = await call(fake, '/me/as-requests', ME);
  assert.equal(mine.json.data.items[0].report.note, '경첩 교체');
  assert.ok(!JSON.stringify(mine.json.data.items[0]).includes('다라 팩토리'));
  // 일지 — 팩토리 쪽은 그 사람, 영업 사원 업체 쪽은 「누가」 없이
  const recv = fake.db.project_events.filter((e) => e.type === 'as_received');
  assert.deepEqual(
    recv.map((e) => [e.project_id, e.actor_kind, e.actor_user_id || null]).sort(),
    [[PM, 'system', null], [PF, 'member', F_STAFF]].sort()
  );
});

test('팩토리가 끝낸 보고 줄 — 팩토리 쪽 프로젝트로 의뢰를 못 찾으면 두 칸 없이, DB 0097 전에도 두 칸 없이', async () => {
  const finish = async (fake) => {
    assert.equal((await file(fake)).status, 201);
    const id = fake.db.as_requests[0].id;
    assert.equal((await call(fake, `/company/as-requests/${id}/receive`, F_OWNER, { method: 'POST' })).status, 200);
    const up = await upload(fake, id, F_OWNER);
    assert.equal(up.status, 201, JSON.stringify(up.json));
    const done = await call(fake, `/company/as-requests/${id}/done`, F_OWNER, { method: 'POST', body: { photo_paths: [up.json.data.photo_path] } });
    assert.equal(done.status, 200, JSON.stringify(done.json));
    assert.equal(fake.db.order_reports.length, 1);
    return fake.db.order_reports[0];
  };
  // 팩토리 쪽 프로젝트가 없는 접수 (handler_project_id 없음) — 이을 의뢰를 찾지 못한다
  const t = tables();
  t.production_requests[0].factory_project_id = null;
  const bare = createFake({ tables: t });
  let report = await finish(bare);
  assert.equal(bare.db.as_requests[0].handler_project_id, null);
  assert.deepEqual(
    [report.company_id, report.order_id, report.kind, report.reported_by, 'production_request_id' in report, 'factory_company_id' in report],
    [M, OM, 'as_done', F_OWNER, false, false]
  );
  assert.equal(bare.db.as_requests[0].state, 'done');
  // DB 0097 전 — 두 칸이 없다
  const old = createFake({ tables: tables(), stage: false });
  report = await finish(old);
  assert.deepEqual(['production_request_id' in report, 'factory_company_id' in report], [false, false]);
  assert.equal(old.db.as_requests[0].state, 'done');
});

test('A/S 완료 사진 올리기 길 — 수주한 업체가 받는 접수: 받은 접수만 201 photo_path, 그 사진으로 끝낸다 (두 칸 없이)', async () => {
  const fake = createFake({ tables: tables({ accepted: false }) });
  assert.equal((await file(fake)).status, 201);
  const id = fake.db.as_requests[0].id;
  const early = await upload(fake, id, M_STAFF);
  assert.deepEqual([early.status, early.json.code], [409, 'not_received']);
  assert.equal((await call(fake, `/company/as-requests/${id}/receive`, M_STAFF, { method: 'POST' })).status, 200);
  const up = await upload(fake, id, M_STAFF);
  assert.equal(up.status, 201, JSON.stringify(up.json));
  assert.equal(up.json.success, true);
  assert.match(up.json.data.photo_path, photoPathRe(M, OM));
  assert.equal((await upload(fake, id, E_OWNER)).status, 404, '남의 업체는 있는지도 모른다');
  const done = await call(fake, `/company/as-requests/${id}/done`, M_STAFF, { method: 'POST', body: { photo_paths: [up.json.data.photo_path] } });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const [report] = fake.db.order_reports;
  assert.deepEqual(
    [report.kind, report.photos, report.reported_by, 'production_request_id' in report, 'factory_company_id' in report],
    ['as_done', [up.json.data.photo_path], M_STAFF, false, false]
  );
  // 끝낸 뒤에는 더 올리지 못한다
  assert.equal((await upload(fake, id, M_STAFF)).status, 409);
});

test('받은 의뢰가 없거나 팩토리 등급 업체의 수주면 지금처럼 수주한 업체가 받는다', async () => {
  const none = createFake({ tables: tables({ accepted: false }) });
  assert.equal((await file(none)).status, 201);
  const [row] = none.db.as_requests;
  assert.deepEqual([row.company_id, row.handler_company_id || null, row.assignee_id], [M, null, M_STAFF]);
  assert.equal(outbox(none, 'as_factory').length, 0);
  assert.equal((await box(none, M_OWNER))[0].handled_by, 'mine');

  const expert = createFake({ tables: tables() });
  assert.equal((await file(expert, OE)).status, 201);
  const [e] = expert.db.as_requests;
  assert.deepEqual([e.company_id, e.handler_company_id || null], [E, null]);
});

test('DB 0082 전 — 처리 업체 칸이 없으면 지금처럼 수주한 업체가 받는다 (목록도 그 칸 없이)', async () => {
  const missing = () =>
    new Response(JSON.stringify({ code: 'PGRST204', message: "Could not find the 'handler_company_id' column" }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  const fake = createFake({
    tables: tables(),
    before: (method, table, params, body) => {
      if (table !== 'as_requests') return null;
      if (method === 'POST' && body && 'handler_company_id' in body) return missing();
      if (method === 'GET' && /handler_company_id/.test(params.get('select') || '') ) return missing();
      if (method === 'GET' && params.has('handler_company_id')) return missing();
      return null;
    },
  });
  const r = await file(fake);
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const [row] = fake.db.as_requests;
  assert.deepEqual([row.company_id, row.handler_company_id || null, row.assignee_id], [M, null, M_STAFF]);
  const items = await box(fake, M_OWNER);
  assert.deepEqual([items.length, items[0].handled_by, items[0].can_handle], [1, 'mine', true]);
  const got = await call(fake, `/company/as-requests/${row.id}/receive`, M_OWNER, { method: 'POST' });
  assert.equal(got.status, 200, JSON.stringify(got.json));
});

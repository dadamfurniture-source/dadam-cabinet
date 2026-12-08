/**
 * 제작 의뢰를 받은 팩토리의 진행 단계 · 완료 보고 (DB 0097 — 2026-12-03 대표님 답, 전체 워크플로우 계획 3차)
 *   src/production-requests/stage.js · factory.js 목록 칸 · manager.js 단계 칸 · order-reports.js 팩토리 이름 · projects.js 고객 보고 ·
 *   설치 날 → 팩토리 알림 (worker.js 일정 · my-schedules.js 「바꿔 주세요」).
 * 0097 전(stage: false)에는 읽기는 예전 그대로, 새 쓰기 길은 409 db_pending.
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import {
  ORDER_OF_STAGE,
  managerOrderOf,
  managerOrdersOf,
  notifyFactoryOfDesign,
  parseStage,
} from '../src/production-requests/stage.js';
import { factoryLeadOf } from '../src/order-factory.js';
import { WORK_STAGES, nextStagesOf, stageRank } from '../src/production-requests/common.js';
import { buildMessage, isValidMessage, NOTIFICATION_KINDS } from '../src/push/messages.js';
import { EVENT_LABEL, eventKind } from '../src/project-history.js';
import { createFake, callWorker, withFetch, ENV, objectsOf } from './helpers/distribution-fake.js';
// 설치일 먼저 (2026-12-08) — 제작 의뢰는 설치일(wanted_done_date)이 필수, 앱 설계에 설치 일정이 없으면 시각도
const INSTALL = { wanted_done_date: '2027-01-20', install_time: '10:00' };

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const xid = (n) => `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const M_OWNER = uid(11);
const M_CHIEF = uid(12);
const M_STAFF = uid(13); // 영업 사원 프로젝트 담당자
const E_OWNER = uid(31);
const E_CHIEF = uid(32);
const E_STAFF = uid(33); // 팩토리 프로젝트 담당자
const E_STAFF2 = uid(34);
const A_OWNER = uid(41);
const CUSTOMER = uid(51); // 고객 계정

const HQ = cid(99);
const M = cid(1); // 영업 사원 (Manager 등급)
const E = cid(3); // 받은 팩토리
const A = cid(4); // 다른 팩토리

const REQ = xid(1);
const P1 = xid(2); // 영업 사원 프로젝트
const C1 = xid(3); // 영업 사원 고객
const D1 = xid(4); // 영업 사원 앱 설계
const O1 = xid(5); // 영업 사원 수주
const PF = xid(6); // 팩토리 프로젝트
const CF = xid(7); // 팩토리 고객 줄 (= 영업 사원 업체)
const REC = xid(8);
const S1 = xid(9); // 설치 일정

const NOW = Date.parse('2026-12-04T03:00:00Z');
mock.timers.enable({ apis: ['Date'], now: NOW });
const at = (h) => new Date(NOW - h * 3600 * 1000).toISOString();

const partner = (id, name, plan) => ({ id, kind: 'partner', name, plan, status: 'active', sido: '서울특별시', gugun: '강남구' });

function tables() {
  return {
    companies: [
      { id: HQ, kind: 'hq', name: '다담 공장', status: 'active' },
      partner(M, '가나 인테리어', 'manager'),
      partner(E, '마바 가구', 'expert'),
      partner(A, '사아 공방', 'agent'),
    ],
    company_members: [
      { company_id: M, user_id: M_OWNER, role: 'owner', status: 'active' },
      { company_id: M, user_id: M_CHIEF, role: 'manager', status: 'active' },
      { company_id: M, user_id: M_STAFF, role: 'staff', status: 'active' },
      { company_id: E, user_id: E_OWNER, role: 'owner', status: 'active' },
      { company_id: E, user_id: E_CHIEF, role: 'manager', status: 'active' },
      { company_id: E, user_id: E_STAFF, role: 'staff', status: 'active' },
      { company_id: E, user_id: E_STAFF2, role: 'staff', status: 'active' },
      { company_id: A, user_id: A_OWNER, role: 'owner', status: 'active' },
    ],
    customers: [
      { id: C1, company_id: M, user_id: CUSTOMER, name: '김가짜', phone: '010-0000-1111' },
      { id: CF, company_id: E, user_id: null, name: '가나 인테리어', phone: null },
    ],
    projects: [
      { id: P1, company_id: M, customer_id: C1, title: '시험 주방', status: 'active', assignee_id: M_STAFF, created_at: at(100) },
      { id: PF, company_id: E, customer_id: CF, title: '가나 인테리어 제작 의뢰 · 싱크대', status: 'active', assignee_id: E_STAFF, created_at: at(50) },
    ],
    designs: [{ id: D1, company_id: M, user_id: M_OWNER, project_id: P1, name: '시험 주방', source: 'planner-lite', source_ref: 'd-kitchen-01' }],
    design_site_info: [{ design_id: D1, address: '서울시 가짜구 가짜로 1', address_detail: '101동 1001호' }],
    orders: [
      { id: O1, company_id: M, design_id: D1, project_id: P1, status: 'confirmed', order_no: 'SO-20261201-D000', ordered_at: at(80), delivered_at: null, completed_at: null },
    ],
    order_payments: [{ id: xid(20), order_id: O1, stage: 'deposit', amount: 300000, paid_on: '2026-12-01' }],
    production_requests: [
      {
        id: REQ,
        company_id: M,
        draft_id: 'd-kitchen-01',
        draft_rev: 3,
        design_id: D1,
        project_id: P1,
        item: 'sink',
        note: '상판 따로',
        sido: '서울특별시',
        gugun: '강남구',
        wanted_done_date: null,
        status: 'accepted',
        round: 1,
        hq_note: null,
        factory_company_id: E,
        factory_project_id: PF,
        factory_draft_id: `pr-${REQ}`,
        preview_draft_id: null,
        created_by: M_OWNER,
        created_at: at(90),
        updated_at: at(60),
        status_at: at(60),
        work_stage: null,
        stage_at: null,
        installed_at: null,
        done_at: null,
      },
    ],
    production_recommendations: [
      {
        id: REC,
        request_id: REQ,
        company_id: E,
        round: 1,
        rank: 1,
        note: null,
        price_min: null,
        price_max: null,
        lead_days: null,
        chosen: true,
        chosen_at: at(70),
        expires_at: at(46),
        response: 'accepted',
        reason: null,
        responded_at: at(69),
        responded_by: E_OWNER,
        created_at: at(80),
      },
    ],
    design_schedules: [],
    profiles: [], // 담당자 이름 (company-assignee.js)
  };
}

/** stage false = DB 0097 전 (진행 단계 · 팩토리 보고 칸 없음) */
function fresh({ stage = true, ...opts } = {}) {
  const t = tables();
  if (!stage)
    for (const r of t.production_requests) for (const k of ['work_stage', 'stage_at', 'installed_at', 'done_at']) delete r[k];
  return createFake({ tables: t, nowMs: NOW, stage, ...opts });
}
const call = (fake, path, token, opts) => callWorker(worker, fake, path, token, opts);
const post = (fake, path, token, body) => call(fake, path, token, { method: 'POST', body });
const stage = (fake, token, s, id = REQ) => post(fake, `/factory/production-requests/${id}/stage`, token, { stage: s });
const reqRow = (fake) => fake.db.production_requests.find((r) => r.id === REQ);
const orderRow = (fake) => fake.db.orders.find((o) => o.id === O1);
const kindsOf = (fake, kind) => fake.db.notification_outbox.filter((n) => n.kind === kind);
const logOf = (fake, projectId) =>
  fake.db.project_events.filter((e) => e.project_id === projectId).map((e) => [e.type, e.actor_kind, e.from_status, e.to_status]);

function png(w = 4, h = 3) {
  const u8 = new Uint8Array(33);
  u8.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const dv = new DataView(u8.buffer);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return u8;
}
/** 사진 올리기 — 본문이 바이트라 callWorker 를 쓰지 않는다 */
/** 완료 보고 본문 — 사진 한 장 (설치 완료 보고는 사진이 있어야 한다, 2026-12-07 리허설 D4) */
async function withPhoto(fake, extra = {}) {
  const up = await upload(fake, E_OWNER);
  return { ...extra, photos: [up.json.data.photo_path] };
}

async function upload(fake, token, id = REQ) {
  const original = globalThis.fetch;
  globalThis.fetch = fake.fetch;
  try {
    const r = await worker.fetch(
      new Request(`https://api.test/factory/production-requests/${id}/report/photo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' },
        body: png(),
      }),
      ENV,
      { waitUntil: () => {} }
    );
    return { status: r.status, json: await r.json() };
  } finally {
    globalThis.fetch = original;
  }
}

// ── 값 ─────────────────────────────────────────────────────

test('값 — 단계 차례 · 갈 수 있는 단계(완료 보고 뺌) · 수주 상태 짝 · 단계 본문', () => {
  assert.deepEqual(WORK_STAGES, ['in_production', 'shipped', 'installed', 'done']);
  assert.equal(stageRank(null), -1);
  assert.deepEqual(nextStagesOf(null), ['in_production', 'shipped', 'installed']);
  assert.deepEqual(nextStagesOf('shipped'), ['installed']);
  assert.deepEqual(nextStagesOf('installed'), []);
  assert.deepEqual(nextStagesOf('done'), []);
  assert.deepEqual(ORDER_OF_STAGE, { in_production: 'in_production', shipped: 'delivered', installed: 'completed', done: 'completed' });
  assert.equal(parseStage({ stage: 'shipped' }), 'shipped');
  assert.throws(() => parseStage({ stage: 'done' }), (e) => e.code === 'report_required');
  assert.throws(() => parseStage({ stage: 'nope' }), /stage 는/);
  assert.throws(() => parseStage({}), /stage 는/);
});

test('알림 글 — 진행 단계(영업 사원) · 설치 날(팩토리) · 팩토리에 가는 「바꿔 주세요」. 이름 · 날짜 · 주소 없음', () => {
  assert.ok(NOTIFICATION_KINDS.includes('production_stage') && NOTIFICATION_KINDS.includes('production_install'));
  for (const s of WORK_STAGES) {
    const m = buildMessage('production_stage', { stage: s, item: 'sink' });
    assert.ok(isValidMessage(m), s);
    assert.equal(m.url, '/segan/me.html#dash-project');
    assert.ok(m.body.includes('싱크대'));
  }
  assert.equal(buildMessage('production_stage', { stage: 'nope' }), null);
  assert.equal(buildMessage('production_stage', { stage: 'shipped', item: '김가짜' }).body.includes('김가짜'), false);
  for (const change of ['set', 'moved', 'cancelled']) {
    const m = buildMessage('production_install', { change, item: 'sink' });
    assert.ok(isValidMessage(m), change);
    assert.equal(m.url, '/segan/me.html#factory-requests');
  }
  assert.equal(buildMessage('production_install', { change: 'x' }), null);
  assert.deepEqual(buildMessage('install_change', { factory: true }).url, '/segan/me.html#factory-requests');
  assert.deepEqual(buildMessage('install_change', {}).url, '/segan/me.html#p-install', '영업 사원 쪽은 그대로');
});

// ── 영업 사원 수주 찾기 ─────────────────────────────────────────

test('managerOrderOf — 앱 설계 → 플래너 설계를 보낸 설계 → 프로젝트 차례, 취소 · 남의 업체 수주는 빼고 가장 새 것', async () => {
  const fake = fresh();
  const req = reqRow(fake);
  await withFetch(fake, async () => {
    assert.equal((await managerOrderOf(ENV, req)).id, O1, '① 앱 설계');
    // 같은 설계에 취소 수주 · 남의 업체 수주는 빼고, 더 새 살아 있는 수주를 고른다
    fake.db.orders.push(
      { id: xid(30), company_id: M, design_id: D1, project_id: P1, status: 'cancelled', ordered_at: at(1) },
      { id: xid(31), company_id: A, design_id: D1, project_id: P1, status: 'confirmed', ordered_at: at(1) },
      { id: xid(32), company_id: M, design_id: D1, project_id: P1, status: 'confirmed', ordered_at: at(2) }
    );
    assert.equal((await managerOrderOf(ENV, req)).id, xid(32));
    fake.db.orders = fake.db.orders.filter((o) => o.id === O1);
    // ② 의뢰에 앱 설계가 없으면 그 플래너 설계를 앱으로 보낸 설계의 수주 (프로젝트의 다른 품목 수주보다 먼저)
    fake.db.orders.push({ id: xid(33), company_id: M, design_id: xid(40), project_id: P1, status: 'confirmed', ordered_at: at(1) });
    assert.equal((await managerOrderOf(ENV, { ...req, design_id: null })).id, O1);
    // ③ 프로젝트 — 플래너 설계도 이어지지 않았을 때
    assert.equal((await managerOrderOf(ENV, { ...req, design_id: null, draft_id: null })).id, xid(33));
    assert.equal(await managerOrderOf(ENV, { ...req, design_id: null, draft_id: null, project_id: null }), null);
    const many = await managerOrdersOf(ENV, [req, { ...req, id: xid(41), design_id: null, draft_id: null }]);
    assert.deepEqual([many.get(REQ).id, many.get(xid(41)).id], [O1, xid(33)]);
  });
});

// ── 진행 단계 ──────────────────────────────────────────────────

test('단계 — 팩토리 대표 · 실장만, 남의 의뢰는 404, 영업 사원 · 직원은 403', async () => {
  const fake = fresh();
  assert.equal((await stage(fake, E_STAFF, 'in_production')).status, 403);
  assert.equal((await stage(fake, A_OWNER, 'in_production')).status, 404);
  assert.equal((await stage(fake, M_OWNER, 'in_production')).status, 404, '영업 사원 업체는 받은 팩토리가 아니다');
  assert.equal((await stage(fake, E_OWNER, 'in_production', xid(77))).status, 404);
  assert.equal(reqRow(fake).work_stage, null);
  const r = await stage(fake, E_CHIEF, 'in_production');
  assert.equal(r.status, 200, JSON.stringify(r.json));
});

test('단계 — 생산 중 → 수주 생산 중 · 출고 → 설치 중 · 설치 완료 → 완료 (일지 · 알림 · 응답)', async () => {
  const fake = fresh();
  let r = await stage(fake, E_OWNER, 'in_production');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.data, {
    request_id: REQ,
    work_stage: 'in_production',
    stage_at: new Date(NOW).toISOString(),
    installed_at: null,
    done_at: null,
    next_stages: ['shipped', 'installed'],
    order_synced: true,
    order_reason: null,
    order_status: 'in_production',
  });
  assert.equal(orderRow(fake).status, 'in_production');
  // 수주 기록 — 누른 사람은 팩토리 사람, 바로 처리
  assert.deepEqual(
    fake.db.order_events.map((e) => [e.order_id, e.from_status, e.to_status, e.state, e.requested_by]),
    [[O1, 'confirmed', 'in_production', 'done', E_OWNER]]
  );

  r = await stage(fake, E_OWNER, 'shipped');
  assert.equal(r.json.data.order_status, 'delivered');
  assert.equal(orderRow(fake).status, 'delivered');
  assert.ok(orderRow(fake).delivered_at, '설치로 넘긴 날');

  r = await stage(fake, E_OWNER, 'installed');
  assert.deepEqual([r.json.data.work_stage, r.json.data.order_status, r.json.data.next_stages], ['installed', 'completed', []]);
  assert.ok(r.json.data.installed_at);
  assert.equal(orderRow(fake).status, 'completed');
  assert.ok(orderRow(fake).completed_at);

  // 일지 — 영업 사원 프로젝트는 수주 상태(system), 팩토리 프로젝트는 진행 단계(누른 사람)
  assert.deepEqual(logOf(fake, P1), [
    ['order_status', 'system', 'confirmed', 'in_production'],
    ['order_status', 'system', 'in_production', 'delivered'],
    ['order_status', 'system', 'delivered', 'completed'],
  ]);
  // 누가 — 받은 팩토리 이름 (2026-12-05 리허설 F33)
  assert.ok(fake.db.project_events.filter((e) => e.project_id === P1).every((e) => e.payload && e.payload.by === 'factory' && e.payload.factory_name === '마바 가구'));
  assert.deepEqual(logOf(fake, PF), [
    ['request_stage', 'member', null, 'in_production'],
    ['request_stage', 'member', 'in_production', 'shipped'],
    ['request_stage', 'member', 'shipped', 'installed'],
  ]);
  // 일어난 일 글
  const ev = fake.db.project_events.find((e) => e.project_id === PF && e.to_status === 'shipped');
  assert.equal(EVENT_LABEL[eventKind(ev).kind], '출고했습니다');
  // 알림 — 영업 사원 대표 · 실장 · 프로젝트 담당자 (팩토리 사람 · 영업 사원 다른 직원 없음), 단계마다 한 번
  const sent = kindsOf(fake, 'production_stage');
  assert.deepEqual([...new Set(sent.map((n) => n.user_id))].sort(), [M_OWNER, M_CHIEF, M_STAFF].sort());
  assert.equal(sent.length, 9);
  assert.ok(sent.every((n) => n.company_id === M && n.ref_id === REQ));
  for (const n of sent) for (const pii of ['김가짜', '010-0000-1111', '가짜로']) assert.ok(!n.body.includes(pii));
});

test('단계 — 앞으로만 (건너뛰기는 된다), 같은 · 뒤 단계 409 not_forward, 완료 보고는 422 report_required, 끝나면 409 stage_done', async () => {
  const fake = fresh();
  let r = await stage(fake, E_OWNER, 'shipped');
  assert.equal(r.status, 200);
  // 접수 → 설치 중 (건너뛰기)
  assert.equal(orderRow(fake).status, 'delivered');
  r = await stage(fake, E_OWNER, 'shipped');
  assert.deepEqual([r.status, r.json.code], [409, 'not_forward']);
  r = await stage(fake, E_OWNER, 'in_production');
  assert.deepEqual([r.status, r.json.code], [409, 'not_forward']);
  r = await stage(fake, E_OWNER, 'done');
  assert.deepEqual([r.status, r.json.code], [422, 'report_required']);
  assert.equal(reqRow(fake).work_stage, 'shipped');
  reqRow(fake).work_stage = 'done';
  r = await stage(fake, E_OWNER, 'installed');
  assert.deepEqual([r.status, r.json.code], [409, 'stage_done']);
});

test('단계 — 제작 시작 전(제작 대기) 의뢰는 409 not_accepted', async () => {
  const fake = fresh();
  Object.assign(reqRow(fake), { status: 'held', factory_project_id: null, factory_draft_id: null });
  const r = await stage(fake, E_OWNER, 'in_production');
  assert.deepEqual([r.status, r.json.code], [409, 'not_accepted']);
});

test('단계 — 수주 맞추기가 안 돼도 단계는 그대로 (승인 기다림 · 계약금 · 수주 없음 · 이미 앞섬)', async () => {
  // 승인을 기다리는 요청이 걸린 수주
  let fake = fresh();
  fake.db.order_events.push({ id: xid(60), company_id: M, order_id: O1, kind: 'revive', state: 'pending', from_status: 'confirmed', to_status: 'confirmed' });
  let r = await stage(fake, E_OWNER, 'in_production');
  assert.equal(r.status, 200);
  assert.deepEqual([r.json.data.work_stage, r.json.data.order_synced, r.json.data.order_reason, r.json.data.order_status], ['in_production', false, 'pending_exists', 'confirmed']);
  assert.equal(reqRow(fake).work_stage, 'in_production');
  assert.equal(orderRow(fake).status, 'confirmed');
  assert.equal(kindsOf(fake, 'production_stage').length, 3, '알림은 간다');

  // 계약금 줄이 비었다
  fake = fresh();
  fake.db.order_payments[0].paid_on = null;
  r = await stage(fake, E_OWNER, 'in_production');
  assert.deepEqual([r.json.data.order_synced, r.json.data.order_reason], [false, 'deposit_required']);
  assert.equal(reqRow(fake).work_stage, 'in_production');

  // 수주 쓰기가 실패해도 (DB 오류)
  fake = fresh({ before: (method, table) => (method === 'PATCH' && table === 'orders' ? new Response('{"code":"XX000"}', { status: 500 }) : null) });
  r = await stage(fake, E_OWNER, 'in_production');
  assert.equal(r.status, 200);
  assert.deepEqual([r.json.data.order_synced, r.json.data.order_reason], [false, 'error']);
  assert.equal(reqRow(fake).work_stage, 'in_production');

  // 수주가 없다
  fake = fresh();
  fake.db.orders = [];
  r = await stage(fake, E_OWNER, 'in_production');
  assert.deepEqual([r.json.data.order_synced, r.json.data.order_reason, r.json.data.order_status], [false, 'no_order', null]);

  // 영업 사원이 이미 앞으로 옮겼다 — 그대로 (뒤로 돌리지 않는다)
  fake = fresh();
  orderRow(fake).status = 'delivered';
  r = await stage(fake, E_OWNER, 'in_production');
  assert.deepEqual([r.json.data.order_synced, r.json.data.order_reason, r.json.data.order_status], [true, 'already', 'delivered']);
  assert.equal(fake.db.order_events.length, 0);
});

test('단계 — DB 0097 전이면 409 db_pending (아무것도 바꾸지 않는다)', async () => {
  const fake = fresh({ stage: false });
  const r = await stage(fake, E_OWNER, 'in_production');
  assert.deepEqual([r.status, r.json.code], [409, 'db_pending']);
  assert.equal(orderRow(fake).status, 'confirmed');
  assert.equal(fake.db.notification_outbox.length, 0);
  const rep = await post(fake, `/factory/production-requests/${REQ}/report`, E_OWNER, { note: '끝' });
  assert.deepEqual([rep.status, rep.json.code], [409, 'db_pending']);
  assert.equal(fake.db.order_reports.length, 0);
});

// ── 완료 보고 ──────────────────────────────────────────────────

test('받은 팩토리가 이끄는 영업 사원 수주 — 수주 창에 factory_led, 영업 사원 상태 바꾸기는 409 factory_led (설치를 마친 뒤 「완료」만) (2026-12-05 리허설 F30)', async () => {
  const fake = fresh();
  const leadOf = () => withFetch(fake, () => factoryLeadOf(ENV, orderRow(fake)));
  assert.deepEqual(await leadOf(), { request_id: REQ, name: '마바 가구', work_stage: null });
  for (const status of ['in_production', 'delivered', 'completed', 'cancelled']) {
    const no = await call(fake, `/orders/${O1}`, M_OWNER, { method: 'PATCH', body: { status, reason: '시험' } });
    assert.deepEqual([no.status, no.json.code], [409, 'factory_led'], status);
  }
  assert.equal(orderRow(fake).status, 'confirmed');
  // 상태 고르기에도 단추가 없다
  const ev = await call(fake, `/orders/${O1}/events`, M_OWNER);
  assert.equal(ev.status, 200, JSON.stringify(ev.json));
  assert.deepEqual([ev.json.data.moves, ev.json.data.factory_led && ev.json.data.factory_led.request_id], [[], REQ]);
  // 팩토리 단계는 그대로 옮긴다
  await stage(fake, E_OWNER, 'shipped');
  assert.equal(orderRow(fake).status, 'delivered');
  assert.equal((await call(fake, `/orders/${O1}`, M_OWNER, { method: 'PATCH', body: { status: 'completed' } })).json.code, 'factory_led', '설치 전에는 완료도 못 한다');
  // 의뢰가 받은 의뢰가 아니면 예전 그대로
  reqRow(fake).status = 'held';
  assert.equal(await leadOf(), null);
});

test('잔금이 남은 영업 사원 수주 — 팩토리 설치 완료 · 완료 보고에도 「설치 중」까지만, 남은 돈만큼 잔금 일정 한 줄 (2026-12-07 리허설 F29 · D1 · D2)', async () => {
  const fake = fresh();
  orderRow(fake).contract_amount = 1000000; // 계약금 300,000 받음 → 남은 700,000
  const r = await stage(fake, E_OWNER, 'installed');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.data.work_stage, r.json.data.order_synced, r.json.data.order_reason, r.json.data.order_status], ['installed', false, 'balance_due', 'delivered']);
  assert.equal(orderRow(fake).status, 'delivered', '완료로 가지 않는다');
  const bal = fake.db.order_payments.filter((x) => x.stage === 'balance');
  assert.equal(bal.length, 1);
  assert.deepEqual([bal[0].order_id, bal[0].amount, bal[0].paid_on || null], [O1, 700000, null]);
  // 완료 보고도 — 보고는 남고 수주는 그대로, 잔금 일정은 더 만들지 않는다
  const rep = await post(fake, `/factory/production-requests/${REQ}/report`, E_OWNER, await withPhoto(fake, { note: '끝' }));
  assert.equal(rep.status, 201, JSON.stringify(rep.json));
  assert.deepEqual([rep.json.data.work_stage, rep.json.data.order_synced, rep.json.data.order_reason], ['done', false, 'balance_due']);
  assert.equal(orderRow(fake).status, 'delivered');
  assert.equal(fake.db.order_payments.filter((x) => x.stage === 'balance').length, 1);
  // 잔금을 받으면 영업 사원이 완료로 바꾼다
  bal[0].paid_on = '2026-12-07';
  const done = await call(fake, `/orders/${O1}`, M_OWNER, { method: 'PATCH', body: { status: 'completed' } });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  assert.equal(orderRow(fake).status, 'completed');
});

test('완료 보고 — 사진은 영업 사원 수주 경로에, 보고 줄은 영업 사원 수주에 (쓴 팩토리 표시), 수주 완료 · 단계 done', async () => {
  const fake = fresh();
  await stage(fake, E_OWNER, 'shipped');
  const up = await upload(fake, E_STAFF); // 팩토리 프로젝트 담당자
  assert.equal(up.status, 201, JSON.stringify(up.json));
  const path = up.json.data.photo_path;
  assert.match(path, new RegExp(`^${M}/${O1}/[0-9a-f-]{36}\\.png$`));
  assert.deepEqual(objectsOf(fake, 'order-report-photos'), [path]);

  const r = await post(fake, `/factory/production-requests/${REQ}/report`, E_STAFF, { note: '설치 끝났습니다', photos: [path] });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const d = r.json.data;
  assert.deepEqual(
    [d.request_id, d.kind, d.note, d.photo_count, d.work_stage, d.order_synced, d.order_status],
    [REQ, 'install_done', '설치 끝났습니다', 1, 'done', true, 'completed']
  );
  assert.ok(d.done_at && d.installed_at);
  const row = fake.db.order_reports[0];
  assert.deepEqual(
    [row.company_id, row.order_id, row.kind, row.reported_by, row.production_request_id, row.factory_company_id, row.photos],
    [M, O1, 'install_done', E_STAFF, REQ, E, [path]]
  );
  assert.equal(orderRow(fake).status, 'completed');
  assert.equal(reqRow(fake).work_stage, 'done');
  // 일지 — 영업 사원 프로젝트에 완료 보고(system), 팩토리 프로젝트에 단계
  assert.deepEqual(logOf(fake, P1).slice(-2), [
    ['order_status', 'system', 'delivered', 'completed'],
    ['report_added', 'system', null, null],
  ]);
  assert.deepEqual(logOf(fake, PF).at(-1), ['request_stage', 'member', 'shipped', 'done']);
  assert.ok(kindsOf(fake, 'production_stage').some((n) => n.dedupe_key.endsWith(':done')));

  // 두 번은 안 된다
  const again = await post(fake, `/factory/production-requests/${REQ}/report`, E_OWNER, {});
  assert.deepEqual([again.status, again.json.code], [409, 'stage_done']);

  // 영업 사원 수주 창 — 팩토리 이름이 붙은 보고 (사진은 서명 주소)
  const list = await call(fake, `/orders/${O1}/reports`, M_OWNER);
  assert.equal(list.status, 200, JSON.stringify(list.json));
  const item = list.json.data.items[0];
  assert.deepEqual([item.kind, item.note, item.factory, item.mine], ['install_done', '설치 끝났습니다', { name: '마바 가구' }, false]);
  assert.equal(item.photo_urls.length, 1);
});

test('완료 보고 — 담당자가 아닌 직원 403 · 남의 사진 경로 422 · 영업 사원 수주가 없으면 409 no_order', async () => {
  const fake = fresh();
  let r = await post(fake, `/factory/production-requests/${REQ}/report`, E_STAFF2, {});
  assert.deepEqual([r.status, r.json.code], [403, 'not_reporter']);
  assert.equal((await upload(fake, E_STAFF2)).status, 403);
  r = await post(fake, `/factory/production-requests/${REQ}/report`, E_OWNER, { photos: [`${E}/${O1}/${xid(1)}.jpg`] });
  assert.equal(r.status, 422);
  r = await post(fake, `/factory/production-requests/${REQ}/report`, E_OWNER, { note: '끝' });
  assert.deepEqual([r.status, r.json.code], [422, 'photo_required']);
  assert.equal(fake.db.order_reports.length, 0);
  fake.db.orders = [];
  r = await post(fake, `/factory/production-requests/${REQ}/report`, E_OWNER, {});
  assert.deepEqual([r.status, r.json.code], [409, 'no_order']);
  assert.equal((await upload(fake, E_OWNER)).status, 409);
});

test('완료 보고 — 받음(단계 없음)에서 바로 올려도 수주 완료 · 설치 완료 때도 찍힌다, 수주 맞추기가 안 돼도 보고는 남는다', async () => {
  const fake = fresh();
  fake.db.order_events.push({ id: xid(60), company_id: M, order_id: O1, kind: 'revive', state: 'pending' });
  const r = await post(fake, `/factory/production-requests/${REQ}/report`, E_OWNER, await withPhoto(fake));
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.deepEqual([r.json.data.work_stage, r.json.data.order_synced, r.json.data.order_reason], ['done', false, 'pending_exists']);
  assert.ok(reqRow(fake).installed_at);
  assert.equal(fake.db.order_reports.length, 1);
  assert.equal(orderRow(fake).status, 'confirmed');
});

// ── 팩토리 목록 ──────────────────────────────────────────────────

test('팩토리 목록 — 받은 의뢰에 단계 · 갈 단계 · 설치 날(영업 사원) · 고객 · 완료 보고, 직원은 단계 단추 없음 · 담당자는 보고', async () => {
  const fake = fresh();
  fake.db.design_schedules.push(
    { id: xid(70), design_id: D1, type: 'installation', status: 'cancelled', scheduled_at: at(-10) },
    { id: S1, design_id: D1, type: 'installation', status: 'scheduled', scheduled_at: at(-48), customer_confirmed_at: at(1), customer_change_requested_at: null }
  );
  await stage(fake, E_OWNER, 'in_production');
  let r = await call(fake, '/factory/production-requests', E_OWNER);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  let it = r.json.data.items[0];
  assert.deepEqual(
    [it.state, it.work_stage, it.next_stages, it.can_stage, it.can_report, it.report],
    ['accepted', 'in_production', ['shipped', 'installed'], true, true, null]
  );
  assert.deepEqual(it.install, { scheduled_at: at(-48), status: 'scheduled', customer_confirmed_at: at(1), customer_change_requested_at: null });
  assert.deepEqual(it.customer, { name: '김가짜', phone: '010-0000-1111', address: '서울시 가짜구 가짜로 1 101동 1001호' });
  // 직원 — 단계 단추 · 보고 없음, 팩토리 프로젝트 담당자는 보고만
  it = (await call(fake, '/factory/production-requests', E_STAFF2)).json.data.items[0];
  assert.deepEqual([it.can_stage, it.can_report], [false, false]);
  it = (await call(fake, '/factory/production-requests', E_STAFF)).json.data.items[0];
  assert.deepEqual([it.can_stage, it.can_report], [false, true]);
  // 완료 보고 뒤
  await post(fake, `/factory/production-requests/${REQ}/report`, E_OWNER, await withPhoto(fake));
  it = (await call(fake, '/factory/production-requests', E_OWNER)).json.data.items[0];
  assert.deepEqual([it.work_stage, it.next_stages, it.can_stage, it.can_report], ['done', [], false, false]);
  assert.equal(it.report.id, fake.db.order_reports[0].id);
  // 팩토리가 끝낸 A/S 보고(as_done)는 같은 의뢰 칸을 써도 「완료 보고」로 치지 않는다 — 나중에 적혀도 설치 완료 보고가 보인다
  const install = fake.db.order_reports[0];
  fake.db.order_reports.push({ ...install, id: xid(71), kind: 'as_done', created_at: at(-1000) });
  it = (await call(fake, '/factory/production-requests', E_OWNER)).json.data.items[0];
  assert.equal(it.report.id, install.id);
});

test('팩토리 목록 — 제작 시작 전(제작 대기)에는 고객 · 설치 날 · 단계가 없다, DB 0097 전에도 없다', async () => {
  let fake = fresh();
  Object.assign(reqRow(fake), { status: 'held', factory_project_id: null, factory_draft_id: null });
  let it = (await call(fake, '/factory/production-requests', E_OWNER)).json.data.items[0];
  assert.equal(it.state, 'held');
  assert.deepEqual(
    [it.customer, it.install, it.report, it.work_stage, it.next_stages, it.can_stage, it.can_report],
    [null, null, null, null, [], false, false]
  );
  assert.ok(!JSON.stringify(it).includes('김가짜'));

  fake = fresh({ stage: false });
  const r = await call(fake, '/factory/production-requests', E_OWNER);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  it = r.json.data.items[0];
  assert.deepEqual([it.state, it.project_id, it.customer, it.work_stage, it.can_stage], ['accepted', PF, null, null, false]);
  assert.ok(!JSON.stringify(r.json).includes('010-0000-1111'));
});

// ── 영업 사원 화면 ───────────────────────────────────────────────

test('영업 사원 의뢰 목록 · 하나 — 받은 팩토리의 단계 · 팩토리 이름 (0097 전이면 단계 null)', async () => {
  let fake = fresh();
  await stage(fake, E_OWNER, 'shipped');
  let list = await call(fake, '/production-requests', M_STAFF);
  assert.equal(list.status, 200, JSON.stringify(list.json));
  let it = list.json.data.items[0];
  assert.deepEqual([it.work_stage, it.factory.name, it.installed_at, it.done_at], ['shipped', '마바 가구', null, null]);
  assert.ok(it.stage_at);
  const one = await call(fake, `/production-requests/${REQ}`, M_OWNER);
  assert.equal(one.status, 200, JSON.stringify(one.json));
  assert.deepEqual([one.json.data.work_stage, one.json.data.factory.name], ['shipped', '마바 가구']);

  fake = fresh({ stage: false });
  list = await call(fake, '/production-requests', M_OWNER);
  assert.equal(list.status, 200, JSON.stringify(list.json));
  it = list.json.data.items[0];
  assert.deepEqual([it.status, it.work_stage, it.stage_at], ['accepted', null, null]);
  assert.equal((await call(fake, `/production-requests/${REQ}`, M_OWNER)).json.data.work_stage, null);
});

test('프로젝트 줄 — 영업 사원은 팩토리 단계를 글로 (설치 날이 없으면 「설치일 정하기」), 팩토리는 단계 단추', async () => {
  const fake = fresh();
  const flow = async (token, id) => {
    const r = await call(fake, '/company/projects', token);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const p = r.json.data.items.find((x) => x.id === id);
    return [p.step, p.next && p.next.key, p.next && p.next.go, p.next && p.next.wait];
  };
  assert.deepEqual(await flow(M_OWNER, P1), ['make', 'install_date', `order:${O1}`, false]);
  // 팩토리 — 받은 설계를 앱으로 보내기 전에는 예전처럼 「받은 설계 열기」, 보낸 뒤 「생산 시작」
  assert.deepEqual((await flow(E_OWNER, PF)).slice(0, 2), ['make', 'factory_design']);
  fake.db.designs.push({ id: xid(10), company_id: E, user_id: E_OWNER, project_id: PF, name: '받은 주방' });
  assert.deepEqual(await flow(E_OWNER, PF), ['make', 'stage_make', 'p-make', false]);
  fake.db.design_schedules.push({ id: S1, design_id: D1, type: 'installation', status: 'scheduled', scheduled_at: at(-48) });
  await stage(fake, E_OWNER, 'in_production');
  assert.deepEqual(await flow(M_OWNER, P1), ['make', 'factory_making', `order:${O1}`, true]);
  assert.deepEqual(await flow(E_OWNER, PF), ['make', 'stage_ship', 'p-make', false]);
  await stage(fake, E_OWNER, 'shipped');
  assert.deepEqual(await flow(M_OWNER, P1), ['install', 'factory_shipped', `order:${O1}`, true]);
  assert.deepEqual(await flow(E_OWNER, PF), ['make', 'stage_install', 'p-make', false]);
  await stage(fake, E_OWNER, 'installed');
  assert.deepEqual(await flow(M_OWNER, P1), ['done', 'factory_report', `order:${O1}`, true]);
  assert.deepEqual(await flow(E_OWNER, PF), ['install', 'stage_report', 'p-make', false]);
  await post(fake, `/factory/production-requests/${REQ}/report`, E_OWNER, await withPhoto(fake));
  assert.deepEqual(await flow(M_OWNER, P1), ['done', null, null, null]);
  assert.deepEqual(await flow(E_OWNER, PF), ['done', null, null, null]);
});

test('받은 팩토리가 이끄는 프로젝트 — 영업 사원 줄에 factory_led(작업 배정 없음), 수주 창 보고 칸은 can_report false (2026-12-07 6차 리허설 F30)', async () => {
  const fake = fresh();
  const row = async (token, id) => {
    const r = await call(fake, '/company/projects', token);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.data.items.find((x) => x.id === id);
  };
  assert.equal((await row(M_OWNER, P1)).factory_led, true);
  // 팩토리 자기 프로젝트에는 없다 — 팩토리가 작업 배정을 한다
  assert.equal((await row(E_OWNER, PF)).factory_led, undefined);
  const reports = await call(fake, `/orders/${O1}/reports`, M_OWNER);
  assert.equal(reports.status, 200, JSON.stringify(reports.json));
  assert.equal(reports.json.data.can_report, false);
  // 받은 의뢰가 아니면(제작 대기) 예전 그대로 — 영업 사원이 배정 · 보고
  reqRow(fake).status = 'held';
  assert.equal((await row(M_OWNER, P1)).factory_led, undefined);
  assert.equal((await call(fake, `/orders/${O1}/reports`, M_OWNER)).json.data.can_report, true);
});

// ── 설치 날 → 팩토리 ─────────────────────────────────────────────

test('설치 날 — 영업 사원이 정하면 받은 팩토리 대표 · 실장에게 production_install (일정 등록 길)', async () => {
  const fake = fresh();
  const r = await post(fake, `/designs/${D1}/schedules`, M_OWNER, {
    items: [{ type: 'installation', scheduled_at: '2026-12-10T01:00:00Z' }],
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const sent = kindsOf(fake, 'production_install');
  assert.deepEqual(sent.map((n) => n.user_id).sort(), [E_OWNER, E_CHIEF].sort());
  assert.ok(sent.every((n) => n.company_id === E && n.title === '설치 날 정해짐'));
  assert.ok(sent.every((n) => !n.body.includes('12') && !n.body.includes('김가짜')), '날짜 · 이름 없음');
});

test('설치 날 — 바꿈 · 취소는 받은 팩토리에, 받은 의뢰가 없는 설계는 보내지 않는다 (고객 「바꿔 주세요」는 없앴다)', async () => {
  const fake = fresh();
  fake.db.design_schedules.push({ id: S1, design_id: D1, type: 'installation', status: 'scheduled', scheduled_at: at(-48) });
  await withFetch(fake, async () => {
    assert.equal(await notifyFactoryOfDesign(ENV, { designId: D1, kind: 'production_install', params: { change: 'moved' }, refId: S1, dedupeSuffix: 'm1' }), 2);
    assert.equal(await notifyFactoryOfDesign(ENV, { designId: D1, kind: 'production_install', params: { change: 'cancelled' }, refId: S1, dedupeSuffix: 'c1' }), 2);
    // 받은 의뢰가 아니면 (제작 대기)
    reqRow(fake).status = 'held';
    assert.equal(await notifyFactoryOfDesign(ENV, { designId: D1, kind: 'production_install', params: { change: 'moved' }, refId: S1, dedupeSuffix: 'm2' }), 0);
    reqRow(fake).status = 'accepted';
    // 그 의뢰의 수주가 다른 설계 수주면 (프로젝트의 다른 품목)
    fake.db.designs.push({ id: xid(80), company_id: M, project_id: P1, name: '붙박이장' });
    assert.equal(await notifyFactoryOfDesign(ENV, { designId: xid(80), kind: 'production_install', params: { change: 'set' }, refId: S1, dedupeSuffix: 's2' }), 0);
  });
  assert.deepEqual(kindsOf(fake, 'production_install').map((n) => n.title).sort(), ['설치 날 바뀜', '설치 날 바뀜', '설치 날 취소', '설치 날 취소']);

  // 고객 「바꿔 주세요」 — 없앴다 (2026-12-07 리허설 F32). 누구에게도 알리지 않는다
  const r = await post(fake, `/me/schedules/${S1}/change`, CUSTOMER, { note: '주말로' });
  assert.deepEqual([r.status, r.json.code], [422, 'change_by_contact']);
  assert.equal(kindsOf(fake, 'install_change').length, 0);
});

// ── 고객 ──────────────────────────────────────────────────────

test('고객 내 프로젝트 — 설치 완료 보고(최신 3개) · 메모 · 사진 서명 주소 · 계약 업체 이름 (팩토리 이름 아님 — 2026-12-07 D10)', async () => {
  const fake = fresh();
  await stage(fake, E_OWNER, 'installed');
  const up = await upload(fake, E_OWNER);
  await post(fake, `/factory/production-requests/${REQ}/report`, E_OWNER, { note: '마감 깔끔', photos: [up.json.data.photo_path] });
  // 영업 사원이 예전에 직접 쓴 보고 · A/S 보고 (A/S 는 싣지 않는다) · 오래된 것들
  for (let i = 0; i < 3; i++)
    fake.db.order_reports.push({ id: xid(90 + i), company_id: M, order_id: O1, kind: 'install_done', note: `옛 ${i}`, photos: [], reported_by: M_OWNER, created_at: at(200 + i) });
  fake.db.order_reports.push({ id: xid(95), company_id: M, order_id: O1, kind: 'as_done', note: 'A/S', photos: [], reported_by: M_OWNER, created_at: at(1) });
  const r = await call(fake, '/me/projects', CUSTOMER);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const p = r.json.data.find((x) => x.id === P1);
  assert.equal(p.reports.length, 3);
  assert.deepEqual([p.reports[0].note, p.reports[0].by], ['마감 깔끔', '가나 인테리어']);
  assert.ok(!JSON.stringify(p.reports).includes('마바 가구'), '팩토리 이름은 고객에게 안 보인다');
  assert.equal(p.reports[0].photos.length, 1);
  assert.match(p.reports[0].photos[0], /order-report-photos/);
  assert.deepEqual(p.reports.slice(1).map((x) => [x.note, x.by]), [['옛 0', '가나 인테리어'], ['옛 1', '가나 인테리어']]);
  assert.deepEqual(Object.keys(p.reports[0]).sort(), ['by', 'created_at', 'note', 'photos']);
  assert.ok(!JSON.stringify(p.reports).includes(E_OWNER), '누른 사람 없음');
});

test('고객 내 프로젝트 — DB 0097 전에도 보고는 보인다 (쓴 팩토리 칸 없이, 업체 이름)', async () => {
  const fake = fresh({ stage: false });
  fake.db.order_reports.push({ id: xid(90), company_id: M, order_id: O1, kind: 'install_done', note: '끝', photos: [], reported_by: M_OWNER, created_at: at(2) });
  const r = await call(fake, '/me/projects', CUSTOMER);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.data.find((x) => x.id === P1).reports, [{ created_at: at(2), note: '끝', photos: [], by: '가나 인테리어' }]);
});

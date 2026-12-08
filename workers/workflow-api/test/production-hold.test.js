/**
 * 제작 의뢰 「제작 대기」 · 제작 시작 (DB 0088) — 2026-12-02 대표님:
 *   「플래너에서 바로 제작 의뢰 … 제작에서 먼저 받아 볼수 있고, 계약금을 받고, 영업사원이 제작 시작(계약금 완료) 시동 걸면 제작 의뢰」.
 *   계약금 전에 의뢰 → 본사 추천 → Manager 고름 → 팩토리 「미리 받기」(held · 미리 보기 사본) → 계약금 뒤 Manager 「제작 시작」(accepted).
 * 0088 전의 길(계약금 뒤 의뢰 · 받으면 바로 accepted)은 production-requests.test.js.
 * 가짜 Supabase 는 test/helpers/distribution-fake.js (0050 · 0088 지킴이 · 제약을 흉내 낸다). 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import {
  runProductionOfferExpiry,
  factoryDraftIdOf,
  PREVIEW_SUFFIX,
} from '../src/production-requests/factory.js';
import { requestDeposit } from '../src/production-requests/manager.js';
import {
  CANCELLABLE,
  HQ_TURN,
  REQUEST_STATUSES,
  STATUS_LABEL,
  holdReady,
  offerState,
  previewDraftIdOf,
} from '../src/production-requests/common.js';
import { QUEUE_STATES } from '../src/production-requests/admin.js';
import { buildMessage, isValidMessage } from '../src/push/messages.js';
import { EVENT_LABEL, eventKind } from '../src/project-history.js';
import { NEWS_LABEL } from '../src/company-inbox.js';
import { createFake, callWorker, withFetch, ENV } from './helpers/distribution-fake.js';
// 설치일 먼저 (2026-12-08) — 제작 의뢰는 설치일(wanted_done_date)이 필수, 앱 설계에 설치 일정이 없으면 시각도
const INSTALL = { wanted_done_date: '2027-01-20', install_time: '10:00' };

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const xid = (n) => `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const ADMIN = uid(1);
const M_OWNER = uid(11);
const M_CHIEF = uid(12); // 영업 사원 업체의 실장 (직책 manager)
const M_STAFF = uid(13);
const M2_OWNER = uid(21);
const E_OWNER = uid(31);
const E_CHIEF = uid(32);
const E_STAFF = uid(33);
const A_OWNER = uid(41);

const PLATFORM = cid(100);
const M = cid(1); // Manager 등급 업체 (영업 사원)
const M2 = cid(2);
const E = cid(3); // Expert 팩토리
const A = cid(4); // Agent 팩토리

const P1 = xid(2); // M 의 프로젝트
const C1 = xid(3);
const D1 = xid(1); // 뒤에 앱으로 보내면 생기는 앱 설계
const O1 = xid(6); // 뒤에 만드는 수주

const DOCS = {
  insurance: { checked_at: '2026-10-01T00:00:00Z', by: ADMIN },
  contract: { checked_at: '2026-10-01T00:00:00Z', by: ADMIN },
};
const partner = (id, name, extra = {}) => ({
  id,
  kind: 'partner',
  name,
  plan: 'expert',
  status: 'active',
  sido: '서울특별시',
  gugun: '강남구',
  ...extra,
});
const svc = (company_id) => ({
  company_id,
  regions: [{ sido: '서울특별시', gugun: '강남구' }],
  items: { sink: 'do', wardrobe: 'do' },
  monthly_limit: 10,
  lead_days: 5,
});
const evaln = (company_id) => ({
  company_id,
  grade: 'A',
  equipment: {},
  staff: {},
  finishes: {},
  design: {},
  install: {},
  price_tier: null,
  docs: DOCS,
  evaluated_at: '2026-10-01T00:00:00Z',
});
const MODEL = {
  format: 'dadam.planner-lite/1',
  id: 'd-kitchen-01',
  projectId: P1,
  name: '시험 주방',
  item: 'sink',
  walls: [{ lines: { floor: [{ libId: 'LB-1' }] } }],
};

/** 계약금 전 — 플래너 설계만 있다 (앱 설계 · 수주 · 수금 없음) */
function tables() {
  return {
    companies: [
      { id: PLATFORM, kind: 'platform', name: '다담 본사', status: 'active' },
      // 다담 공장 — 설치 일정 넣기(schedules.js)가 본사 설계인지 본다 (2026-12-08 설치일 먼저)
      { id: 'c0000000-0000-4000-8000-0000000000f0', kind: 'hq', name: '다담 공장', status: 'active' },
      partner(M, '가나 인테리어', { plan: 'manager' }),
      partner(M2, '다라 인테리어', { plan: 'manager' }),
      partner(E, '마바 가구'),
      partner(A, '사아 공방', { plan: 'agent' }),
    ],
    company_members: [
      { company_id: M, user_id: M_OWNER, role: 'owner', status: 'active' },
      { company_id: M, user_id: M_CHIEF, role: 'manager', status: 'active' },
      { company_id: M, user_id: M_STAFF, role: 'staff', status: 'active' },
      { company_id: M2, user_id: M2_OWNER, role: 'owner', status: 'active' },
      { company_id: E, user_id: E_OWNER, role: 'owner', status: 'active' },
      { company_id: E, user_id: E_CHIEF, role: 'manager', status: 'active' },
      { company_id: E, user_id: E_STAFF, role: 'staff', status: 'active' },
      { company_id: A, user_id: A_OWNER, role: 'owner', status: 'active' },
    ],
    company_service_settings: [svc(E), svc(A)],
    company_evaluations: [evaln(E), evaln(A)],
    planner_drafts: [
      {
        company_id: M,
        id: 'd-kitchen-01',
        name: '시험 주방',
        item: 'sink',
        model: MODEL,
        rev: 3,
        summary: { walls: 1, modules: 9, projectId: P1 },
        discarded_at: null,
        created_by: M_OWNER,
      },
      {
        company_id: M,
        id: 'd-closet-02',
        name: '시험 붙박이장',
        item: 'wardrobe',
        model: { id: 'd-closet-02', name: '시험 붙박이장' },
        rev: 1,
        summary: { walls: 1, modules: 4 },
        discarded_at: null,
        created_by: M_OWNER,
      },
    ],
    designs: [],
    customers: [{ id: C1, company_id: M, user_id: null, name: '시험 고객', phone: null }],
    projects: [{ id: P1, company_id: M, customer_id: C1, title: '시험 주방 프로젝트', status: 'active' }],
    orders: [],
    order_payments: [],
  };
}

const HOUR = 3600 * 1000;
const NOW = Date.parse('2026-12-02T03:00:00Z');
// 시계를 세워 둔다 — 화면 길(accept · decline …)은 nowMs 없이 Date.now() 를 쓴다. 날짜가 지나면 「답할 시간(24시간)이 지났습니다」로 깨졌다 (2026-12-03 CI)
mock.timers.enable({ apis: ['Date'], now: NOW });
const fresh = (extra = {}) => createFake({ tables: tables(), admins: [ADMIN], nowMs: NOW, ...extra });
const call = (fake, path, token, opts) => callWorker(worker, fake, path, token, opts);
const post = (fake, path, token, body) => call(fake, path, token, { method: 'POST', body });
const kindsOf = (fake, kind) => fake.db.notification_outbox.filter((n) => n.kind === kind);
const logOf = (fake, projectId) =>
  fake.db.project_events
    .filter((e) => e.project_id === projectId)
    .map((e) => [e.type, e.actor_kind, e.actor_user_id, e.subject_id]);
const reqRow = (fake, id) => fake.db.production_requests.find((r) => r.id === id);
const draftOf = (fake, companyId, id) =>
  fake.db.planner_drafts.find((d) => d.company_id === companyId && d.id === id) || null;

/** 의뢰 내기 → 추천(ids) → 고르기(E) — 의뢰 id */
async function chosen(fake, { draft = 'd-kitchen-01', ids = [E, A], pick = E } = {}) {
  const made = await post(fake, '/production-requests', M_OWNER, { ...INSTALL, 
    draft_id: draft,
    note: '상판은 따로 발주합니다',
    sido: '서울특별시',
    gugun: '강남구',
  });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const id = made.json.data.id;
  const rec = await post(fake, `/admin/production-requests/${id}/recommend`, ADMIN, { company_ids: ids });
  assert.equal(rec.status, 201, JSON.stringify(rec.json));
  const ch = await post(fake, `/production-requests/${id}/choose`, M_OWNER, { company_id: pick });
  assert.equal(ch.status, 200, JSON.stringify(ch.json));
  return id;
}
/** … → 팩토리 미리 받기 — 의뢰 id */
async function held(fake, opts) {
  const id = await chosen(fake, opts);
  const acc = await post(fake, `/factory/production-requests/${id}/accept`, E_OWNER);
  assert.equal(acc.status, 200, JSON.stringify(acc.json));
  assert.equal(acc.json.data.status, 'held');
  return id;
}
/** 앱으로 보내고(앱 설계) 계약을 만들어 계약금 줄을 넣는다 — paidOn 이 없으면 입금 전 */
function contract(fake, { paidOn = null, by = 'design' } = {}) {
  if (by === 'design')
    fake.db.designs.push({
      id: D1,
      company_id: M,
      project_id: null,
      name: '시험 주방',
      source: 'planner-lite',
      source_ref: 'd-kitchen-01',
    });
  fake.db.orders.push({
    id: O1,
    company_id: M,
    design_id: by === 'design' ? D1 : null,
    project_id: by === 'project' ? P1 : null,
    status: 'confirmed',
  });
  fake.db.order_payments.push({ id: xid(8), order_id: O1, stage: 'deposit', amount: 300000, paid_on: paidOn });
}

// ── 처음부터 끝까지 ─────────────────────────────────────────────

test('흐름 — 계약금 전에 의뢰 → 추천 → 고름 → 팩토리 미리 받기(제작 대기) → 계약금 → 영업 사원 제작 시작 → 팩토리 프로젝트 · 정식 사본', async () => {
  const fake = fresh();
  assert.equal(await withFetch(fake, () => holdReady(ENV)), true);
  // 1) 계약금 · 수주 · 앱 설계가 없어도 의뢰를 낸다
  const id = await chosen(fake);
  assert.equal(reqRow(fake, id).design_id, null);
  assert.equal(reqRow(fake, id).project_id, null); // 앱 설계가 없으면 프로젝트는 잇지 않는다 (예전 그대로)

  // 2) 팩토리 실장이 미리 받기 → 제작 대기. 팩토리 고객 · 프로젝트는 아직 없다
  const acc = await post(fake, `/factory/production-requests/${id}/accept`, E_CHIEF);
  assert.equal(acc.status, 200, JSON.stringify(acc.json));
  assert.deepEqual(acc.json.data, {
    request_id: id,
    status: 'held',
    customer_id: null,
    project_id: null,
    draft_id: null,
    preview_draft_id: previewDraftIdOf(id),
  });
  const row = reqRow(fake, id);
  assert.deepEqual(
    [row.status, row.factory_company_id, row.factory_project_id, row.factory_draft_id, row.preview_draft_id],
    ['held', E, null, null, previewDraftIdOf(id)]
  );
  assert.equal(fake.db.projects.filter((p) => p.company_id === E).length, 0);
  assert.equal(fake.db.customers.filter((c) => c.company_id === E).length, 0);
  const rec = fake.db.production_recommendations.find((r) => r.request_id === id && r.company_id === E);
  assert.deepEqual([rec.chosen, rec.response, rec.responded_by], [true, 'accepted', E_CHIEF]);
  // 미리 보기 사본 — 팩토리의 플래너 설계로, 이름 뒤 「(미리 보기)」, 영업 사원의 프로젝트는 싣지 않는다
  const pv = draftOf(fake, E, previewDraftIdOf(id));
  assert.equal(pv.name, `시험 주방${PREVIEW_SUFFIX}`);
  assert.equal(pv.model.id, previewDraftIdOf(id));
  assert.equal(pv.model.name, `시험 주방${PREVIEW_SUFFIX}`);
  assert.ok(!('projectId' in pv.model) && !('projectId' in pv.summary));
  assert.deepEqual(pv.model.walls, MODEL.walls);
  assert.deepEqual([pv.rev, pv.created_by, pv.discarded_at], [1, E_CHIEF, null]);
  assert.equal(draftOf(fake, E, factoryDraftIdOf(id)), null);
  // 영업 사원 대표 · 실장에게 「미리 받음」
  assert.deepEqual(
    kindsOf(fake, 'production_answered').map((n) => [n.user_id, n.title]).sort(),
    [
      [M_OWNER, '제작 의뢰 미리 받음'],
      [M_CHIEF, '제작 의뢰 미리 받음'],
    ].sort()
  );
  assert.equal(
    kindsOf(fake, 'production_answered')[0].body,
    '고른 팩토리가 제작 의뢰를 미리 받았습니다. 계약금을 받은 뒤 제작 시작을 눌러 주세요.'
  );

  // 3) 두 번 눌러도 같다 (알림도 한 번)
  const again = await post(fake, `/factory/production-requests/${id}/accept`, E_OWNER);
  assert.deepEqual([again.status, again.json.data.status, again.json.data.preview_draft_id], [200, 'held', previewDraftIdOf(id)]);
  assert.equal(kindsOf(fake, 'production_answered').length, 2);

  // 4) 화면 값 — 영업 사원: 제작 대기 · 계약금 전 · 거둘 수 있다. 팩토리: 미리 보기 설계 · 기한 없음 · 못 받음만
  const mine = (await call(fake, '/production-requests', M_STAFF)).json.data.items[0];
  assert.deepEqual(
    [mine.status, mine.label, mine.expires_at, mine.deposit_paid, mine.can_start, mine.can_cancel, mine.factory.name],
    ['held', '제작 대기', null, false, false, false, '마바 가구']
  );
  const mineOwner = (await call(fake, `/production-requests/${id}`, M_OWNER)).json.data;
  assert.deepEqual(
    [mineOwner.status, mineOwner.deposit_paid, mineOwner.can_start, mineOwner.can_cancel, mineOwner.can_choose],
    ['held', false, true, true, false]
  );
  assert.deepEqual(mineOwner.offers.map((o) => [o.name, o.state]), [['마바 가구', 'held']]);
  const offer = (await call(fake, '/factory/production-requests', E_OWNER)).json.data.items[0];
  assert.deepEqual(
    [offer.id, offer.state, offer.can_act, offer.can_decline, offer.expires_at, offer.preview_draft_id, offer.project_id, offer.draft_id],
    [id, 'held', false, true, null, previewDraftIdOf(id), null, null]
  );
  assert.equal(offer.note, '상판은 따로 발주합니다');
  assert.deepEqual(offer.design, { name: '시험 주방', walls: 1, modules: 9 });
  const staffOffer = (await call(fake, '/factory/production-requests', E_STAFF)).json.data.items[0];
  assert.deepEqual([staffOffer.state, staffOffer.can_decline, staffOffer.preview_draft_id], ['held', false, previewDraftIdOf(id)]);
  // 본사 — 「기다림」 목록
  const waiting = (await call(fake, '/admin/production-requests?state=waiting', ADMIN)).json.data.items;
  assert.deepEqual(waiting.map((i) => [i.id, i.status, i.label, i.can_recommend]), [[id, 'held', '제작 대기', false]]);

  // 5) 제작 대기에는 답 기한이 없다 — 24시간이 지나도 그대로
  fake.setNow(NOW + 30 * HOUR);
  assert.deepEqual(await withFetch(fake, () => runProductionOfferExpiry(ENV, { nowMs: NOW + 30 * HOUR })), {
    expired: 0,
    closed: 0,
    failed: 0,
  });
  assert.equal(reqRow(fake, id).status, 'held');

  // 6) 제작 시작 — 계약금 전에는 409 (수주 없음 · 입금 전), 직원은 403, 남의 업체는 404
  let st = await post(fake, `/production-requests/${id}/start`, M_OWNER);
  assert.deepEqual([st.status, st.json.code], [409, 'deposit_required']);
  assert.match(st.json.message, /계약금을 받은 수주가 있어야 제작을 시작할 수 있습니다/);
  contract(fake);
  st = await post(fake, `/production-requests/${id}/start`, M_OWNER);
  assert.deepEqual([st.status, st.json.code], [409, 'deposit_required']);
  assert.match(st.json.message, /계약금 입금을 적어야 제작을 시작할 수 있습니다/);
  assert.equal((await post(fake, `/production-requests/${id}/start`, M_STAFF)).status, 403);
  assert.equal((await post(fake, `/production-requests/${id}/start`, M2_OWNER)).status, 404);
  assert.equal((await post(fake, `/production-requests/${id}/start`, E_OWNER)).status, 404);
  assert.equal(reqRow(fake, id).status, 'held');

  // 7) 계약금 받은 날을 적은 뒤 — 영업 사원 실장이 제작 시작
  fake.db.order_payments[0].paid_on = '2026-12-03';
  assert.equal((await call(fake, '/production-requests', M_OWNER)).json.data.items[0].deposit_paid, true);
  st = await post(fake, `/production-requests/${id}/start`, M_CHIEF);
  assert.equal(st.status, 200, JSON.stringify(st.json));
  assert.deepEqual(st.json.data, { id, status: 'accepted' });
  const done = reqRow(fake, id);
  const project = fake.db.projects.find((p) => p.id === done.factory_project_id);
  assert.deepEqual([done.status, done.factory_company_id, done.factory_draft_id], ['accepted', E, factoryDraftIdOf(id)]);
  assert.deepEqual([project.company_id, project.title, project.status], [E, '가나 인테리어 제작 의뢰 · 싱크대', 'active']);
  const customer = fake.db.customers.find((c) => c.id === project.customer_id);
  assert.deepEqual([customer.company_id, customer.name, customer.phone], [E, '가나 인테리어', null]);
  // 정식 사본 — 팩토리 프로젝트에 이어지고, 만든 사람은 미리 받은 팩토리 사람. 미리 보기는 버린 설계로
  const copy = draftOf(fake, E, factoryDraftIdOf(id));
  assert.deepEqual([copy.name, copy.model.projectId, copy.summary.projectId, copy.created_by], ['시험 주방', project.id, project.id, E_CHIEF]);
  assert.ok(draftOf(fake, E, previewDraftIdOf(id)).discarded_at);
  // 팩토리 대표 · 실장에게 「제작 시작」
  const started = kindsOf(fake, 'production_offered').filter((n) => n.title === '제작 시작');
  assert.deepEqual(started.map((n) => n.user_id).sort(), [E_OWNER, E_CHIEF].sort());
  assert.equal(started[0].body, '미리 받은 싱크대 제작 의뢰가 시작됐습니다. 프로젝트에서 받은 설계를 열어 주세요.');
  // 팩토리 프로젝트 일지 — 영업 사원 이름은 싣지 않는다 (system)
  assert.deepEqual(logOf(fake, project.id), [
    ['project_created', 'system', null, project.id],
    ['request_received', 'system', null, id],
  ]);

  // 8) 두 번 눌러도 같다, 시작한 의뢰는 못 거둔다, 팩토리 화면은 받은 의뢰로
  const twice = await post(fake, `/production-requests/${id}/start`, M_OWNER);
  assert.deepEqual([twice.status, twice.json.data], [200, { id, status: 'accepted' }]);
  assert.equal(fake.db.projects.filter((p) => p.company_id === E).length, 1);
  const cancel = await post(fake, `/production-requests/${id}/cancel`, M_OWNER);
  assert.deepEqual([cancel.status, cancel.json.code], [409, 'not_cancellable']);
  const after = (await call(fake, '/factory/production-requests', E_OWNER)).json.data.items[0];
  assert.deepEqual(
    [after.state, after.project_id, after.draft_id, after.preview_draft_id, after.can_decline],
    ['accepted', project.id, factoryDraftIdOf(id), null, false]
  );
  const late = await post(fake, `/factory/production-requests/${id}/decline`, E_OWNER, {});
  assert.deepEqual([late.status, late.json.code], [409, 'not_open']);
  const mineDone = (await call(fake, '/production-requests', M_OWNER)).json.data.items[0];
  assert.deepEqual([mineDone.status, mineDone.label, mineDone.can_start, mineDone.deposit_paid], ['accepted', '제작 요청 완료', false, null]);
});

test('프로젝트 일지 — 프로젝트에 이어진 의뢰는 미리 받음(system) · 제작 시작(누른 사람)을 적는다', async () => {
  const fake = fresh();
  // 앱으로 보낸 설계가 프로젝트에 이어져 있다 → 의뢰도 그 프로젝트에 이어진다
  fake.db.designs.push({ id: D1, company_id: M, project_id: P1, name: '시험 주방', source: 'planner-lite', source_ref: 'd-kitchen-01' });
  const id = await held(fake);
  assert.equal(reqRow(fake, id).project_id, P1);
  fake.db.orders.push({ id: O1, company_id: M, design_id: null, project_id: P1, status: 'confirmed' });
  fake.db.order_payments.push({ id: xid(8), order_id: O1, stage: 'deposit', amount: 1, paid_on: '2026-12-03' });
  const st = await post(fake, `/production-requests/${id}/start`, M_OWNER);
  assert.equal(st.status, 200, JSON.stringify(st.json));
  // 앱 설계에 설치 일정이 없어 의뢰의 설치일로 넣었다 (2026-12-08 설치일 먼저)
  assert.deepEqual(logOf(fake, P1), [
    ['schedule_added', 'member', M_OWNER, fake.db.design_schedules[0].id],
    ['request_created', 'member', M_OWNER, id],
    ['request_recommended', 'admin', ADMIN, id],
    ['request_chosen', 'member', M_OWNER, id],
    ['request_held', 'system', null, id],
    ['request_started', 'member', M_OWNER, id],
  ]);
  // 일지 글 · 소식 글
  assert.equal(EVENT_LABEL.request_started, '제작 요청 완료 (계약금 완료)');
  assert.equal(NEWS_LABEL.request_held, '팩토리가 제작 의뢰를 미리 받았습니다 (제작 대기)');
  for (const type of ['request_held', 'request_started'])
    assert.deepEqual(eventKind({ type, subject_type: 'request', subject_id: id, payload: {} }), {
      kind: type,
      ref: id,
      go: 'p-make',
    });
});

// ── 계약금 찾기 ─────────────────────────────────────────────────

test('계약금 — 의뢰 뒤에 이어진 앱 설계 · 프로젝트의 수주에서도 찾는다 (취소된 수주 · 남의 업체 수주는 세지 않는다)', async () => {
  // 설계로 이어진 수주
  let fake = fresh();
  let id = await held(fake);
  contract(fake, { paidOn: '2026-12-03', by: 'design' });
  assert.deepEqual(await withFetch(fake, () => requestDeposit(ENV, reqRow(fake, id))), { paid: true, orders: 1 });
  // 플래너 설계에 적힌 프로젝트(summary.projectId)의 수주
  fake = fresh();
  id = await held(fake);
  contract(fake, { paidOn: '2026-12-03', by: 'project' });
  assert.deepEqual(await withFetch(fake, () => requestDeposit(ENV, reqRow(fake, id))), { paid: true, orders: 1 });
  assert.equal((await post(fake, `/production-requests/${id}/start`, M_OWNER)).status, 200);
  // 취소된 수주 · 남의 업체 수주 · 프로젝트가 없는 설계
  fake = fresh();
  id = await held(fake, { draft: 'd-closet-02' });
  fake.db.orders.push(
    { id: O1, company_id: M, design_id: null, project_id: P1, status: 'confirmed' }, // 다른 설계의 프로젝트
    { id: xid(7), company_id: M2, design_id: null, project_id: P1, status: 'confirmed' }
  );
  fake.db.order_payments.push(
    { id: xid(8), order_id: O1, stage: 'deposit', amount: 1, paid_on: '2026-12-03' },
    { id: xid(9), order_id: xid(7), stage: 'deposit', amount: 1, paid_on: '2026-12-03' }
  );
  assert.deepEqual(await withFetch(fake, () => requestDeposit(ENV, reqRow(fake, id))), { paid: false, orders: 0 });
  fake = fresh();
  id = await held(fake);
  contract(fake, { paidOn: '2026-12-03', by: 'project' });
  fake.db.orders[0].status = 'cancelled';
  const st = await post(fake, `/production-requests/${id}/start`, M_OWNER);
  assert.deepEqual([st.status, st.json.code], [409, 'deposit_required']);
  // 잔금 줄만 받은 것은 계약금이 아니다
  fake = fresh();
  id = await held(fake);
  contract(fake, { by: 'project' });
  fake.db.order_payments.push({ id: xid(9), order_id: O1, stage: 'balance', amount: 1, paid_on: '2026-12-03' });
  assert.deepEqual(await withFetch(fake, () => requestDeposit(ENV, reqRow(fake, id))), { paid: false, orders: 1 });
});

// ── 제작 대기에서 돌아가기 ─────────────────────────────────────

test('제작 시작 — 제작 대기가 아닌 의뢰는 409 not_held (답 기다림 · 추천 도착 · 거둠)', async () => {
  const fake = fresh();
  const id = await chosen(fake);
  contract(fake, { paidOn: '2026-12-03' });
  let st = await post(fake, `/production-requests/${id}/start`, M_OWNER);
  assert.deepEqual([st.status, st.json.code, st.json.details.status], [409, 'not_held', 'chosen']);
  await post(fake, `/production-requests/${id}/cancel`, M_OWNER);
  st = await post(fake, `/production-requests/${id}/start`, M_OWNER);
  assert.deepEqual([st.status, st.json.code], [409, 'not_held']);
  assert.equal(fake.db.projects.filter((p) => p.company_id === E).length, 0);
});

test('못 받음 — 제작 대기 중에도 팩토리가 돌려보낸다 (기한 없음) → 본사 차례 · 미리 보기 치움 · 다른 팩토리로 다시', async () => {
  const fake = fresh();
  const id = await held(fake);
  fake.setNow(NOW + 72 * HOUR); // 24시간이 한참 지났어도
  assert.equal((await post(fake, `/factory/production-requests/${id}/decline`, E_STAFF, {})).status, 403);
  const dec = await call(fake, `/factory/production-requests/${id}/decline`, E_OWNER, {
    method: 'POST',
    body: { reason: '그 달 물량이 찼습니다' },
  });
  assert.equal(dec.status, 200, JSON.stringify(dec.json));
  assert.deepEqual(dec.json.data, { request_id: id, status: 'declined' });
  const row = reqRow(fake, id);
  assert.deepEqual([row.status, row.factory_company_id], ['declined', E]);
  assert.ok(HQ_TURN.includes(row.status));
  const rec = fake.db.production_recommendations.find((r) => r.request_id === id && r.company_id === E);
  assert.deepEqual([rec.response, rec.reason, rec.responded_by], ['declined', '그 달 물량이 찼습니다', E_OWNER]);
  assert.ok(draftOf(fake, E, previewDraftIdOf(id)).discarded_at);
  assert.deepEqual(
    kindsOf(fake, 'production_answered').map((n) => n.title).sort(),
    ['제작 의뢰 못 받음', '제작 의뢰 못 받음', '제작 의뢰 미리 받음', '제작 의뢰 미리 받음']
  );
  // 팩토리 화면 — 못 받음, 의뢰 내용은 가린다
  const offer = (await call(fake, '/factory/production-requests', E_OWNER)).json.data.items[0];
  assert.deepEqual([offer.state, offer.note, offer.design, offer.preview_draft_id, offer.can_decline], ['declined', null, null, null, false]);
  // 돌려보낸 뒤 다시 받기 · 시작은 안 된다
  assert.deepEqual((await post(fake, `/factory/production-requests/${id}/accept`, E_OWNER)).json.code, 'not_open');
  contract(fake, { paidOn: '2026-12-03' });
  assert.deepEqual((await post(fake, `/production-requests/${id}/start`, M_OWNER)).json.code, 'not_held');
  // 본사가 다른 팩토리로 다시 추천 (돌려보낸 곳은 다시 못 넣는다) → 고름 → 미리 받기 → 제작 시작
  const bad = await post(fake, `/admin/production-requests/${id}/recommend`, ADMIN, { company_ids: [E] });
  assert.equal(bad.status, 422);
  const again = await post(fake, `/admin/production-requests/${id}/recommend`, ADMIN, { company_ids: [A] });
  assert.equal(again.status, 201, JSON.stringify(again.json));
  assert.equal((await post(fake, `/production-requests/${id}/choose`, M_OWNER, { company_id: A })).status, 200);
  const acc = await post(fake, `/factory/production-requests/${id}/accept`, A_OWNER);
  assert.deepEqual([acc.status, acc.json.data.status], [200, 'held']);
  const st = await post(fake, `/production-requests/${id}/start`, M_OWNER);
  assert.equal(st.status, 200, JSON.stringify(st.json));
  assert.equal(reqRow(fake, id).factory_company_id, A);
  assert.equal(fake.db.projects.filter((p) => p.company_id === A).length, 1);
  assert.equal(fake.db.projects.filter((p) => p.company_id === E).length, 0);
  // 고른 기록 — 돌려보낸 곳 · 시작한 곳
  const detail = (await call(fake, `/production-requests/${id}`, M_OWNER)).json.data;
  assert.deepEqual(detail.offers.map((o) => [o.name, o.state]), [
    ['마바 가구', 'declined'],
    ['사아 공방', 'accepted'],
  ]);
});

test('거두기 — 제작 대기 중에도 거둔다 → 미리 받은 팩토리에 알림 · 미리 보기 치움 · 그 뒤 받기 · 시작은 409', async () => {
  const fake = fresh();
  const id = await held(fake);
  assert.equal((await post(fake, `/production-requests/${id}/cancel`, M_STAFF)).status, 403);
  const c = await post(fake, `/production-requests/${id}/cancel`, M_CHIEF);
  assert.deepEqual([c.status, c.json.data], [200, { id, status: 'cancelled' }]);
  const row = reqRow(fake, id);
  assert.deepEqual([row.status, row.factory_company_id], ['cancelled', null]);
  assert.ok(draftOf(fake, E, previewDraftIdOf(id)).discarded_at);
  const notes = kindsOf(fake, 'production_cancelled');
  assert.deepEqual(notes.map((n) => n.user_id).sort(), [E_OWNER, E_CHIEF].sort());
  assert.equal(notes[0].body, '의뢰한 업체가 미리 받은 싱크대 제작 의뢰를 거뒀습니다. 제작 대기가 풀렸습니다.');
  // 팩토리 화면 — 거둠 (미리 받은 줄의 답은 그대로지만 의뢰 줄이 거둠을 안다), 의뢰 내용은 가린다
  const offer = (await call(fake, '/factory/production-requests', E_OWNER)).json.data.items[0];
  assert.deepEqual([offer.state, offer.note, offer.design, offer.preview_draft_id, offer.can_decline], ['cancelled', null, null, null, false]);
  for (const [path, who] of [
    [`/factory/production-requests/${id}/accept`, E_OWNER],
    [`/factory/production-requests/${id}/decline`, E_OWNER],
  ]) {
    const r = await post(fake, path, who, {});
    assert.deepEqual([r.status, r.json.code], [409, 'not_open'], path);
  }
  contract(fake, { paidOn: '2026-12-03' });
  assert.deepEqual((await post(fake, `/production-requests/${id}/start`, M_OWNER)).json.code, 'not_held');
  // 거둔 뒤에는 같은 설계로 새 의뢰를 낸다
  assert.equal((await post(fake, '/production-requests', M_OWNER, { ...INSTALL, draft_id: 'd-kitchen-01' })).status, 201);
});

test('제작 시작 — 의뢰 잠금에 지면(그사이 팩토리가 돌려보냄) 만든 고객 · 프로젝트를 지우고 409', async () => {
  let fake;
  fake = createFake({
    tables: tables(),
    admins: [ADMIN],
    nowMs: NOW,
    before: (method, table, params, body) => {
      if (method === 'PATCH' && table === 'production_requests' && body && body.status === 'accepted') {
        const row = fake.db.production_requests.find((x) => `eq.${x.id}` === params.get('id'));
        row.status = 'declined';
      }
      return null;
    },
  });
  const id = await held(fake);
  contract(fake, { paidOn: '2026-12-03' });
  const st = await post(fake, `/production-requests/${id}/start`, M_OWNER);
  assert.deepEqual([st.status, st.json.code], [409, 'not_open']);
  assert.equal(fake.db.projects.filter((p) => p.company_id === E).length, 0);
  assert.equal(fake.db.customers.filter((c) => c.company_id === E).length, 0);
  assert.equal(draftOf(fake, E, factoryDraftIdOf(id)), null);
  assert.equal(kindsOf(fake, 'production_offered').filter((n) => n.title === '제작 시작').length, 0);
});

test('미리 받기 — 미리 보기 사본이 안 만들어져도 제작 대기는 된다, 다시 누르면 사본만 만든다 · 설계가 없는 의뢰는 사본 없이', async () => {
  let failOnce = true;
  let fake;
  fake = createFake({
    tables: tables(),
    admins: [ADMIN],
    nowMs: NOW,
    before: (method, table, params, body) => {
      if (failOnce && method === 'POST' && table === 'planner_drafts' && body && String(body.id).startsWith('pv-')) {
        failOnce = false;
        return new Response(JSON.stringify({ code: '57014', message: 'timeout' }), { status: 500 });
      }
      return null;
    },
  });
  const id = await chosen(fake);
  const acc = await post(fake, `/factory/production-requests/${id}/accept`, E_OWNER);
  assert.deepEqual([acc.status, acc.json.data.status, acc.json.data.preview_draft_id], [200, 'held', null]);
  assert.equal(reqRow(fake, id).preview_draft_id, null);
  let offer = (await call(fake, '/factory/production-requests', E_OWNER)).json.data.items[0];
  assert.deepEqual([offer.state, offer.preview_draft_id], ['held', null]);
  const again = await post(fake, `/factory/production-requests/${id}/accept`, E_OWNER);
  assert.deepEqual([again.status, again.json.data.preview_draft_id], [200, previewDraftIdOf(id)]);
  assert.equal(reqRow(fake, id).preview_draft_id, previewDraftIdOf(id));
  offer = (await call(fake, '/factory/production-requests', E_OWNER)).json.data.items[0];
  assert.equal(offer.preview_draft_id, previewDraftIdOf(id));
  // 팩토리가 미리 보기를 스스로 버렸으면 열 것이 없다
  draftOf(fake, E, previewDraftIdOf(id)).discarded_at = '2026-12-02T05:00:00Z';
  offer = (await call(fake, '/factory/production-requests', E_OWNER)).json.data.items[0];
  assert.equal(offer.preview_draft_id, null);
});

// ── DB 지킴이 (가짜가 0088 과 같게 막는다) ───────────────────────

test('지킴이 — 제작 대기에서는 팩토리 프로젝트 · 정식 사본을 못 적고, 미리 보기 사본은 한 번, 미리 받은 답은 못 받음으로만 고친다', async () => {
  const fake = fresh();
  const id = await held(fake);
  const patch = (table, query, body) =>
    withFetch(fake, () =>
      fetch(`${ENV.SUPABASE_URL}/rest/v1/${table}?${query}`, { method: 'PATCH', body: JSON.stringify(body) })
    );
  for (const body of [
    { factory_project_id: P1 },
    { factory_draft_id: 'pr-x1234' },
    { preview_draft_id: 'pv-other-1' },
    { status: 'expired' },
    { status: 'recommended', factory_company_id: null },
    { factory_company_id: A },
  ]) {
    const r = await patch('production_requests', `id=eq.${id}`, body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  const rec = fake.db.production_recommendations.find((r) => r.request_id === id && r.company_id === E);
  for (const response of ['declined', 'expired', 'cancelled']) {
    const r = await patch('production_recommendations', `id=eq.${rec.id}`, { response });
    assert.equal(r.status, 400, response); // 의뢰가 아직 제작 대기다
  }
  assert.equal(reqRow(fake, id).status, 'held');
});

// ── 0088 전 ─────────────────────────────────────────────────────

test('0088 적용 전 — 제작 대기를 쓰지 않는다: 계약금 뒤에만 의뢰, 받으면 바로 accepted, 제작 시작은 409 not_held', async () => {
  const fake = fresh({ hold: false });
  assert.equal(await withFetch(fake, () => holdReady(ENV)), false);
  const early = await post(fake, '/production-requests', M_OWNER, { ...INSTALL, draft_id: 'd-kitchen-01' });
  assert.deepEqual([early.status, early.json.code], [409, 'deposit_required']);
  contract(fake, { paidOn: '2026-12-01' });
  const id = await chosen(fake);
  const st = await post(fake, `/production-requests/${id}/start`, M_OWNER);
  assert.deepEqual([st.status, st.json.code], [409, 'not_held']);
  const acc = await post(fake, `/factory/production-requests/${id}/accept`, E_OWNER);
  assert.equal(acc.status, 200, JSON.stringify(acc.json));
  assert.deepEqual([acc.json.data.status, acc.json.data.draft_id], ['accepted', factoryDraftIdOf(id)]);
  assert.equal(reqRow(fake, id).status, 'accepted');
  assert.equal(draftOf(fake, E, previewDraftIdOf(id)), null);
  const mine = (await call(fake, '/production-requests', M_OWNER)).json.data.items[0];
  assert.deepEqual([mine.status, mine.can_start, mine.deposit_paid], ['accepted', false, null]);
});

// ── 순수 값 ─────────────────────────────────────────────────────

test('값 — 상태 목록 · 글 · 본사 목록 · 고른 줄의 상태 · 사본 id', () => {
  assert.ok(REQUEST_STATUSES.includes('held'));
  assert.equal(STATUS_LABEL.held, '제작 대기');
  assert.ok(CANCELLABLE.includes('held'));
  assert.ok(!HQ_TURN.includes('held'));
  assert.ok(QUEUE_STATES.waiting.includes('held'));
  const id = xid(77);
  assert.equal(previewDraftIdOf(id.toUpperCase()), `pv-${id}`);
  assert.match(previewDraftIdOf(id), /^[A-Za-z0-9][A-Za-z0-9-]{3,80}$/);
  assert.notEqual(previewDraftIdOf(id), factoryDraftIdOf(id));
  // 고른 줄의 상태 — 의뢰 줄이 정본
  const rec = (extra = {}) => ({ chosen: true, round: 1, company_id: E, response: null, ...extra });
  const req = (status, extra = {}) => ({ status, round: 1, factory_company_id: E, ...extra });
  assert.equal(offerState(rec(), req('chosen')), 'open');
  assert.equal(offerState(rec(), req('held')), 'held'); // 답 기록이 빠졌어도
  assert.equal(offerState(rec({ response: 'accepted' }), req('held')), 'held');
  assert.equal(offerState(rec({ response: 'accepted' }), req('accepted')), 'accepted');
  assert.equal(offerState(rec({ response: 'accepted' }), req('declined')), 'declined');
  assert.equal(offerState(rec({ response: 'accepted' }), req('cancelled', { factory_company_id: null })), 'cancelled');
  assert.equal(offerState(rec({ response: 'accepted' }), req('recommended', { round: 2, factory_company_id: null })), 'cancelled');
  assert.equal(offerState(rec({ response: 'accepted' }), null), 'accepted');
  assert.equal(offerState(rec({ response: 'declined' }), req('held', { round: 2, factory_company_id: A })), 'declined');
  assert.equal(offerState(rec({ chosen: false }), req('held')), null);
});

test('알림 글 — 미리 받음 · 제작 시작 · 미리 받은 뒤 거둠 (이름 · 메모 없음, 종류는 그대로)', () => {
  const cases = [
    [
      'production_answered',
      { answer: 'held' },
      '제작 의뢰 미리 받음',
      '고른 팩토리가 제작 의뢰를 미리 받았습니다. 계약금을 받은 뒤 제작 시작을 눌러 주세요.',
      '/segan/me.html#production-requests',
    ],
    [
      'production_offered',
      { item: 'wardrobe', started: true },
      '제작 시작',
      '미리 받은 붙박이장 제작 의뢰가 시작됐습니다. 프로젝트에서 받은 설계를 열어 주세요.',
      '/segan/me.html#factory-requests',
    ],
    [
      'production_offered',
      { item: '시험 고객', started: true },
      '제작 시작',
      '미리 받은 제작 의뢰가 시작됐습니다. 프로젝트에서 받은 설계를 열어 주세요.',
      '/segan/me.html#factory-requests',
    ],
    [
      'production_cancelled',
      { item: 'sink', held: true },
      '제작 의뢰 거둠',
      '의뢰한 업체가 미리 받은 싱크대 제작 의뢰를 거뒀습니다. 제작 대기가 풀렸습니다.',
      '/segan/me.html#factory-requests',
    ],
  ];
  for (const [kind, params, title, body, url] of cases) {
    const m = buildMessage(kind, params);
    assert.deepEqual(m, { title, body, url }, `${kind} ${JSON.stringify(params)}`);
    assert.ok(isValidMessage(m));
  }
  // started 가 true 가 아니면 예전 글 그대로
  assert.equal(buildMessage('production_offered', { item: 'sink', started: 'yes' }).title, '새 제작 의뢰');
});

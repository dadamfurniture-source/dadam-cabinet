/**
 * 제작 의뢰 — 설치일이 바뀌면 제작 시작 전이면 고른 팩토리에 다시 묻는다 (DB 0104 · src/production-requests/install-sync.js).
 *   2026-12-08 대표님 「설치일에 따라 팩토리 상황에 대한 제작의뢰 승인 여부 달라질 수 있으니 제작의뢰 전 설치일 확정」
 *   → 답 「의뢰 창에서 필수」(1단계 — production-requests.test.js) · 「제작 시작 전이면 다시 답」(여기).
 * 가짜 Supabase 는 test/helpers/distribution-fake.js (0104 지킴이를 흉내 낸다 — reask 옵션). 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { runProductionOfferExpiry, runProductionOfferReminder } from '../src/production-requests/factory.js';
import { kstDayOf, syncInstallToRequests } from '../src/production-requests/install-sync.js';
import { buildMessage, isValidMessage } from '../src/push/messages.js';
import { EVENT_LABEL, eventKind } from '../src/project-history.js';
import { NEWS_LABEL } from '../src/company-inbox.js';
import { createFake, callWorker, withFetch, ENV } from './helpers/distribution-fake.js';

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const xid = (n) => `d0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const M_OWNER = uid(11);
const M_STAFF = uid(13);
const E_OWNER = uid(31);
const E_CHIEF = uid(32);
const E_STAFF = uid(33);

const HQ = cid(99);
const M = cid(1); // 영업 사원 (Manager 등급)
const E = cid(3); // 고른 팩토리

const REQ = xid(1);
const P1 = xid(2);
const C1 = xid(3);
const D1 = xid(4);
const REC = xid(8);
const S1 = xid(9); // 설치 일정
const PV = `pv-${REQ}`;

const NOW = Date.parse('2026-12-09T03:00:00Z');
mock.timers.enable({ apis: ['Date'], now: NOW });
const at = (h) => new Date(NOW - h * 3600 * 1000).toISOString();
const plus24 = new Date(NOW + 24 * 3600 * 1000).toISOString();

const partner = (id, name, plan) => ({ id, kind: 'partner', name, plan, status: 'active', sido: '서울특별시', gugun: '강남구' });

/** 제작 대기(held) — 팩토리가 미리 받았고 계약금 전. 설치 일정 2027-01-20 10:00 (한국) */
function tables(status = 'held') {
  const held = status === 'held';
  return {
    companies: [
      { id: HQ, kind: 'hq', name: '다담 공장', status: 'active' },
      partner(M, '가나 인테리어', 'manager'),
      partner(E, '마바 가구', 'expert'),
    ],
    company_members: [
      { company_id: M, user_id: M_OWNER, role: 'owner', status: 'active' },
      { company_id: M, user_id: M_STAFF, role: 'staff', status: 'active' },
      { company_id: E, user_id: E_OWNER, role: 'owner', status: 'active' },
      { company_id: E, user_id: E_CHIEF, role: 'manager', status: 'active' },
      { company_id: E, user_id: E_STAFF, role: 'staff', status: 'active' },
    ],
    customers: [{ id: C1, company_id: M, user_id: null, name: '김가짜', phone: '010-0000-1111' }],
    projects: [{ id: P1, company_id: M, customer_id: C1, title: '시험 주방', status: 'active', assignee_id: M_STAFF, created_at: at(100) }],
    designs: [{ id: D1, company_id: M, user_id: M_OWNER, project_id: P1, name: '시험 주방', source: 'planner-lite', source_ref: 'd-kitchen-01' }],
    planner_drafts: [
      { company_id: M, id: 'd-kitchen-01', name: '시험 주방', item: 'sink', model: { id: 'd-kitchen-01' }, rev: 3, created_by: M_OWNER, discarded_at: null },
      { company_id: E, id: PV, name: '시험 주방 (미리 보기)', item: 'sink', model: { id: PV }, rev: 1, created_by: E_OWNER, discarded_at: null },
    ],
    design_schedules: [
      { id: S1, design_id: D1, type: 'installation', status: 'scheduled', scheduled_at: '2027-01-20T01:00:00Z', created_at: at(90) },
    ],
    production_requests: [
      {
        id: REQ,
        company_id: M,
        draft_id: 'd-kitchen-01',
        draft_rev: 3,
        design_id: D1,
        project_id: P1,
        item: 'sink',
        note: null,
        sido: '서울특별시',
        gugun: '강남구',
        wanted_done_date: '2027-01-20',
        status,
        round: 1,
        hq_note: null,
        factory_company_id: ['chosen', 'held', 'accepted'].includes(status) ? E : null,
        factory_project_id: null,
        factory_draft_id: null,
        preview_draft_id: held ? PV : null,
        created_by: M_OWNER,
        created_at: at(90),
        updated_at: at(60),
        status_at: at(60),
        work_stage: null,
        stage_at: null,
        installed_at: null,
        done_at: null,
        install_changed_at: null,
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
        chosen: status !== 'recommended',
        chosen_at: status !== 'recommended' ? at(20) : null,
        expires_at: status !== 'recommended' ? at(-4) : null,
        response: held ? 'accepted' : null,
        reason: null,
        responded_at: held ? at(19) : null,
        responded_by: held ? E_OWNER : null,
        created_at: at(80),
      },
    ],
    profiles: [],
  };
}

function fresh({ status = 'held', ...opts } = {}) {
  const t = tables(status);
  if (opts.reask === false) for (const r of t.production_requests) delete r.install_changed_at;
  return createFake({ tables: t, nowMs: NOW, ...opts });
}
const call = (fake, path, token, opts) => callWorker(worker, fake, path, token, opts);
const move = (fake, scheduled_at) => call(fake, `/schedules/${S1}`, M_OWNER, { method: 'PATCH', body: { scheduled_at } });
const reqRow = (fake) => fake.db.production_requests.find((r) => r.id === REQ);
const recRow = (fake) => fake.db.production_recommendations.find((r) => r.id === REC);
const kindsOf = (fake, kind) => fake.db.notification_outbox.filter((n) => n.kind === kind);

test('kstDayOf — 일정 시각을 한국 날짜로 (자정 넘김)', () => {
  assert.equal(kstDayOf('2027-01-24T16:00:00Z'), '2027-01-25');
  assert.equal(kstDayOf('2027-01-24T14:59:00Z'), '2027-01-24');
  assert.equal(kstDayOf('없음'), null);
});

test('제작 대기 중 설치일을 옮기면 — 의뢰는 새 설치일로 답 기다림, 추천 줄은 미리 받은 답을 비우고 기한 24시간 새로, 팩토리 대표 · 실장에게 다시 묻는 알림', async () => {
  const fake = fresh();
  const r = await move(fake, '2027-01-25T01:00:00Z');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const req = reqRow(fake);
  assert.deepEqual([req.status, req.wanted_done_date, req.factory_company_id, req.preview_draft_id], ['chosen', '2027-01-25', E, PV]);
  assert.equal(req.install_changed_at, new Date(NOW).toISOString());
  const rec = recRow(fake);
  assert.deepEqual([rec.response, rec.responded_at, rec.responded_by, rec.chosen_at, rec.expires_at], [null, null, null, new Date(NOW).toISOString(), plus24]);
  const sent = kindsOf(fake, 'production_offered');
  assert.deepEqual(sent.map((n) => n.user_id).sort(), [E_CHIEF, E_OWNER].sort());
  assert.ok(sent.every((n) => n.title === '설치일 바뀜 — 다시 답해 주세요' && !n.body.includes('김가짜')));
  const ev = fake.db.project_events.filter((e) => e.type === 'request_reasked');
  assert.deepEqual(ev.map((e) => [e.project_id, e.actor_kind, e.from_status, e.to_status]), [[P1, 'system', 'held', 'chosen']]);
  // 팩토리 목록 — 다시 답할 수 있다 (기한 24시간)
  const list = await call(fake, '/factory/production-requests', E_OWNER);
  assert.equal(list.status, 200, JSON.stringify(list.json));
  const item = list.json.data.items.find((x) => x.id === REQ);
  assert.deepEqual([item.state, item.can_act, item.wanted_done_date, item.expires_at], ['open', true, '2027-01-25', plus24]);
});

test('다시 물은 뒤 — 팩토리가 다시 미리 받으면 제작 대기, 영업 사원에게 다시 알린다 (같은 사본)', async () => {
  const fake = fresh();
  await move(fake, '2027-01-25T01:00:00Z');
  const before = kindsOf(fake, 'production_answered').length;
  const r = await call(fake, `/factory/production-requests/${REQ}/accept`, E_OWNER, { method: 'POST', body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([r.json.data.status, r.json.data.preview_draft_id], ['held', PV]);
  assert.deepEqual([reqRow(fake).status, recRow(fake).response], ['held', 'accepted']);
  assert.ok(kindsOf(fake, 'production_answered').length > before, '다시 미리 받음 알림');
});

test('다시 물은 뒤 — 못 받음이면 본사로(declined) · 미리 보기 사본을 치운다', async () => {
  const fake = fresh();
  await move(fake, '2027-01-25T01:00:00Z');
  const r = await call(fake, `/factory/production-requests/${REQ}/decline`, E_OWNER, { method: 'POST', body: { reason: '그 주는 꽉 참' } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([reqRow(fake).status, recRow(fake).response, recRow(fake).reason], ['declined', 'declined', '그 주는 꽉 참']);
  assert.ok(fake.db.planner_drafts.find((d) => d.id === PV).discarded_at, '사본 치움');
});

test('다시 물은 뒤 — 24시간 답이 없으면 답 없음(expired) · 사본을 치우고, 12시간 남음 알림도 새 기한으로 다시 한 번', async () => {
  const fake = fresh();
  await move(fake, '2027-01-25T01:00:00Z');
  await withFetch(fake, async () => {
    const reminded = await runProductionOfferReminder(ENV, { nowMs: NOW + 12 * 3600 * 1000 });
    assert.equal(reminded.reminded, 1);
    const out = await runProductionOfferExpiry(ENV, { nowMs: NOW + 24 * 3600 * 1000 + 1000 });
    assert.equal(out.expired, 1);
  });
  assert.deepEqual([reqRow(fake).status, recRow(fake).response], ['expired', 'expired']);
  assert.ok(fake.db.planner_drafts.find((d) => d.id === PV).discarded_at);
});

test('답 기다림(chosen) 중 설치일을 옮기면 — 설치일만 바뀌고 기한이 새로 24시간, 다시 묻는 알림', async () => {
  const fake = fresh({ status: 'chosen' });
  const r = await move(fake, '2027-01-26T01:00:00Z');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([reqRow(fake).status, reqRow(fake).wanted_done_date], ['chosen', '2027-01-26']);
  assert.deepEqual([recRow(fake).response, recRow(fake).expires_at], [null, plus24]);
  assert.equal(kindsOf(fake, 'production_offered').length, 2);
});

test('본사 차례 · 추천 도착이면 설치일만 따라 바꾼다 — 팩토리 알림 없음', async () => {
  const fake = fresh({ status: 'recommended' });
  const r = await move(fake, '2027-01-26T01:00:00Z');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([reqRow(fake).status, reqRow(fake).wanted_done_date], ['recommended', '2027-01-26']);
  assert.equal(kindsOf(fake, 'production_offered').length, 0);
  assert.equal(fake.db.project_events.filter((e) => e.type === 'request_reasked').length, 0);
});

test('제작 시작(accepted) 뒤에는 의뢰를 건드리지 않는다 — 알림만 (production_install)', async () => {
  const fake = fresh({ status: 'accepted' });
  const p = fake.db.production_requests[0];
  Object.assign(p, { factory_project_id: xid(6) });
  const r = await move(fake, '2027-01-26T01:00:00Z');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([reqRow(fake).status, reqRow(fake).wanted_done_date], ['accepted', '2027-01-20']);
  assert.equal(kindsOf(fake, 'production_offered').length, 0);
});

test('같은 날 안에서 시각만 옮기면 · 취소하면 그대로', async () => {
  const fake = fresh();
  assert.equal((await move(fake, '2027-01-20T05:00:00Z')).status, 200);
  assert.deepEqual([reqRow(fake).status, recRow(fake).response], ['held', 'accepted']);
  const c = await call(fake, `/schedules/${S1}`, M_OWNER, { method: 'PATCH', body: { status: 'cancelled' } });
  assert.equal(c.status, 200, JSON.stringify(c.json));
  assert.deepEqual([reqRow(fake).status, reqRow(fake).wanted_done_date], ['held', '2027-01-20']);
});

test('DB 0104 전이면 — 일정은 옮겨지고 의뢰는 그대로 (지킴이가 막는다)', async () => {
  const fake = fresh({ reask: false });
  const r = await move(fake, '2027-01-25T01:00:00Z');
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual([reqRow(fake).status, reqRow(fake).wanted_done_date], ['held', '2027-01-20']);
  assert.equal(kindsOf(fake, 'production_offered').length, 0);
  await withFetch(fake, async () => {
    const out = await syncInstallToRequests(ENV, null, { design: fake.db.designs[0], at: '2027-01-25T01:00:00Z' });
    assert.equal(out.skipped, 'db');
  });
});

test('가짜 지킴이 — 설치일을 안 바꾸고 held → chosen 은 막히고, 설치일이 안 바뀐 추천 줄 기한도 못 바꾼다', async () => {
  const fake = fresh();
  const patch = (table, id, body) =>
    fake.fetch(`${ENV.SUPABASE_URL}/rest/v1/${table}?id=eq.${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify(body),
    });
  assert.equal((await patch('production_requests', REQ, { status: 'chosen' })).status >= 400, true);
  assert.equal((await patch('production_recommendations', REC, { expires_at: plus24 })).status >= 400, true);
});

test('알림 글 · 일지 이름', () => {
  const m = buildMessage('production_offered', { item: 'sink', reask: true });
  assert.ok(isValidMessage(m));
  assert.equal(m.title, '설치일 바뀜 — 다시 답해 주세요');
  assert.match(m.body, /싱크대 제작 의뢰의 설치일이 바뀌었습니다/);
  assert.equal(EVENT_LABEL.request_reasked, '설치일이 바뀌어 팩토리에 다시 물었습니다');
  assert.equal(NEWS_LABEL.request_reasked, EVENT_LABEL.request_reasked);
  assert.equal(eventKind({ type: 'request_reasked', subject_type: 'request', subject_id: REQ, payload: {} }).go, 'p-make');
});

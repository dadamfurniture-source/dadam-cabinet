/**
 * 고객 전용 링크 (src/customer-link.js · DB 0099) · 실측 담당자 알림 (measure_visit — src/company-project-visits.js).
 * 2026-12-04 대표님 「고객 링크는 별도로 고객 전용으로 고객 확인서와 진행 사항 알 수 있도록」 (전체 워크플로우 4차).
 *
 * 고정하는 것
 *   1) DB 0099 전 — 링크 만들기 · 닫기 409 db_pending, 보기 ready false, 공개 화면은 같은 404, 실측 알림은 조용히 건너뜀
 *   2) 만들기 — 대표 · 실장 · 담당자만, 주소는 한 번 (fragment #t=), DB 에는 64자 해시만, 새로 만들면 앞 링크는 닫힌다
 *   3) 공개 화면 — 모양 · 가린 이름 · 전화 · 주소 없음, 단계 띠 · 실측 / 설치 · 확인서 · 보고, 연 때는 10분에 한 번
 *   4) 닫힘 · 모르는 토큰 · 휴지통 프로젝트 → 같은 404, 다른 프로젝트의 확인서 · 일정 → 404
 *   5) 확인서 — 공개 확인서와 같은 본문 · PIN · 잠금 · 답 (알림 · 일지 그대로)
 *   6) 설치 날 — 「이 날 좋아요」 · 「바꿔 주세요」 (업체 알림 그대로)
 *   7) 실측 알림 — 잡힘 · 바뀜 · 갈 사람 · 내일 실측(하루 한 번, :d-1)
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { clearLiveCache } from '../src/project-live.js';
import {
  OPEN_STAMP_MS,
  clearCustomerLinkCache,
  linkUntilOf,
  publicProjectView,
  stepsOf,
} from '../src/customer-link.js';
import { runMeasureReminder, isMeasureRemindTime, MEASURE_REMIND_UTC } from '../src/company-project-visits.js';
import { buildMessage, isValidMessage, NOTIFICATION_KINDS } from '../src/push/messages.js';
import { hashAccessPin, hashCustomerLinkToken } from '../src/share.js';
import { sha256Hex } from '../src/util/hash.js';
import { ENV, createFake, callWorker, withFetch } from './helpers/distribution-fake.js';

ENV.PUBLIC_BASE_URL = 'https://dadam.test/';

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
  clearLiveCache();
  clearCustomerLinkCache();
});

const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const A = cid(1);
const B = cid(2);
const OWNER = uid(11);
const STAFF = uid(13); // P1 의 담당자
const STAFF2 = uid(14);
const OWNER_B = uid(21);
const CUS = rid(1);
const P1 = rid(11);
const P2 = rid(12);
const PB = rid(15);
const D1 = rid(21);
const D2 = rid(22);
const D3 = rid(23); // P1 의 두 번째 설계 (PIN 확인서)
const SNAP = rid(31);
const DOC1 = rid(41);
const DOC2 = rid(42); // P2 의 확인서
const DOC_PIN = rid(43);
const DOC_OLD = rid(44); // D1 의 옛 판 (새 판에 밀림)
const S1 = rid(51); // P1 설치
const S2 = rid(52); // P2 설치
const O1 = rid(61);
const V1 = rid(71);

const FAR = '2099-01-05T05:00:00.000Z';
const PII = { name: '홍길동', phone: '010-1234-5678', address: '서울시 가짜구 가짜로 1' };
const SNAP_HASH = 'abcdef0123456789';

const snapshot = {
  id: SNAP,
  rev: 2,
  content_hash: SNAP_HASH,
  item_count: 1,
  module_count: 2,
  panel_count: 5,
  design_payload: {
    items: [
      {
        categoryId: 'sink',
        labelName: '싱크대',
        w: 3200,
        h: 2400,
        d: 650,
        specs: {},
        modules: [{ pos: 'lower', type: 'sink', name: '개수대', w: 1000, h: 870, d: 600, doorCount: 1 }],
      },
    ],
  },
  bom_payload: { materials: [] },
  hardware_payload: { hardware: [] },
  quote_payload: { items: [], subtotal: 0, vat: 0, total: 0, range: null, skipped: [] },
};

async function docRow(id, designId, extra = {}) {
  return {
    id,
    design_id: designId,
    snapshot_id: SNAP,
    doc_type: 'customer_confirmation',
    rev: 1,
    doc_no: `DD-20261204-T${id.slice(-2)}-CC-r1`,
    title: '주방 확인서',
    customer_name: PII.name,
    customer_name_masked: '홍*동',
    status: 'issued',
    decision: null,
    decided_at: null,
    expires_at: FAR,
    superseded_by: null,
    share_token_hash: null,
    content_hash: await sha256Hex(`${SNAP_HASH}|customer_confirmation|1`),
    access_pin_hash: null,
    pin_fail_count: 0,
    pin_locked_at: null,
    render_payload: { quote: snapshot.quote_payload },
    view_count: 0,
    first_viewed_at: null,
    created_at: '2026-12-02T01:00:00.000Z',
    ...extra,
  };
}

async function tables({ links = true } = {}) {
  const project = (id, company, extra = {}) => ({
    id,
    company_id: company,
    customer_id: CUS,
    title: '예시 주방',
    status: 'active',
    created_at: '2026-11-01T00:00:00Z',
    assignee_id: null,
    trashed_at: null,
    ...extra,
  });
  const t = {
    companies: [
      { id: A, kind: 'partner', name: '가나 팩토리', plan: 'agent', status: 'active' },
      { id: B, kind: 'partner', name: '다라 가구', plan: 'expert', status: 'active' },
    ],
    company_members: [
      { company_id: A, user_id: OWNER, role: 'owner', status: 'active' },
      { company_id: A, user_id: STAFF, role: 'staff', status: 'active' },
      { company_id: A, user_id: STAFF2, role: 'staff', status: 'active' },
      { company_id: B, user_id: OWNER_B, role: 'owner', status: 'active' },
    ],
    profiles: [
      { id: OWNER, name: '가대표' },
      { id: STAFF, name: '나직원' },
      { id: STAFF2, name: '다직원' },
    ],
    customers: [{ id: CUS, company_id: A, name: PII.name, phone: PII.phone, address: PII.address, user_id: null }],
    projects: [project(P1, A, { assignee_id: STAFF }), project(P2, A), project(PB, B)],
    designs: [
      { id: D1, company_id: A, project_id: P1, user_id: OWNER },
      { id: D2, company_id: A, project_id: P2, user_id: OWNER },
      { id: D3, company_id: A, project_id: P1, user_id: OWNER },
    ],
    design_snapshots: [snapshot],
    design_documents: [
      await docRow(DOC_OLD, D1, { status: 'superseded', superseded_by: DOC1, created_at: '2026-12-01T01:00:00.000Z' }),
      await docRow(DOC1, D1),
      await docRow(DOC2, D2),
      await docRow(DOC_PIN, D3, { access_pin_hash: await hashAccessPin(ENV, DOC_PIN, '4321'), created_at: '2026-12-03T01:00:00.000Z' }),
    ],
    design_schedules: [
      { id: S1, design_id: D1, type: 'installation', status: 'scheduled', scheduled_at: '2026-12-20T01:00:00.000Z', customer_confirmed_at: null, customer_confirmed_by: null, customer_change_requested_at: null, customer_change_by: null, customer_change_note: null },
      { id: S2, design_id: D2, type: 'installation', status: 'scheduled', scheduled_at: '2026-12-21T01:00:00.000Z' },
    ],
    orders: [{ id: O1, project_id: P1, company_id: A, status: 'in_production', order_no: 'SO-20261201-AAAA', ordered_at: '2026-12-01T00:00:00Z', created_at: '2026-12-01T00:00:00Z' }],
    order_reports: [
      { id: rid(81), order_id: O1, company_id: A, kind: 'install_done', note: '설치 끝', photos: ['o1/a.jpg'], created_at: '2026-12-03T00:00:00Z', factory_company_id: null },
    ],
    project_visits: [
      { id: V1, company_id: A, project_id: P1, kind: 'measure', status: 'scheduled', scheduled_at: '2026-12-10T05:00:00.000Z', assignee_id: null, assignee_name: null, note: '메모', done_at: null, created_at: '2026-12-01T00:00:00Z' },
    ],
    document_access_log: [],
    design_cad_artifacts: [],
  };
  if (links) t.project_customer_links = [];
  return t;
}

async function fakeOf(opts = {}) {
  return createFake({ tables: await tables(opts), nowMs: Date.parse('2026-12-04T03:00:00Z') });
}

const call = (fake, method, path, token, body) => callWorker(worker, fake, path, token, { method, body });
const tokenOf = (url) => url.split('#t=')[1];
const outbox = (fake, kind) => fake.db.notification_outbox.filter((r) => !kind || r.kind === kind);
const events = (fake, type) => fake.db.project_events.filter((e) => e.type === type);

async function newLink(fake, user = OWNER, project = P1) {
  const r = await call(fake, 'POST', `/company/projects/${project}/customer-link`, user, {});
  assert.equal(r.status, 201, r.json && r.json.message);
  return tokenOf(r.json.data.url);
}

// ── 1) DB 0099 전 ─────────────────────────────────────────────

test('0099 전 — 만들기 · 닫기 409 db_pending, 보기 ready false, 공개 화면은 같은 404', async () => {
  const fake = await fakeOf({ links: false });
  const made = await call(fake, 'POST', `/company/projects/${P1}/customer-link`, OWNER, {});
  assert.equal(made.status, 409);
  assert.equal(made.json.code, 'db_pending');
  const closed = await call(fake, 'POST', `/company/projects/${P1}/customer-link/close`, OWNER, {});
  assert.equal(closed.status, 409);
  assert.equal(closed.json.code, 'db_pending');
  const got = await call(fake, 'GET', `/company/projects/${P1}/customer-link`, STAFF2);
  assert.equal(got.status, 200);
  assert.deepEqual(got.json.data, { ready: false, live: null, can_manage: false });
  const pub = await call(fake, 'POST', '/public/project', null, { token: 'x'.repeat(43) });
  assert.equal(pub.status, 404);
  assert.match(pub.json.message, /^링크가 없습니다/);
  const conf = await call(fake, 'POST', `/public/project/confirmations/${DOC1}`, null, { token: 'x'.repeat(43) });
  assert.equal(conf.status, 404);
  assert.match(conf.json.message, /^링크가 없습니다/);
});

// ── 2) 만들기 · 보기 · 닫기 ───────────────────────────────────

test('만들기 — 주소는 fragment 로 한 번, DB 에는 64자 해시만 · 일지 · 앞 링크는 닫힌다', async () => {
  const fake = await fakeOf();
  const r = await call(fake, 'POST', `/company/projects/${P1}/customer-link`, OWNER, {});
  assert.equal(r.status, 201);
  assert.deepEqual(Object.keys(r.json.data).sort(), ['created_at', 'url']);
  assert.match(r.json.data.url, /^https:\/\/dadam\.test\/segan\/customer\.html#t=[A-Za-z0-9_-]{43}$/);
  const token = tokenOf(r.json.data.url);
  const [row] = fake.db.project_customer_links;
  assert.equal(row.token_hash, await hashCustomerLinkToken(ENV, token));
  assert.match(row.token_hash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(fake.db).includes(token), '평문 토큰은 DB 어디에도 없다');
  assert.equal(row.company_id, A);
  assert.equal(row.project_id, P1);
  assert.equal(row.created_by, OWNER);
  assert.equal(events(fake, 'customer_link_created').length, 1);
  assert.equal(events(fake, 'customer_link_created')[0].actor_user_id, OWNER);
  assert.deepEqual(events(fake, 'customer_link_created')[0].payload, { replaced: false });

  // 담당자가 다시 만들면 앞 링크는 닫힌다 → 옛 토큰은 404
  const again = await newLink(fake, STAFF);
  assert.notEqual(again, token);
  const live = fake.db.project_customer_links.filter((l) => !l.closed_at);
  assert.equal(live.length, 1);
  assert.equal(fake.db.project_customer_links.find((l) => l.id === row.id).closed_by, STAFF);
  assert.equal((await call(fake, 'POST', '/public/project', null, { token })).status, 404);
  assert.equal((await call(fake, 'POST', '/public/project', null, { token: again })).status, 200);
  assert.deepEqual(events(fake, 'customer_link_created')[1].payload, { replaced: true });
  // 토큰은 주소 · 쿼리에 실리지 않는다
  assert.ok(fake.calls.every((c) => !String(c.query || '').includes(again)));
});

test('누가 — 담당자 아닌 직원 403, 남의 업체 · 휴지통 프로젝트 404, 보기는 구성원 누구나 (토큰 없음)', async () => {
  const fake = await fakeOf();
  const no = await call(fake, 'POST', `/company/projects/${P1}/customer-link`, STAFF2, {});
  assert.equal(no.status, 403);
  assert.equal(no.json.code, 'not_allowed');
  assert.equal((await call(fake, 'POST', `/company/projects/${PB}/customer-link`, OWNER, {})).status, 404);
  assert.equal((await call(fake, 'POST', `/company/projects/not-a-uuid/customer-link`, OWNER, {})).status, 404);

  const token = await newLink(fake);
  const got = await call(fake, 'GET', `/company/projects/${P1}/customer-link`, STAFF2);
  assert.equal(got.status, 200);
  assert.equal(got.json.data.ready, true);
  assert.equal(got.json.data.can_manage, false);
  assert.deepEqual(Object.keys(got.json.data.live).sort(), ['created_at', 'created_by_name', 'last_opened_at']);
  assert.equal(got.json.data.live.created_by_name, '가대표');
  assert.equal(got.json.data.live.last_opened_at, null);
  assert.ok(!JSON.stringify(got.json).includes(token));
  assert.ok(!JSON.stringify(got.json).includes(fake.db.project_customer_links[0].token_hash));
  assert.equal((await call(fake, 'POST', `/company/projects/${P1}/customer-link/close`, STAFF2, {})).status, 403);

  // 휴지통에 넣으면 업체 쪽 · 고객 쪽 모두 404
  fake.db.projects.find((p) => p.id === P1).trashed_at = '2026-12-04T00:00:00Z';
  assert.equal((await call(fake, 'GET', `/company/projects/${P1}/customer-link`, OWNER)).status, 404);
  const pub = await call(fake, 'POST', '/public/project', null, { token });
  assert.equal(pub.status, 404);
  assert.match(pub.json.message, /^링크가 없습니다/);
});

test('닫기 — 닫으면 같은 404, 다시 닫으면 closed false, 일지 한 줄', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  const r = await call(fake, 'POST', `/company/projects/${P1}/customer-link/close`, STAFF, {});
  assert.equal(r.status, 200);
  assert.equal(r.json.data.closed, true);
  assert.ok(r.json.data.closed_at);
  assert.equal(events(fake, 'customer_link_closed').length, 1);
  const again = await call(fake, 'POST', `/company/projects/${P1}/customer-link/close`, STAFF, {});
  assert.deepEqual(again.json.data, { closed: false, closed_at: null });
  assert.equal(events(fake, 'customer_link_closed').length, 1);
  const pub = await call(fake, 'POST', '/public/project', null, { token });
  assert.equal(pub.status, 404);
  const got = await call(fake, 'GET', `/company/projects/${P1}/customer-link`, OWNER);
  assert.deepEqual(got.json.data, { ready: true, live: null, can_manage: true });
});

// ── 3) 공개 화면 ──────────────────────────────────────────────

test('공개 화면 — 모양 · 가린 이름 · 단계 띠 · 실측 / 설치 · 확인서(설계마다 새 판) · 보고, 전화 · 주소 없음', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  const r = await call(fake, 'POST', '/public/project', null, { token });
  assert.equal(r.status, 200, r.json && r.json.message);
  assert.equal(r.headers.get('Cache-Control'), 'no-store, private');
  const d = r.json.data;
  assert.deepEqual(Object.keys(d).sort(), ['company', 'confirmations', 'link_until', 'project', 'reports', 'schedules', 'steps']);
  assert.deepEqual(d.company, { name: '가나 팩토리' });
  assert.deepEqual(d.project, { title: '예시 주방', stage: 'order', stage_label: '수주', customer_name_masked: '홍*동' });
  // 고객 단계 띠 — 업체 띠를 고객 말로 (2026-12-07 D3). 수주가 생산 중이면 「제작」
  assert.deepEqual(
    d.steps.map((s) => [s.key, s.label, s.done, s.current]),
    [
      ['consult', '상담', true, false],
      ['measure', '실측', true, false],
      ['design', '설계', true, false],
      ['quote', '확인서', true, false],
      ['contract', '계약', true, false],
      ['make', '제작', true, true],
      ['install', '설치', false, false],
      ['done', '완료', false, false],
    ]
  );
  assert.deepEqual(d.schedules.measure, { scheduled_at: '2026-12-10T05:00:00.000Z' });
  assert.deepEqual(d.schedules.install, {
    id: S1,
    scheduled_at: '2026-12-20T01:00:00.000Z',
    status: 'scheduled',
    confirmed_at: null,
    change_requested_at: null,
  });
  // 설계마다 가장 새 살아 있는 확인서 — 옛 판 · 다른 프로젝트 것은 없다
  assert.deepEqual(
    d.confirmations.map((c) => [c.id, c.status, c.pin_required]),
    [
      [DOC_PIN, 'sent', true],
      [DOC1, 'sent', false],
    ]
  );
  assert.deepEqual(Object.keys(d.confirmations[0]).sort(), ['decided_at', 'expires_at', 'id', 'pin_required', 'sent_at', 'status', 'title']);
  assert.equal(d.reports.length, 1);
  assert.equal(d.reports[0].note, '설치 끝');
  assert.equal(d.reports[0].by, '가나 팩토리');
  assert.equal(d.reports[0].photos.length, 1);
  assert.match(d.reports[0].photos[0], /order-report-photos\/o1\/a\.jpg/);
  const text = JSON.stringify(d);
  for (const v of [PII.name, PII.phone, PII.address, '메모']) assert.ok(!text.includes(v), v);
  assert.ok(fake.db.project_customer_links[0].last_opened_at, '연 때를 적는다');
});

test('공개 화면 — 모르는 토큰 · 빈 본문 · 이상한 토큰은 같은 404', async () => {
  const fake = await fakeOf();
  await newLink(fake);
  for (const body of [{ token: 'A'.repeat(43) }, {}, { token: 12 }, { token: 'a b' }, undefined]) {
    const r = await call(fake, 'POST', '/public/project', null, body);
    assert.equal(r.status, 404, JSON.stringify(body));
    assert.equal(r.json.message, '링크가 없습니다. 업체에 새 링크를 요청해 주세요.');
  }
});

test('연 때 — 10분에 한 번까지만 다시 적는다', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  const t0 = Date.parse('2026-12-04T05:00:00Z');
  const opened = () => fake.db.project_customer_links[0].last_opened_at;
  await withFetch(fake, () => publicProjectView(ENV, { body: { token }, nowMs: t0 }));
  assert.equal(opened(), new Date(t0).toISOString());
  await withFetch(fake, () => publicProjectView(ENV, { body: { token }, nowMs: t0 + OPEN_STAMP_MS - 1 }));
  assert.equal(opened(), new Date(t0).toISOString());
  await withFetch(fake, () => publicProjectView(ENV, { body: { token }, nowMs: t0 + OPEN_STAMP_MS }));
  assert.equal(opened(), new Date(t0 + OPEN_STAMP_MS).toISOString());
});

// ── 5) 확인서 ─────────────────────────────────────────────────

test('확인서 — 링크의 프로젝트 것만, 공개 확인서와 같은 본문 · 첫 열람 일지 · 열람 수', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  const other = await call(fake, 'POST', `/public/project/confirmations/${DOC2}`, null, { token });
  assert.equal(other.status, 404);
  assert.equal(other.json.message, '확인서를 찾을 수 없습니다');
  const r = await call(fake, 'POST', `/public/project/confirmations/${DOC1}`, null, { token });
  assert.equal(r.status, 200, r.json && r.json.message);
  assert.deepEqual(Object.keys(r.json.data).sort(), ['company_name', 'decision', 'doc_no', 'expires_at', 'exterior_glb_url', 'html', 'title']);
  assert.equal(r.json.data.company_name, '가나 팩토리'); // 보낸 업체 이름 (리허설 F42)
  assert.match(r.json.data.html, /설계 확인서/);
  const doc = fake.db.design_documents.find((x) => x.id === DOC1);
  assert.equal(doc.view_count, 1);
  assert.equal(doc.status, 'viewed');
  assert.equal(events(fake, 'quote_viewed').length, 1);
  assert.equal(events(fake, 'quote_viewed')[0].actor_kind, 'customer');
  // 옛 판(새 판에 밀린 것)은 공개 확인서처럼 410
  assert.equal((await call(fake, 'POST', `/public/project/confirmations/${DOC_OLD}`, null, { token })).status, 410);
});

test('확인서 PIN — 없으면 401, 틀리면 401 · 실패 수, 맞으면 연다 (공개 확인서와 같은 잠금)', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  const none = await call(fake, 'POST', `/public/project/confirmations/${DOC_PIN}`, null, { token });
  assert.equal(none.status, 401);
  const wrong = await call(fake, 'POST', `/public/project/confirmations/${DOC_PIN}`, null, { token, pin: '0000' });
  assert.equal(wrong.status, 401);
  assert.equal(fake.db.design_documents.find((x) => x.id === DOC_PIN).pin_fail_count, 1);
  const ok = await call(fake, 'POST', `/public/project/confirmations/${DOC_PIN}`, null, { token, pin: '4321' });
  assert.equal(ok.status, 200);
  assert.equal(fake.db.design_documents.find((x) => x.id === DOC_PIN).pin_fail_count, 0);
  // 답도 PIN 을 거친다
  const dec = await call(fake, 'POST', `/public/project/confirmations/${DOC_PIN}/decide`, null, { token, decision: 'approved', signer_name: '고객' });
  assert.equal(dec.status, 401);
});

test('확인서 답 — 승인 · 일지 · 업체 알림 그대로, 두 번째는 409, 이름 없으면 422, 다른 프로젝트 404', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  const path = `/public/project/confirmations/${DOC1}/decide`;
  assert.equal((await call(fake, 'POST', path, null, { token, decision: 'approved' })).status, 422);
  assert.equal((await call(fake, 'POST', path, null, { token, decision: 'maybe', signer_name: '고객' })).status, 422);
  assert.equal((await call(fake, 'POST', `/public/project/confirmations/${DOC2}/decide`, null, { token, decision: 'approved', signer_name: '고객' })).status, 404);
  // 「수정 요청」은 없앴다 — 고칠 것은 업체에 직접 (2026-12-07 리허설 F13). 아무것도 쓰지 않는다
  const no = await call(fake, 'POST', path, null, { token, decision: 'rejected', signer_name: '고객', note: '문 색 바꿔 주세요', reasons: ['color'] });
  assert.deepEqual([no.status, no.json.code], [422, 'change_by_contact']);
  assert.equal(fake.db.design_documents.find((x) => x.id === DOC1).decision || null, null);
  assert.equal(events(fake, 'quote_rejected').length, 0);
  const r = await call(fake, 'POST', path, null, { token, decision: 'approved', signer_name: '고객', note: '좋아요' });
  assert.equal(r.status, 200, r.json && r.json.message);
  assert.equal(r.json.data.decision, 'approved');
  const doc = fake.db.design_documents.find((x) => x.id === DOC1);
  assert.equal(doc.decision, 'approved');
  assert.equal(events(fake, 'quote_approved').length, 1);
  const sent = outbox(fake, 'confirmation_decided');
  assert.deepEqual(sent.map((x) => x.user_id).sort(), [OWNER].sort()); // 대표 + 설계를 만든 사람(같은 사람)
  assert.ok(!JSON.stringify(sent).includes('좋아요'));
  assert.equal((await call(fake, 'POST', path, null, { token, decision: 'approved', signer_name: '고객' })).status, 409);
});

// ── 6) 설치 날 ────────────────────────────────────────────────

test('설치 날 — 이 날 좋아요, 「바꿔 주세요」는 없앴다(422), 다른 프로젝트 일정 404, 닫힌 링크 404', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  assert.equal((await call(fake, 'POST', `/public/project/install/${S2}/confirm`, null, { token })).status, 404);
  const ok = await call(fake, 'POST', `/public/project/install/${S1}/confirm`, null, { token });
  assert.equal(ok.status, 200, ok.json && ok.json.message);
  const s1 = () => fake.db.design_schedules.find((s) => s.id === S1);
  assert.ok(s1().customer_confirmed_at);
  assert.equal(s1().customer_confirmed_by, null);
  assert.equal(events(fake, 'schedule_confirmed').length, 1);
  assert.equal(events(fake, 'schedule_confirmed')[0].actor_kind, 'customer');

  // 「바꿔 주세요」 — 없앴다 (2026-12-07 리허설 F32 · F41). 확인 표시 · 알림 · 일지 그대로
  const ch = await call(fake, 'POST', `/public/project/install/${S1}/change`, null, { token, note: '다음 주로' });
  assert.deepEqual([ch.status, ch.json.code], [422, 'change_by_contact']);
  assert.ok(s1().customer_confirmed_at);
  assert.equal(outbox(fake, 'install_change').length, 0);
  assert.equal(events(fake, 'install_change_requested').length, 0);

  // 끝난 일정은 409 not_open
  s1().status = 'done';
  const done = await call(fake, 'POST', `/public/project/install/${S1}/confirm`, null, { token });
  assert.equal(done.status, 409);
  assert.equal(done.json.code, 'not_open');
  s1().status = 'scheduled';
  await call(fake, 'POST', `/company/projects/${P1}/customer-link/close`, OWNER, {});
  assert.equal((await call(fake, 'POST', `/public/project/install/${S1}/confirm`, null, { token })).status, 404);
});

// ── 7) 실측 알림 ──────────────────────────────────────────────

test('measure_visit 글 — 잡힘 · 바뀜 · 내일, 한국 시간, 이름 · 주소 없음 · 종류 목록 맨 끝', () => {
  assert.equal(NOTIFICATION_KINDS[NOTIFICATION_KINDS.length - 2], 'measure_visit'); // 맨 끝은 0101 customer_update
  const at = '2026-12-10T05:00:00.000Z';
  assert.deepEqual(buildMessage('measure_visit', { change: 'set', at }), {
    title: '실측 일정',
    body: '실측 일정이 잡혔습니다 · 12.10(목) 14:00. 프로젝트에서 확인해 주세요.',
    url: '/segan/me.html#dash-project',
  });
  assert.equal(buildMessage('measure_visit', { change: 'moved', at }).body, '실측 일정이 바뀌었습니다 · 12.10(목) 14:00. 프로젝트에서 확인해 주세요.');
  assert.equal(buildMessage('measure_visit', { change: 'tomorrow', at }).title, '내일 실측');
  for (const change of ['set', 'moved', 'tomorrow']) assert.ok(isValidMessage(buildMessage('measure_visit', { change, at })));
  assert.equal(buildMessage('measure_visit', { change: 'x', at }), null);
  assert.equal(buildMessage('measure_visit', { change: 'set', at: 'nope' }), null);
});

test('실측 잡기 · 바꾸기 → 갈 사람(없으면 담당자)에게 한 번씩, 메모만 고치면 다시 가지 않는다', async () => {
  const fake = await fakeOf();
  fake.db.project_visits = [];
  const put = (body) => call(fake, 'PUT', `/company/projects/${P1}/visit`, OWNER, body);
  assert.equal((await put({ scheduled_at: '2026-12-10T05:00:00.000Z' })).status, 200);
  let rows = outbox(fake, 'measure_visit');
  assert.equal(rows.length, 1);
  const visitId = fake.db.project_visits[0].id;
  assert.equal(rows[0].user_id, STAFF); // 갈 사람이 없어 프로젝트 담당자
  assert.equal(rows[0].company_id, A);
  assert.equal(rows[0].ref_id, visitId);
  assert.equal(rows[0].dedupe_key, `measure_visit:${visitId}:${STAFF}:2026-12-10T05:00:00.000Z`);
  assert.equal(rows[0].title, '실측 일정');

  assert.equal((await put({ scheduled_at: '2026-12-10T05:00:00.000Z', note: '메모만' })).status, 200);
  assert.equal(outbox(fake, 'measure_visit').length, 1);

  assert.equal((await put({ scheduled_at: '2026-12-11T01:30:00.000Z' })).status, 200);
  rows = outbox(fake, 'measure_visit');
  assert.equal(rows.length, 2);
  assert.equal(rows[1].title, '실측 일정 바뀜');
  assert.match(rows[1].body, /12\.11\(금\) 10:30/);

  // 갈 사람을 정하면 그 사람에게 (고친 사람 자신이어도)
  assert.equal((await put({ scheduled_at: '2026-12-11T01:30:00.000Z', assignee_id: STAFF2 })).status, 200);
  rows = outbox(fake, 'measure_visit');
  assert.equal(rows.length, 3);
  assert.equal(rows[2].user_id, STAFF2);
  for (const r of rows) assert.ok(!JSON.stringify(r).includes(PII.name) && !JSON.stringify(r).includes('메모'));
});

test('실측 알림 — 갈 사람 · 담당자가 없으면 보내지 않는다, 0099 전이면 조용히 건너뛴다 (일정은 그대로)', async () => {
  const fake = await fakeOf();
  fake.db.project_visits = [];
  fake.db.projects.find((p) => p.id === P2).assignee_id = null;
  assert.equal((await call(fake, 'PUT', `/company/projects/${P2}/visit`, OWNER, { scheduled_at: FAR })).status, 200);
  assert.equal(outbox(fake, 'measure_visit').length, 0);

  const before = await fakeOf({ links: false });
  before.db.project_visits = [];
  const r = await call(before, 'PUT', `/company/projects/${P1}/visit`, OWNER, { scheduled_at: FAR });
  assert.equal(r.status, 200);
  assert.equal(before.db.project_visits.length, 1);
  assert.equal(outbox(before).length, 0);
});

test('내일 실측 — 18:00 KST 한 번, 내일(KST) 것만 · 진행 중 프로젝트만 · 두 번 돌려도 한 줄 (:d-1)', async () => {
  assert.deepEqual(MEASURE_REMIND_UTC, { hour: 9, minute: 0 });
  const now = Date.parse('2026-12-09T09:00:00Z'); // 12.9(수) 18:00 KST
  assert.equal(isMeasureRemindTime(now), true);
  assert.equal(isMeasureRemindTime(now + 60 * 1000), false);
  const fake = await fakeOf();
  fake.db.project_visits.push(
    // 모레 — 아직 아니다
    { id: rid(72), company_id: A, project_id: P1, kind: 'measure', status: 'scheduled', scheduled_at: '2026-12-10T15:00:00.000Z', assignee_id: STAFF2 },
    // 내일이지만 보류 프로젝트
    { id: rid(73), company_id: A, project_id: P2, kind: 'measure', status: 'scheduled', scheduled_at: '2026-12-10T02:00:00.000Z', assignee_id: STAFF2 }
  );
  fake.db.projects.find((p) => p.id === P2).status = 'on_hold';
  const first = await withFetch(fake, () => runMeasureReminder(ENV, { nowMs: now }));
  assert.deepEqual(first, { sent: 1 });
  const rows = outbox(fake, 'measure_visit');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, STAFF);
  assert.equal(rows[0].ref_id, V1);
  assert.equal(rows[0].title, '내일 실측');
  assert.equal(rows[0].dedupe_key, `measure_visit:${V1}:${STAFF}:2026-12-10T05:00:00.000Z:d-1`);
  await withFetch(fake, () => runMeasureReminder(ENV, { nowMs: now }));
  assert.equal(outbox(fake, 'measure_visit').length, 1);

  clearCustomerLinkCache();
  const before = await fakeOf({ links: false });
  assert.deepEqual(await withFetch(before, () => runMeasureReminder(ENV, { nowMs: now })), { sent: 0, skipped: 'db' });
  assert.equal(outbox(before).length, 0);
});

test('A/S 기간이 끝난 링크 — 수주가 모두 완료되고 1년이 지나면 같은 404, 진행 중이면 link_until null (2026-12-07 리허설 F26)', async () => {
  assert.equal(linkUntilOf([{ status: 'in_production', completed_at: null }]), null);
  assert.equal(linkUntilOf([{ status: 'completed', completed_at: '2026-03-01T00:00:00Z' }, { status: 'delivered' }]), null, '하나라도 진행 중이면');
  assert.equal(linkUntilOf([{ status: 'completed', completed_at: '2026-03-01T00:00:00Z' }, { status: 'cancelled' }, { status: 'completed', completed_at: '2026-05-02T00:00:00Z' }]), '2027-05-02T00:00:00.000Z', '마지막 완료 + 1년');
  assert.equal(linkUntilOf([]), null);
  const fake = await fakeOf();
  const token = await newLink(fake);
  assert.equal((await call(fake, 'POST', '/public/project', null, { token })).json.data.link_until, null);
  // 시계에 기대지 않게 — 아주 먼 과거 · 미래의 완료
  const order = fake.db.orders[0];
  Object.assign(order, { status: 'completed', completed_at: '2001-01-01T00:00:00Z' });
  assert.equal((await call(fake, 'POST', '/public/project', null, { token })).status, 404);
  order.completed_at = '2999-01-01T00:00:00Z';
  const open = await call(fake, 'POST', '/public/project', null, { token });
  assert.equal(open.status, 200);
  assert.equal(open.json.data.link_until, '3000-01-01T00:00:00.000Z');
});

// ── 고객 앱 「내 프로젝트」 확인서 (로그인, 2026-12-05 리허설 F17) ───────────────

test('내 확인서 — 고객 줄의 user_id 가 나일 때만 본문 · 답하기 (남이면 404), 링크와 같은 본문 · 일지', async () => {
  const fake = await fakeOf();
  const ME = uid(91);
  const OTHER = uid(92);
  fake.db.customers.find((c) => c.id === CUS).user_id = ME;
  const path = `/me/confirmations/${DOC1}`;
  assert.equal((await call(fake, 'POST', path, OTHER, {})).status, 404);
  assert.equal((await call(fake, 'POST', '/me/confirmations/not-a-uuid', ME, {})).status, 404);
  const r = await call(fake, 'POST', path, ME, {});
  assert.equal(r.status, 200, r.json && r.json.message);
  assert.match(r.json.data.html, /설계 확인서/);
  assert.equal(r.json.data.company_name, '가나 팩토리');
  assert.equal(events(fake, 'quote_viewed').length, 1);
  // PIN 확인서 — 번호부터 (링크와 같다)
  assert.equal((await call(fake, 'POST', `/me/confirmations/${DOC_PIN}`, ME, {})).status, 401);
  assert.equal((await call(fake, 'POST', `/me/confirmations/${DOC_PIN}`, ME, { pin: '4321' })).status, 200);
  // 답하기 — 승인만, 수정 요청은 업체에 직접
  assert.equal((await call(fake, 'POST', `${path}/decide`, OTHER, { decision: 'approved', signer_name: '고객' })).status, 404);
  const no = await call(fake, 'POST', `${path}/decide`, ME, { decision: 'rejected', signer_name: '고객' });
  assert.deepEqual([no.status, no.json.code], [422, 'change_by_contact']);
  const ok = await call(fake, 'POST', `${path}/decide`, ME, { decision: 'approved', signer_name: '고객' });
  assert.equal(ok.status, 200, ok.json && ok.json.message);
  assert.equal(fake.db.design_documents.find((x) => x.id === DOC1).decision, 'approved');
  assert.equal(events(fake, 'quote_approved').length, 1);
});

// ── 고객 앱 알림 customer_update (DB 0101, 2026-12-07 D5) ─────────────────────

test('고객 앱 알림 — 앱 계정이 있는 고객에게만, 업체 없이 · 보낸 업체 이름만 · 같은 일은 한 번', async () => {
  const { notifyCustomer } = await import('../src/push/customer-hooks.js');
  const fake = await fakeOf();
  // 앱 계정이 없는 고객 — 넣지 않는다
  assert.equal(await withFetch(fake, () => notifyCustomer(ENV, { designId: D1, change: 'confirmation', refId: DOC1 })), false);
  assert.equal(outbox(fake, 'customer_update').length, 0);
  const ME = uid(91);
  fake.db.customers.find((c) => c.id === CUS).user_id = ME;
  assert.equal(await withFetch(fake, () => notifyCustomer(ENV, { designId: D1, change: 'confirmation', refId: DOC1 })), true);
  assert.equal(await withFetch(fake, () => notifyCustomer(ENV, { designId: D1, change: 'confirmation', refId: DOC1 })), true); // 같은 키 — 한 줄
  const rows = outbox(fake, 'customer_update');
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].user_id, rows[0].company_id, rows[0].title, rows[0].url], [ME, null, '확인서가 왔습니다', '/segan/me.html#projects-mine']);
  assert.match(rows[0].body, /^가나 팩토리 — 설계 확인서가 왔습니다/);
  assert.ok(!JSON.stringify(rows[0]).includes(PII.name) && !JSON.stringify(rows[0]).includes(PII.address));
  // 수주 · 프로젝트로도 찾는다 · 모르는 일은 넣지 않는다
  assert.equal(await withFetch(fake, () => notifyCustomer(ENV, { projectId: P1, change: 'nope', refId: DOC1 })), false);
  assert.equal(await withFetch(fake, () => notifyCustomer(ENV, { projectId: P1, change: 'install', at: '2026-12-10T01:00:00Z', refId: S1, dedupeSuffix: 'set' })), true);
  assert.match(outbox(fake, 'customer_update').at(-1).body, /설치 날은 12\.10\(목\) 10:00입니다/);
});

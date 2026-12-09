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
 *   8) 주소 다시 보기 (2026-12-07) — 시크릿이 있으면 같은 링크는 늘 같은 주소(관리 권한자에게만), 없으면 지금과 같다,
 *      시크릿 전에 만든 링크는 열리되 다시 보기 없음, 권한 없는 사람 · 다른 업체에 주소가 나가지 않는다
 *   9) 확인서 발행 응답 customer_link — created → live(같은 주소) · legacy · pending, 발행은 언제나 된다
 *   10) 확인서 기한 — 고객 링크로 보기는 기한이 지나도, 승인은 기한 안에만 · 회수 · 밀린 판 · PIN 은 그대로
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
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
import {
  CUSTOMER_LINK_SECRET_MIN,
  deriveCustomerLinkToken,
  hashAccessPin,
  hashCustomerLinkToken,
  hashShareToken,
} from '../src/share.js';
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
  assert.deepEqual(Object.keys(r.json.data).sort(), ['created_at', 'reshow', 'url']);
  assert.equal(r.json.data.reshow, false, '시크릿이 없으면 주소는 이 한 번만 보인다');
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
  assert.deepEqual(Object.keys(got.json.data.live).sort(), ['created_at', 'created_by_name', 'last_opened_at', 'reshow']);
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

test('공개 화면 — 단계 띠는 가장 늦은 품목 기준: 플래너 품목이 둘이면 품목마다 본다 (2026-12-09 대표님 — 업체 화면과 같게)', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  const current = async () => (await call(fake, 'POST', '/public/project', null, { token })).json.data.steps.filter((x) => x.current).map((x) => x.key);
  // 플래너가 보낸 설계 둘 — 싱크대(D1)는 생산 중, 붙박이장(D3)은 확인서만 보냈다 → 「확인서」 (전에는 「제작」)
  for (const d of fake.db.designs) if (d.id === D1 || d.id === D3) d.source = 'planner-lite';
  fake.db.orders[0].design_id = D1;
  assert.deepEqual(await current(), ['quote']);
  // 붙박이장도 계약 → 「계약」, 생산에 들어가면 「제작」
  fake.db.orders.push({ id: rid(62), project_id: P1, design_id: D3, company_id: A, status: 'confirmed', order_no: 'SO-20261203-BBBB', ordered_at: '2026-12-03T00:00:00Z', created_at: '2026-12-03T00:00:00Z' });
  assert.deepEqual(await current(), ['contract']);
  fake.db.orders[1].status = 'in_production';
  assert.deepEqual(await current(), ['make']);
  // 싱크대가 먼저 끝나도 붙박이장이 남았으면 완료가 아니다
  fake.db.orders[0].status = 'completed';
  assert.deepEqual(await current(), ['make']);
  fake.db.orders[1].status = 'completed';
  assert.deepEqual(await current(), ['done']);
});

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
  // 업체에 「고객이 설치 날을 확인했습니다」 알림 (2026-12-08 6차 리허설)
  const n0 = outbox(fake, 'install_change').length;
  assert.ok(n0 > 0);
  assert.ok(outbox(fake, 'install_change').every((n) => n.title === '고객 설치 날 확인'));

  // 「바꿔 주세요」 — 없앴다 (2026-12-07 리허설 F32 · F41). 확인 표시 · 알림 · 일지 그대로
  const ch = await call(fake, 'POST', `/public/project/install/${S1}/change`, null, { token, note: '다음 주로' });
  assert.deepEqual([ch.status, ch.json.code], [422, 'change_by_contact']);
  assert.ok(s1().customer_confirmed_at);
  assert.equal(outbox(fake, 'install_change').length, n0);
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
  // 0101 customer_update 바로 앞 (그 뒤는 0111 owner_transferred)
  assert.equal(NOTIFICATION_KINDS[NOTIFICATION_KINDS.indexOf('customer_update') - 1], 'measure_visit');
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

// ── 링크 기한 — 잔금을 모두 받은 날 + 1년 (2026-12-07 밤 대표님 「계약 잔금을 받은 날로 부터 1년」. 앞서는 「수주가 모두 완료된 날」 + 1년 — F26) ──
// 잔금 받은 날 = 수금 일정(order_payments) 잔금 줄(stage 'balance')의 받은 날(paid_on, 한국 날짜). 그날의 끝(23:59:59.999 KST = 14:59:59.999Z)에서 1년.

const O2 = rid(62);
/** 수금 줄 (시험용) */
const payRow = (n, order, stage, paid_on) => ({ id: rid(700 + n), order_id: order, stage, amount: 1000000, due_on: '2026-12-01', paid_on });
const NOT_FOUND = { statusCode: 404, message: '링크가 없습니다. 업체에 새 링크를 요청해 주세요.' };
/** 시계를 세운 채 고객 화면 열기 */
const viewAt = (fake, token, iso) => withFetch(fake, () => publicProjectView(ENV, { body: { token }, nowMs: Date.parse(iso) }));

test('링크 기한 (순수) — 잔금을 다 받았으면 그날 + 1년, 수주가 완료인지는 보지 않는다', () => {
  const paid = [{ order_id: 'a', paid_on: '2026-12-07' }];
  for (const status of ['confirmed', 'in_production', 'delivered', 'completed']) {
    assert.equal(linkUntilOf([{ id: 'a', status }], paid), '2027-12-07T14:59:59.999Z', status);
  }
  // 그 수주의 잔금 줄이 여럿이면 가장 늦은 받은 날
  assert.equal(linkUntilOf([{ id: 'a', status: 'completed' }], [...paid, { order_id: 'a', paid_on: '2026-12-20' }, { order_id: 'a', paid_on: '2026-11-30' }]), '2027-12-20T14:59:59.999Z');
  // 윤년 2월 29일에 받았으면 이듬해 3월 1일 (1년 셈은 asUntilOf 그대로)
  assert.equal(linkUntilOf([{ id: 'a', status: 'completed' }], [{ order_id: 'a', paid_on: '2028-02-29' }]), '2029-03-01T14:59:59.999Z');
});

test('링크 기한 (순수) — 잔금을 다 받지 않았으면 기한 없음 (일부만 받음 · 잔금 줄 없음 · 수주 없음)', () => {
  const done = { id: 'a', status: 'completed', completed_at: '2001-01-01T00:00:00Z' };
  assert.equal(linkUntilOf([], []), null);
  assert.equal(linkUntilOf(null, null), null);
  assert.equal(linkUntilOf([{ id: 'x', status: 'cancelled' }], [{ order_id: 'x', paid_on: '2026-12-07' }]), null, '취소한 수주뿐');
  // 완료된 지 오래여도 잔금 줄이 없으면 기한이 없다 (앞서는 완료 + 1년에 닫혔다)
  assert.equal(linkUntilOf([done], []), null);
  assert.equal(linkUntilOf([done], undefined), null);
  // 잔금 줄 둘 가운데 하나만 받음
  assert.equal(linkUntilOf([done], [{ order_id: 'a', paid_on: '2026-12-07' }, { order_id: 'a', paid_on: null }]), null);
  // 받은 날이 날짜가 아니면 받은 것으로 치지 않는다
  for (const bad of ['', '받음', 20261207, undefined]) assert.equal(linkUntilOf([done], [{ order_id: 'a', paid_on: bad }]), null, String(bad));
  // 다른 수주의 잔금 줄은 세지 않는다
  assert.equal(linkUntilOf([done], [{ order_id: 'zz', paid_on: '2026-12-07' }]), null);
});

test('링크 기한 (순수) — 품목(수주)이 여럿이면 모두 받은 뒤, 가장 늦은 날 + 1년. 취소한 수주는 빼고 센다', () => {
  const orders = [{ id: 'a', status: 'completed' }, { id: 'b', status: 'in_production' }, { id: 'c', status: 'cancelled' }];
  const a = { order_id: 'a', paid_on: '2026-11-01' };
  assert.equal(linkUntilOf(orders, [a]), null, '한 수주만 받음');
  assert.equal(linkUntilOf(orders, [a, { order_id: 'b', paid_on: null }]), null, '둘째 수주 잔금을 아직 안 받음');
  assert.equal(linkUntilOf(orders, [a, { order_id: 'b', paid_on: '2026-12-20' }]), '2027-12-20T14:59:59.999Z');
  assert.equal(linkUntilOf(orders, [{ order_id: 'b', paid_on: '2026-10-05' }, a]), '2027-11-01T14:59:59.999Z', '차례와 상관없이 가장 늦은 날');
  // 취소한 수주의 안 받은 잔금 줄은 막지 않는다
  assert.equal(linkUntilOf(orders, [a, { order_id: 'b', paid_on: '2026-12-20' }, { order_id: 'c', paid_on: null }]), '2027-12-20T14:59:59.999Z');
});

test('링크 기한 — 잔금 받은 날 + 1년까지 열리고 지나면 같은 404 (시계를 세워 둔다). 받기 전 · 일부만 받음은 기한 없음', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  const order = fake.db.orders[0];
  // 잔금 줄이 없다 — 기한 없음. 완료된 지 오래여도 열린다 (앞서는 완료 + 1년에 닫혔다)
  assert.equal((await viewAt(fake, token, '2026-12-08T00:00:00Z')).link_until, null);
  Object.assign(order, { status: 'completed', completed_at: '2001-01-01T00:00:00Z' });
  assert.equal((await viewAt(fake, token, '2030-01-01T00:00:00Z')).link_until, null);
  // 계약금은 받았고 잔금은 아직 — 기한 없음. 잔금 줄만 센다 (계약금을 잔금보다 늦게 적어도 기준 날은 잔금 받은 날)
  fake.db.order_payments.push(payRow(1, O1, 'deposit', '2026-12-25'), payRow(2, O1, 'balance', null));
  assert.equal((await viewAt(fake, token, '2030-01-01T00:00:00Z')).link_until, null);
  // 잔금 줄 둘 가운데 하나만 받음 — 기한 없음
  fake.db.order_payments.push(payRow(3, O1, 'balance', '2026-12-07'));
  assert.equal((await viewAt(fake, token, '2030-01-01T00:00:00Z')).link_until, null);
  // 다 받음 (늦은 쪽 2026-12-09) — 2027-12-09 (한국 날짜) 끝까지. 계약금 받은 날(12-25)은 세지 않는다
  fake.db.order_payments.find((p) => p.id === rid(702)).paid_on = '2026-12-09';
  const UNTIL = '2027-12-09T14:59:59.999Z';
  assert.equal((await viewAt(fake, token, '2026-12-10T00:00:00Z')).link_until, UNTIL);
  assert.equal((await viewAt(fake, token, '2027-12-09T14:59:59.998Z')).link_until, UNTIL, '마지막 날 끝까지 열린다');
  await assert.rejects(viewAt(fake, token, UNTIL), NOT_FOUND);
  await assert.rejects(viewAt(fake, token, '2027-12-10T00:00:00Z'), NOT_FOUND);
  // 수주가 아직 진행 중이어도 잔금 받은 날이 기준이다
  Object.assign(order, { status: 'delivered', completed_at: null });
  assert.equal((await viewAt(fake, token, '2026-12-10T00:00:00Z')).link_until, UNTIL);
  await assert.rejects(viewAt(fake, token, '2027-12-10T00:00:00Z'), NOT_FOUND);
});

test('링크 기한 — 품목(수주)이 여럿이면 가장 늦은 잔금 받은 날 + 1년, 한 수주라도 덜 받았으면 기한 없음', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  fake.db.orders.push({ id: O2, project_id: P1, company_id: A, status: 'confirmed', order_no: 'SO-20261205-BBBB', ordered_at: '2026-12-05T00:00:00Z', created_at: '2026-12-05T00:00:00Z' });
  fake.db.order_payments.push(payRow(1, O1, 'balance', '2026-12-07'));
  // 둘째 수주는 잔금 줄이 없다 → 기한 없음 (첫 수주 기한이 지난 때에도 열린다)
  assert.equal((await viewAt(fake, token, '2028-06-01T00:00:00Z')).link_until, null);
  fake.db.order_payments.push(payRow(2, O2, 'balance', null));
  assert.equal((await viewAt(fake, token, '2028-06-01T00:00:00Z')).link_until, null);
  // 둘째 수주 잔금을 2027-03-02 에 받음 → 2028-03-02 끝까지
  fake.db.order_payments.find((p) => p.id === rid(702)).paid_on = '2027-03-02';
  assert.equal((await viewAt(fake, token, '2027-12-31T00:00:00Z')).link_until, '2028-03-02T14:59:59.999Z', '첫 수주 기한(2027-12-07)이 지나도 열린다');
  await assert.rejects(viewAt(fake, token, '2028-03-02T15:00:00Z'), NOT_FOUND);
  // 둘째 수주를 취소하면 남은 수주의 잔금 받은 날로
  fake.db.orders.find((o) => o.id === O2).status = 'cancelled';
  assert.equal((await viewAt(fake, token, '2027-06-01T00:00:00Z')).link_until, '2027-12-07T14:59:59.999Z');
  await assert.rejects(viewAt(fake, token, '2027-12-31T00:00:00Z'), NOT_FOUND);
});

test('링크 기한 — 기한이 지난 링크는 확인서 · 설치 길도 같은 404, 업체가 닫은 링크는 기한이 남아도 닫힌 채 (워커 길)', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  // 시계에 기대지 않게 — 아주 먼 과거 · 미래의 받은 날
  fake.db.order_payments.push(payRow(1, O1, 'balance', '2001-01-01'));
  for (const path of ['/public/project', `/public/project/confirmations/${DOC1}`, `/public/project/install/${S1}/confirm`]) {
    const r = await call(fake, 'POST', path, null, { token });
    assert.equal(r.status, 404, path);
    assert.equal(r.json.message, '링크가 없습니다. 업체에 새 링크를 요청해 주세요.');
  }
  fake.db.order_payments[0].paid_on = '2999-01-01';
  const open = await call(fake, 'POST', '/public/project', null, { token });
  assert.equal(open.status, 200);
  assert.equal(open.json.data.link_until, '3000-01-01T14:59:59.999Z');
  // 업체가 닫으면 기한이 남아 있어도 닫힌다 · 잔금 줄을 지워도 다시 열리지 않는다
  assert.equal((await call(fake, 'POST', `/company/projects/${P1}/customer-link/close`, OWNER, {})).json.data.closed, true);
  assert.equal((await call(fake, 'POST', '/public/project', null, { token })).status, 404);
  fake.db.order_payments.length = 0;
  assert.equal((await call(fake, 'POST', '/public/project', null, { token })).status, 404);
  await assert.rejects(viewAt(fake, token, '2026-12-08T00:00:00Z'), NOT_FOUND);
});

test('링크 기한 — 수금 표가 아직 없는 DB 는 잔금 받은 날을 모른다 (기한 없음, 화면은 그대로 열린다)', async () => {
  // 수금 표를 물으면 「없는 표」로 답한다 (PostgREST 42P01)
  const before = (method, table) => (table === 'order_payments'
    ? new Response(JSON.stringify({ code: '42P01', message: 'relation "public.order_payments" does not exist' }), { status: 404, headers: { 'Content-Type': 'application/json' } })
    : null);
  const fake = createFake({ tables: await tables(), nowMs: Date.parse('2026-12-04T03:00:00Z'), before });
  const token = await newLink(fake);
  Object.assign(fake.db.orders[0], { status: 'completed', completed_at: '2001-01-01T00:00:00Z' });
  assert.equal((await viewAt(fake, token, '2030-01-01T00:00:00Z')).link_until, null);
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

// ── 8) 주소 다시 보기 (2026-12-07 대표님 「같은 주소를 언제든 다시 복사」 — DB 변경 없음, 워커 시크릿 CUSTOMER_LINK_SECRET) ──
//   시험의 시크릿은 가짜 값이다 (실제 값과 무관).

const SECRET = 'fake-test-only-customer-link-secret-0123456789';
const SECRET2 = 'fake-test-only-another-link-secret-9876543210';

/** 시크릿을 넣고 fn 을 돌린 뒤 꼭 뺀다 (다른 시험은 시크릿 없는 env 다) */
async function withSecret(fn, secret = SECRET) {
  ENV.CUSTOMER_LINK_SECRET = secret;
  try {
    return await fn();
  } finally {
    delete ENV.CUSTOMER_LINK_SECRET;
  }
}
const getLink = (fake, user, project = P1) => call(fake, 'GET', `/company/projects/${project}/customer-link`, user);
const linkRows = (fake, project) => fake.db.project_customer_links.filter((l) => !project || l.project_id === project);
const linkInserts = (fake) => fake.calls.filter((c) => c.method === 'POST' && c.table === 'project_customer_links');

test('deriveCustomerLinkToken — HMAC-SHA256(시크릿, 링크 id): 같은 id 는 같은 토큰, id · 시크릿이 다르면 다른 토큰, 시크릿 없음 · 짧음 · UUID 아님은 null', async () => {
  const id = rid(901);
  const env = { CUSTOMER_LINK_SECRET: SECRET };
  const t = await deriveCustomerLinkToken(env, id);
  assert.match(t, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(t, createHmac('sha256', SECRET).update(`customer-link/v1:${id}`).digest('base64url'));
  assert.equal(await deriveCustomerLinkToken(env, id), t);
  assert.equal(await deriveCustomerLinkToken(env, id.toUpperCase()), t);
  assert.notEqual(await deriveCustomerLinkToken(env, rid(902)), t);
  assert.notEqual(await deriveCustomerLinkToken({ CUSTOMER_LINK_SECRET: SECRET2 }, id), t);
  assert.equal(await deriveCustomerLinkToken({}, id), null);
  assert.equal(await deriveCustomerLinkToken({ CUSTOMER_LINK_SECRET: '' }, id), null);
  assert.equal(await deriveCustomerLinkToken({ CUSTOMER_LINK_SECRET: 'x'.repeat(CUSTOMER_LINK_SECRET_MIN - 1) }, id), null);
  assert.equal(await deriveCustomerLinkToken(env, 'not-a-uuid'), null);
  assert.equal(await deriveCustomerLinkToken(env, null), null);
});

test('다시 보기 — 같은 링크를 몇 번 읽어도 만들 때와 같은 주소, DB 에는 해시만 · 새 링크를 만들면 주소가 바뀐다', async () => {
  await withSecret(async () => {
    const fake = await fakeOf();
    const made = await call(fake, 'POST', `/company/projects/${P1}/customer-link`, OWNER, {});
    assert.equal(made.status, 201);
    assert.deepEqual(Object.keys(made.json.data).sort(), ['created_at', 'reshow', 'url']);
    assert.equal(made.json.data.reshow, true);
    const url = made.json.data.url;
    assert.match(url, /^https:\/\/dadam\.test\/segan\/customer\.html#t=[A-Za-z0-9_-]{43}$/);
    const [row] = linkRows(fake);
    // 토큰은 그 줄의 id 에서 셈한 것 — DB 에는 해시만
    assert.equal(tokenOf(url), await deriveCustomerLinkToken(ENV, row.id));
    assert.equal(row.token_hash, await hashCustomerLinkToken(ENV, tokenOf(url)));
    assert.ok(!JSON.stringify(fake.db).includes(tokenOf(url)), '평문 토큰은 DB 어디에도 없다');

    const a = await getLink(fake, OWNER);
    const b = await getLink(fake, OWNER);
    const c = await getLink(fake, STAFF); // 담당자
    for (const r of [a, b, c]) {
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('Cache-Control'), 'no-store, private');
      assert.equal(r.json.data.can_manage, true);
      assert.deepEqual(Object.keys(r.json.data.live).sort(), ['created_at', 'created_by_name', 'last_opened_at', 'reshow', 'url']);
      assert.equal(r.json.data.live.reshow, true);
      assert.equal(r.json.data.live.url, url);
    }
    assert.equal((await call(fake, 'POST', '/public/project', null, { token: tokenOf(url) })).status, 200);
    // 읽기만으로는 아무것도 쓰지 않는다 (연 때 적기는 고객이 열 때만)
    assert.equal(linkInserts(fake).length, 1);
    assert.ok(fake.calls.every((x) => !String(x.query || '').includes(tokenOf(url))), '토큰은 DB 요청 주소에 실리지 않는다');

    // 새 링크 — 앞 링크는 닫히고 주소가 바뀐다, 다시 보기는 새 주소
    const next = await call(fake, 'POST', `/company/projects/${P1}/customer-link`, OWNER, {});
    assert.notEqual(next.json.data.url, url);
    assert.equal((await getLink(fake, OWNER)).json.data.live.url, next.json.data.url);
    assert.equal((await call(fake, 'POST', '/public/project', null, { token: tokenOf(url) })).status, 404);
    // 닫으면 다시 볼 것이 없다
    await call(fake, 'POST', `/company/projects/${P1}/customer-link/close`, OWNER, {});
    assert.deepEqual((await getLink(fake, OWNER)).json.data, { ready: true, live: null, can_manage: true });
  });
});

test('다시 보기 — 관리 권한이 없는 직원 · 다른 업체 · 로그인 없는 요청에는 주소가 나가지 않는다', async () => {
  await withSecret(async () => {
    const fake = await fakeOf();
    const token = await newLink(fake, OWNER, P1);
    const token2 = await newLink(fake, OWNER, P2);
    const leaks = (r) => [token, token2].some((t) => JSON.stringify(r.json).includes(t));

    // 담당자 아닌 직원 — 링크가 있는 것 · 다시 보여 줄 수 있는 링크인 것만 안다
    const staff = await getLink(fake, STAFF2);
    assert.equal(staff.status, 200);
    assert.equal(staff.json.data.can_manage, false);
    assert.deepEqual(Object.keys(staff.json.data.live).sort(), ['created_at', 'created_by_name', 'last_opened_at', 'reshow']);
    assert.equal(staff.json.data.live.reshow, true);
    assert.equal(leaks(staff), false);
    assert.ok(!JSON.stringify(staff.json).includes(linkRows(fake, P1)[0].token_hash));
    // P1 의 담당자는 P2 의 담당자가 아니다
    const other = await getLink(fake, STAFF, P2);
    assert.equal(other.json.data.can_manage, false);
    assert.equal('url' in other.json.data.live, false);
    assert.equal(leaks(other), false);
    // 다른 업체 — 프로젝트가 있는지도 모른다
    const b = await getLink(fake, OWNER_B);
    assert.equal(b.status, 404);
    assert.equal(leaks(b), false);
    // 로그인 없음
    const anon = await getLink(fake, null);
    assert.equal(anon.status, 401);
    assert.equal(leaks(anon), false);
    // 휴지통에 넣은 프로젝트 — 대표에게도 404
    fake.db.projects.find((p) => p.id === P1).trashed_at = '2026-12-04T00:00:00Z';
    const trashed = await getLink(fake, OWNER);
    assert.equal(trashed.status, 404);
    assert.equal(leaks(trashed), false);
  });
});

test('시크릿이 없으면(짧아도) 지금과 같다 — 무작위 토큰, 주소는 만들 때 한 번만, id 는 DB 가 정한다', async () => {
  for (const secret of [undefined, 'short-secret']) {
    const run = async () => {
      const fake = await fakeOf();
      const made = await call(fake, 'POST', `/company/projects/${P1}/customer-link`, OWNER, {});
      assert.equal(made.status, 201);
      assert.equal(made.json.data.reshow, false);
      const token = tokenOf(made.json.data.url);
      assert.match(token, /^[A-Za-z0-9_-]{43}$/);
      // 넣는 줄에 id 를 싣지 않는다 (예전 그대로)
      assert.equal('id' in linkInserts(fake)[0].body, false);
      const got = await getLink(fake, OWNER);
      assert.deepEqual(Object.keys(got.json.data.live).sort(), ['created_at', 'created_by_name', 'last_opened_at', 'reshow']);
      assert.equal(got.json.data.live.reshow, false);
      assert.ok(!JSON.stringify(got.json).includes(token));
      assert.equal((await call(fake, 'POST', '/public/project', null, { token })).status, 200);
      // 다시 만들면 다른 무작위 토큰
      assert.notEqual(await newLink(fake), token);
    };
    if (secret === undefined) await run();
    else await withSecret(run, secret);
  }
});

test('옛 링크 — 시크릿을 넣기 전에 만든 링크(시크릿이 바뀐 링크)는 계속 열리지만 다시 보여 주지 않는다, 새 링크 한 번 뒤부터 보인다', async () => {
  const fake = await fakeOf();
  const old = await newLink(fake); // 시크릿 없이 만든 무작위 토큰
  await withSecret(async () => {
    const got = await getLink(fake, OWNER);
    assert.equal(got.json.data.live.reshow, false);
    assert.equal('url' in got.json.data.live, false);
    assert.ok(!JSON.stringify(got.json).includes(old));
    assert.equal((await call(fake, 'POST', '/public/project', null, { token: old })).status, 200, '옛 링크는 그대로 열린다');
    // 읽는 것만으로 옛 링크를 닫거나 바꾸지 않는다
    assert.equal(linkRows(fake).length, 1);
    assert.equal(linkRows(fake)[0].closed_at || null, null);
    const made = await call(fake, 'POST', `/company/projects/${P1}/customer-link`, OWNER, {});
    assert.equal(made.json.data.reshow, true);
    assert.equal((await getLink(fake, OWNER)).json.data.live.url, made.json.data.url);
  });
  // 시크릿이 바뀌면 그 전에 만든 링크는 옛 링크와 같다 (열리지만 다시 보여 주지 않는다)
  const url = (await getLink(fake, OWNER)).json.data.live.url;
  assert.equal(url, undefined, '시크릿이 없으면 주소 없음');
  await withSecret(async () => {
    const got = await getLink(fake, OWNER);
    assert.equal(got.json.data.live.reshow, false);
    assert.equal('url' in got.json.data.live, false);
    assert.equal(linkRows(fake).filter((l) => !l.closed_at).length, 1);
  }, SECRET2);
});

// ── 9) 확인서 발행 응답의 customer_link ───────────────────────

const HQ = cid(9);
const D4 = rid(24); // P2 의 설계 — 확인서를 내 본다
const D_FREE = rid(25); // 프로젝트에 묶이지 않은 설계
const SNAP4 = rid(34);
const SNAP_FREE = rid(35);

async function issueFake(opts = {}, fakeOpts = {}) {
  const t = await tables(opts);
  t.companies.push({ id: HQ, kind: 'hq', name: '다담 공장', plan: null, status: 'active' });
  t.designs.push(
    { id: D4, company_id: A, project_id: P2, user_id: OWNER, name: '새 주방' },
    { id: D_FREE, company_id: A, project_id: null, user_id: OWNER, name: '묶이지 않은 설계' }
  );
  t.design_snapshots.push(
    { ...snapshot, id: SNAP4, design_id: D4, design_title: '새 주방' },
    { ...snapshot, id: SNAP_FREE, design_id: D_FREE, design_title: '묶이지 않은 설계' }
  );
  for (const k of ['design_renders', 'project_measures', 'materials', 'company_settings', 'work_reports']) t[k] = [];
  return createFake({ tables: t, nowMs: Date.parse('2026-12-04T03:00:00Z'), ...fakeOpts });
}
const issue = (fake, user = OWNER, snap = SNAP4) =>
  call(fake, 'POST', `/snapshots/${snap}/documents`, user, { doc_type: 'customer_confirmation' });

test('확인서 발행 — 고객 링크가 없으면 만들고(created) 두 번 내도 같은 주소(live), share_url 은 판마다 그대로 나간다', async () => {
  await withSecret(async () => {
    const fake = await issueFake();
    // 담당자가 아닌 직원이 내도 주소를 받는다 (2026-12-07 「발행한 직원에게도 주소를 보여 준다」)
    const first = await issue(fake, STAFF2);
    assert.equal(first.status, 201, first.json && first.json.message);
    assert.deepEqual(Object.keys(first.json.data.customer_link).sort(), ['status', 'url']);
    assert.equal(first.json.data.customer_link.status, 'created');
    const url = first.json.data.customer_link.url;
    assert.match(url, /^https:\/\/dadam\.test\/segan\/customer\.html#t=[A-Za-z0-9_-]{43}$/);
    assert.match(first.json.data.share_url, /^https:\/\/dadam\.test\/confirm\.html#t=[A-Za-z0-9_-]{43}$/);
    const [row] = linkRows(fake, P2);
    assert.equal(row.created_by, STAFF2);
    assert.equal(row.company_id, A);
    assert.deepEqual(events(fake, 'customer_link_created').map((e) => [e.actor_user_id, e.payload]), [[STAFF2, { replaced: false, via: 'issue' }]]);
    assert.ok(!JSON.stringify(fake.db).includes(tokenOf(url)), '평문 토큰은 DB 어디에도 없다');

    const second = await issue(fake, OWNER);
    assert.equal(second.status, 201, second.json && second.json.message);
    assert.equal(second.json.data.rev, first.json.data.rev + 1);
    assert.deepEqual(second.json.data.customer_link, { status: 'live', url });
    assert.notEqual(second.json.data.share_url, first.json.data.share_url);
    assert.equal(linkRows(fake, P2).length, 1, '링크는 하나 그대로');
    assert.equal(events(fake, 'customer_link_created').length, 1);
    // 프로젝트 「고객 링크」 칸에서 다시 보는 주소와 같고, 그 주소로 고객 화면이 열린다 (새 판 확인서가 보인다)
    assert.equal((await getLink(fake, OWNER, P2)).json.data.live.url, url);
    const pub = await call(fake, 'POST', '/public/project', null, { token: tokenOf(url) });
    assert.equal(pub.status, 200);
    assert.ok(pub.json.data.confirmations.some((c) => c.id === second.json.data.document_id));
    assert.ok(!pub.json.data.confirmations.some((c) => c.id === first.json.data.document_id), '밀린 판은 목록에 없다');
  });
});

test('확인서 발행 — 옛 링크는 legacy(주소 없음 · 닫지 않는다), 알려 줄 것이 없으면 pending, 어느 쪽이든 발행은 된다', async () => {
  // 시크릿을 넣기 전에 만든 링크가 살아 있다 → legacy. 그 링크는 그대로 열린다
  {
    const fake = await issueFake();
    const old = await newLink(fake, OWNER, P2);
    await withSecret(async () => {
      const r = await issue(fake);
      assert.equal(r.status, 201, r.json && r.json.message);
      assert.deepEqual(r.json.data.customer_link, { status: 'legacy', url: null });
      assert.ok(r.json.data.share_url);
      assert.equal(linkRows(fake, P2).length, 1);
      assert.equal(linkRows(fake, P2)[0].closed_at || null, null);
      assert.equal((await call(fake, 'POST', '/public/project', null, { token: old })).status, 200);
    });
    // 시크릿이 없을 때도 살아 있는 링크는 legacy
    assert.deepEqual((await issue(fake)).json.data.customer_link, { status: 'legacy', url: null });
  }
  // 시크릿이 없고 링크도 없다 → 만들지 않는다 (예전 그대로 확인서 주소만)
  {
    const fake = await issueFake();
    const r = await issue(fake);
    assert.equal(r.status, 201);
    assert.deepEqual(r.json.data.customer_link, { status: 'pending', url: null, reason: 'no_secret' });
    assert.ok(r.json.data.share_url);
    assert.equal(linkRows(fake).length, 0);
    assert.equal(events(fake, 'customer_link_created').length, 0);
  }
  await withSecret(async () => {
    // 프로젝트에 묶이지 않은 설계
    const free = await issueFake();
    const r1 = await issue(free, OWNER, SNAP_FREE);
    assert.equal(r1.status, 201, r1.json && r1.json.message);
    assert.deepEqual(r1.json.data.customer_link, { status: 'pending', url: null, reason: 'no_project' });
    // 휴지통에 넣은 프로젝트
    const trashed = await issueFake();
    trashed.db.projects.find((p) => p.id === P2).trashed_at = '2026-12-04T00:00:00Z';
    assert.deepEqual((await issue(trashed)).json.data.customer_link, { status: 'pending', url: null, reason: 'no_project' });
    assert.equal(linkRows(trashed).length, 0);
    // DB 0099 전
    const before0099 = await issueFake({ links: false });
    const r2 = await issue(before0099);
    assert.equal(r2.status, 201, r2.json && r2.json.message);
    assert.deepEqual(r2.json.data.customer_link, { status: 'pending', url: null, reason: 'db_pending' });
    // 링크 표 읽기 · 넣기가 실패해도 확인서는 나간다
    for (const failOn of ['GET', 'POST']) {
      const broken = await issueFake({}, {
        before: (method, table) =>
          table === 'project_customer_links' && method === failOn
            ? new Response(JSON.stringify({ code: 'XX000', message: 'boom' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
            : null,
      });
      const r3 = await issue(broken);
      assert.equal(r3.status, 201, r3.json && r3.json.message);
      assert.deepEqual(r3.json.data.customer_link, { status: 'pending', url: null, reason: 'failed' });
      assert.ok(r3.json.data.share_url);
      assert.equal(broken.db.design_documents.filter((d) => d.design_id === D4).length, 1);
      assert.equal(linkRows(broken).length, 0);
    }
  });
});

// ── 10) 확인서 기한 (2026-12-07 대표님 결정 12 「고객 링크가 살아 있는 동안 보기 · 인쇄는 계속, 승인은 지금처럼 14일 안에만」) ──
//   기한은 실제 시계로 본다 — 시험은 아주 옛 날(PAST) · 아주 먼 날(FAR)만 써서 날짜가 바뀌어도 같다.

const PAST = '2020-01-01T00:00:00.000Z';

test('기한 지난 확인서 — 고객 링크로 열면 보이고(인쇄), 승인은 막힌다 · 회수 · 밀린 판 · PIN 은 그대로 · 확인서 주소로는 예전처럼 410', async () => {
  const fake = await fakeOf();
  const SHARE = 'S'.repeat(43);
  const doc = (id) => fake.db.design_documents.find((x) => x.id === id);
  Object.assign(doc(DOC1), { expires_at: PAST, share_token_hash: await hashShareToken(ENV, SHARE) });
  doc(DOC_PIN).expires_at = PAST;
  doc(DOC_OLD).expires_at = PAST;
  const token = await newLink(fake);
  const view = `/public/project/confirmations/${DOC1}`;

  // 목록에는 「기한 지남」으로 보인다 — 열면 본문이 온다
  const list = await call(fake, 'POST', '/public/project', null, { token });
  assert.equal(list.json.data.confirmations.find((c) => c.id === DOC1).status, 'expired');
  const open = await call(fake, 'POST', view, null, { token });
  assert.equal(open.status, 200, open.json && open.json.message);
  assert.match(open.json.data.html, /설계 확인서/);
  assert.equal(open.json.data.expires_at, PAST);
  assert.equal(open.json.data.decision, null);
  assert.equal(doc(DOC1).view_count, 1);

  // 승인은 기한 안에만 — 410, 아무것도 적지 않는다
  const dec = await call(fake, 'POST', `${view}/decide`, null, { token, decision: 'approved', signer_name: '고객' });
  assert.equal(dec.status, 410);
  assert.match(dec.json.message, /유효기간이 지났습니다/);
  assert.equal(doc(DOC1).decision || null, null);
  assert.equal(events(fake, 'quote_approved').length, 0);
  assert.equal(outbox(fake, 'confirmation_decided').length, 0);

  // 확인서 주소(confirm.html — 판마다 다른 링크)로는 예전처럼 기한이 지나면 410
  const shared = await callWorker(worker, fake, '/public/confirm', null, { headers: { 'X-Share-Token': SHARE } });
  assert.equal(shared.status, 410);
  // 고객 앱 「내 프로젝트」 길도 예전 그대로 (이번 결정은 고객 링크만)
  const ME = uid(91);
  fake.db.customers.find((c) => c.id === CUS).user_id = ME;
  assert.equal((await call(fake, 'POST', `/me/confirmations/${DOC1}`, ME, {})).status, 410);

  // PIN 은 그대로 — 기한이 지나도 번호 없이는 못 본다
  assert.equal((await call(fake, 'POST', `/public/project/confirmations/${DOC_PIN}`, null, { token })).status, 401);
  assert.equal((await call(fake, 'POST', `/public/project/confirmations/${DOC_PIN}`, null, { token, pin: '0000' })).status, 401);
  assert.equal((await call(fake, 'POST', `/public/project/confirmations/${DOC_PIN}`, null, { token, pin: '4321' })).status, 200);
  // 새 판에 밀린 것 · 거둔 것은 기한과 상관없이 410
  assert.equal((await call(fake, 'POST', `/public/project/confirmations/${DOC_OLD}`, null, { token })).status, 410);
  doc(DOC1).status = 'revoked';
  assert.equal((await call(fake, 'POST', view, null, { token })).status, 410);
  doc(DOC1).status = 'viewed';
  // 링크를 닫으면 보기도 끝난다
  await call(fake, 'POST', `/company/projects/${P1}/customer-link/close`, OWNER, {});
  assert.equal((await call(fake, 'POST', view, null, { token })).status, 404);
});

test('기한 안 확인서 — 고객 링크로 보기 · 승인 모두 예전 그대로', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  assert.equal((await call(fake, 'POST', `/public/project/confirmations/${DOC1}`, null, { token })).status, 200);
  const dec = await call(fake, 'POST', `/public/project/confirmations/${DOC1}/decide`, null, { token, decision: 'approved', signer_name: '고객' });
  assert.equal(dec.status, 200, dec.json && dec.json.message);
  assert.equal(fake.db.design_documents.find((x) => x.id === DOC1).decision, 'approved');
});

// ── 모두 승인 (2026-12-09 대표님 「여러 설계가 같이 발행」 → 질문 창 「한 번에 여러 장」) ─────────

test('모두 승인 — 목록은 답 안 한 · PIN 없는 확인서만(금액 합계만), 한 번에 승인 · 알림 · 일지는 한 장씩과 같다', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  const D4 = rid(24);
  const DOC4 = rid(45);
  fake.db.designs.push({ id: D4, company_id: fake.db.projects.find((x) => x.id === P1).company_id, project_id: P1, user_id: OWNER });
  fake.db.design_documents.push(await docRow(DOC4, D4, { title: '붙박이장 확인서', totals: { subtotal: 1000000, vat: 100000, total: 1100000 } }));
  fake.db.design_documents.find((x) => x.id === DOC1).totals = { subtotal: 2000000, vat: 200000, total: 2200000 };
  const list = await call(fake, 'POST', '/public/project/confirmations/pending', null, { token });
  assert.equal(list.status, 200, list.json && list.json.message);
  assert.deepEqual(list.json.data.items.map((x) => [x.id, x.total]).sort(), [[DOC1, 2200000], [DOC4, 1100000]].sort());
  assert.equal(list.json.data.pin_skipped, 1); // DOC_PIN 은 한 장씩
  // 한 번에 받는 장수를 같이 준다 — 화면(segan/customer.js decideAll)이 이 장수씩 잘라 보낸다. 넘으면 한 장도 승인하지 않고 422
  assert.equal(list.json.data.max, 8);
  const over = await call(fake, 'POST', '/public/project/confirmations/decide-all', null, { token, ids: [DOC1, DOC4, ...Array.from({ length: 7 }, (_, i) => rid(60 + i))], signer_name: '고객' });
  assert.equal(over.status, 422);
  assert.equal(fake.db.design_documents.find((x) => x.id === DOC1).decision || null, null);
  assert.ok(!JSON.stringify(list.json).includes(PII.name), '고객 이름 없음');
  assert.ok(!JSON.stringify(list.json).includes('content_hash'));
  // 이름 없음 · 빈 목록 422, 다른 프로젝트 · PIN 확인서는 그 줄만 not_pending
  assert.equal((await call(fake, 'POST', '/public/project/confirmations/decide-all', null, { token, ids: [DOC1] })).status, 422);
  assert.equal((await call(fake, 'POST', '/public/project/confirmations/decide-all', null, { token, ids: [], signer_name: '고객' })).status, 422);
  const r = await call(fake, 'POST', '/public/project/confirmations/decide-all', null, { token, ids: [DOC1, DOC4, DOC2, DOC_PIN], signer_name: '고객' });
  assert.equal(r.status, 200, r.json && r.json.message);
  const by = Object.fromEntries(r.json.data.results.map((x) => [x.id, x]));
  assert.equal(by[DOC1].ok, true);
  assert.equal(by[DOC4].ok, true);
  assert.deepEqual([by[DOC2].ok, by[DOC2].code], [false, 'not_pending']);
  assert.deepEqual([by[DOC_PIN].ok, by[DOC_PIN].code], [false, 'not_pending']);
  for (const id of [DOC1, DOC4]) {
    const d = fake.db.design_documents.find((x) => x.id === id);
    assert.deepEqual([d.decision, d.signer_name], ['approved', '고객']);
  }
  assert.equal(fake.db.design_documents.find((x) => x.id === DOC2).decision || null, null);
  assert.equal(fake.db.design_documents.find((x) => x.id === DOC_PIN).decision || null, null);
  assert.equal(events(fake, 'quote_approved').length, 2);
  // 다시 누르면 이미 답한 것 — 그 줄만 not_pending, 목록은 비었다
  const again = await call(fake, 'POST', '/public/project/confirmations/decide-all', null, { token, ids: [DOC1], signer_name: '고객' });
  assert.deepEqual(again.json.data.results.map((x) => x.code), ['not_pending']);
  assert.deepEqual((await call(fake, 'POST', '/public/project/confirmations/pending', null, { token })).json.data.items, []);
  // 모르는 토큰은 같은 404
  assert.equal((await call(fake, 'POST', '/public/project/confirmations/pending', null, { token: 'x'.repeat(43) })).status, 404);
});

test('모두 승인 — 기한 지난 확인서는 목록에 없고, 보내 와도 그 줄만 막힌다', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  fake.db.design_documents.find((x) => x.id === DOC1).expires_at = '2026-12-01T00:00:00.000Z';
  const list = await call(fake, 'POST', '/public/project/confirmations/pending', null, { token });
  assert.deepEqual(list.json.data.items, []);
  const r = await call(fake, 'POST', '/public/project/confirmations/decide-all', null, { token, ids: [DOC1], signer_name: '고객' });
  assert.deepEqual(r.json.data.results.map((x) => [x.ok, x.code]), [[false, 'not_pending']]);
});

// ── 「앱에서 보기」 (2026-12-08 대표님 「고객 단추는 고객 링크 하나만 — 그 화면에서 로그인하면 앱 계정에 이어진다」) ──
const GUEST = uid(31); // 고객 본인 계정
const GUEST2 = uid(32);
const claim = (fake, token, user) => call(fake, 'POST', '/public/project/claim', user, { token });

test('앱에서 보기 — 로그인한 계정과 고객 줄을 잇는다 · 일지 · 같은 계정이 다시 누르면 already', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  const r = await claim(fake, token, GUEST);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.data, { project_id: P1, company_name: '가나 팩토리', already: false });
  assert.equal(fake.db.customers[0].user_id, GUEST);
  const joined = events(fake, 'customer_joined');
  assert.equal(joined.length, 1);
  assert.equal(joined[0].project_id, P1);
  assert.ok(!JSON.stringify(joined).includes(PII.name) && !JSON.stringify(joined).includes(token));
  // 링크는 그대로 산다 — 같은 계정이 다시 눌러도 된다 (일지는 한 줄)
  const again = await claim(fake, token, GUEST);
  assert.equal(again.status, 200);
  assert.equal(again.json.data.already, true);
  assert.equal(events(fake, 'customer_joined').length, 1);
  assert.equal((await call(fake, 'POST', '/public/project', null, { token })).status, 200);
});

test('앱에서 보기 — 먼저 이은 계정만 · 그 업체 구성원 계정은 거절 · 그 업체에 고객 줄이 따로 있으면 거절', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  // 그 업체의 대표 · 직원 계정 — 잇지 않는다
  for (const who of [OWNER, STAFF2]) {
    const r = await claim(fake, token, who);
    assert.equal(r.status, 409, JSON.stringify(r.json));
    assert.equal(r.json.code, 'member_account');
  }
  assert.equal(fake.db.customers[0].user_id, null);
  // 다른 업체의 구성원은 고객일 수 있다
  assert.equal((await claim(fake, token, OWNER_B)).status, 200);
  assert.equal(fake.db.customers[0].user_id, OWNER_B);
  // 먼저 이은 계정만
  const late = await claim(fake, token, GUEST);
  assert.equal(late.status, 409);
  assert.equal(late.json.code, 'linked_other');
  assert.equal(fake.db.customers[0].user_id, OWNER_B);

  // 그 업체에 이 계정의 고객 줄이 따로 있다
  const other = await fakeOf();
  other.db.customers.push({ id: rid(2), company_id: A, name: '다른 줄', phone: null, address: null, user_id: GUEST2 });
  const t2 = await newLink(other);
  const dup = await claim(other, t2, GUEST2);
  assert.equal(dup.status, 409);
  assert.equal(dup.json.code, 'already_customer');
  assert.equal(other.db.customers[0].user_id, null);
});

test('앱에서 보기 — 로그인이 없으면 401, 닫은 링크 · 모르는 토큰 · 휴지통 프로젝트는 같은 404, 고객 줄이 없으면 409', async () => {
  const fake = await fakeOf();
  const token = await newLink(fake);
  assert.equal((await claim(fake, token, null)).status, 401);
  assert.equal((await claim(fake, 'x'.repeat(43), GUEST)).status, 404);
  assert.equal((await claim(fake, '', GUEST)).status, 404);
  // 고객 줄이 없는 프로젝트
  const t2 = await newLink(fake, OWNER, P2);
  fake.db.projects.find((p) => p.id === P2).customer_id = null;
  const none = await claim(fake, t2, GUEST);
  assert.equal(none.status, 409);
  assert.equal(none.json.code, 'no_customer');
  // 닫은 링크
  assert.equal((await call(fake, 'POST', `/company/projects/${P1}/customer-link/close`, OWNER, {})).status, 200);
  assert.equal((await claim(fake, token, GUEST)).status, 404);
  assert.equal(fake.db.customers[0].user_id, null);
  assert.equal(events(fake, 'customer_joined').length, 0);
});

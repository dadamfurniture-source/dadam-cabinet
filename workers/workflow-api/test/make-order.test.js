/**
 * 제작의뢰서 — GET /production-requests/:id/order (2026-12-04 대표님 「제작의뢰서 미리보기 만들어서 띄워줘」 → 「제작 시작 누른 때로」).
 *   제작 시작 전 = 지금의 마지막 동결본으로 미리보기 (고객 이름 · 연락처 · 상세 주소를 싣지 않는다),
 *   제작 시작 뒤 = 제작 시작 때까지의 마지막 동결본으로 고정 + 고객 정보. 금액은 없다.
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import { makeOrderNo } from '../src/production-requests/order.js';
import { materialRows, bodyTextOf } from '../src/templates/make-order.js';
import { createFake, callWorker, ENV } from './helpers/distribution-fake.js';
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


const SNAP = (rev, created_at, extra = {}) => ({
  id: xid(50 + rev),
  design_id: D1,
  rev,
  content_hash: `h${rev}`,
  design_title: '시험 주방',
  created_at,
  design_payload: {
    source: 'planner-lite',
    items: [
      {
        labelName: '공간 A',
        categoryId: 'sink',
        w: 2400 + (rev - 1) * 100,
        h: 2330,
        d: 571,
        specs: {
          doorFinishLower: '예림 Prestige Acryl',
          doorColorLower: '아크 플라워블루 YPA-06',
          topColor: '스노우',
          fixtureParts: [{ slot: 'sink', label: '싱크볼', qty: 1, name: '블랑코 Subline 500-U', vendor: '', option: '' }],
        },
      },
    ],
  },
  bom_payload: {
    materials: [{ partId: '0-top', slot: 'top', part: '상판', material: '인조대리석', w: 2400, h: 600, qty: 1 }],
    hardware: [
      { category: '경첩', item: '댐핑', qty: 4 },
      { category: '레일', item: '언더레일', qty: 2 },
    ],
  },
  cut_plan_payload: {
    sheets: [
      { material: 'PB', thickness: 15, partClass: '본체', color: '화이트' },
      { material: 'PB', thickness: 15, partClass: '본체', color: '화이트' },
      { material: 'MDF', thickness: 18, partClass: '도어', color: 'YPA-06' },
    ],
  },
  ...extra,
});

async function html(fake, path, token) {
  const original = globalThis.fetch;
  globalThis.fetch = fake.fetch;
  try {
    const r = await worker.fetch(new Request(`https://api.test${path}`, { headers: { Authorization: `Bearer ${token}` } }), ENV, { waitUntil: () => {} });
    return { status: r.status, type: r.headers.get('Content-Type') || '', text: await r.text() };
  } finally {
    globalThis.fetch = original;
  }
}

test('제작의뢰서 — 제작 대기 미리보기는 지역만, 제작 시작 뒤에는 그때의 동결본으로 고정 + 고객 정보, 금액 없음', async () => {
  const fake = fresh();
  fake.db.designs.push({ id: D1, company_id: M, project_id: P1, name: '시험 주방', title: '시험 주방', source: 'planner-lite', source_ref: 'd-kitchen-01' });
  fake.db.customers[0].phone = '010-0000-0000';
  fake.db.design_site_info.push({ design_id: D1, address: '서울 강남구 시험로 1', address_detail: '101동 1001호' });
  fake.db.design_snapshots.push(SNAP(1, '2026-12-02T01:00:00Z'));
  const id = await held(fake);

  // 제작 대기 — 의뢰한 업체 · 고른 팩토리는 열고, 남은 404
  const mine = await html(fake, `/production-requests/${id}/order`, M_STAFF);
  assert.equal(mine.status, 200, mine.text);
  assert.match(mine.type, /text\/html/);
  const t = mine.text;
  for (const s of ['제작의뢰서', '미리보기', '제작 대기 · 계약금 전', '가나 인테리어', '마바 가구', '서울특별시 강남구', '상판은 따로 발주합니다',
    '2,400 × 2,330 × 571', '예림 Prestige Acryl · 아크 플라워블루 YPA-06', 'PB 15T 화이트', '제작 요청 뒤', '설계 rev 1', makeOrderNo(reqRow(fake, id), 1),
    '경첩 댐핑', '싱크볼 블랑코 Subline 500-U', '상판 인조대리석 스노우', '실측 없음', '실측 전 미확정'])
    assert.ok(t.includes(s), `없음: ${s}`);
  for (const s of ['시험 고객', '010-0000-0000', '101동', '시험 주방 프로젝트'])
    assert.ok(!t.includes(s), `있으면 안 됨: ${s}`);
  assert.doesNotMatch(t, /\d원/); // 금액 없음
  const factory = await html(fake, `/production-requests/${id}/order`, E_STAFF);
  assert.equal(factory.status, 200);
  assert.ok(!factory.text.includes('시험 고객'));
  assert.equal((await html(fake, `/production-requests/${id}/order`, M2_OWNER)).status, 404);
  assert.equal((await html(fake, `/production-requests/${id}/order`, A_OWNER)).status, 404);

  // 제작 시작 전에 다시 보낸 판 → 미리보기는 마지막 판
  fake.db.design_snapshots.push(SNAP(2, '2026-12-02T02:00:00Z'));
  assert.ok((await html(fake, `/production-requests/${id}/order`, M_OWNER)).text.includes('설계 rev 2'));

  // 제작 시작 (계약금 완료)
  fake.db.orders.push({ id: O1, company_id: M, design_id: D1, project_id: P1, status: 'confirmed' });
  fake.db.order_payments.push({ id: xid(8), order_id: O1, stage: 'deposit', amount: 1, paid_on: '2026-12-02' });
  const st = await callWorker(worker, fake, `/production-requests/${id}/start`, M_OWNER, { method: 'POST', body: {} });
  assert.equal(st.status, 200, JSON.stringify(st.json));
  // 시작 뒤에 또 보낸 판은 쓰지 않는다
  fake.setNow(NOW + HOUR);
  fake.db.design_snapshots.push(SNAP(3, new Date(NOW + HOUR).toISOString()));

  for (const who of [M_OWNER, E_OWNER]) {
    const done = await html(fake, `/production-requests/${id}/order`, who);
    assert.equal(done.status, 200, done.text);
    const d = done.text;
    for (const s of ['제작 요청 완료', '계약금 완료', '설계 rev 2', '2,500 × 2,330 × 571', '시험 고객 · 010-0000-0000', '서울 강남구 시험로 1 101동 1001호', '시험 주방 프로젝트'])
      assert.ok(d.includes(s), `없음: ${s}`);
    assert.ok(!d.includes('미리보기'));
    assert.ok(!d.includes('설계 rev 3'));
  }
});

test('제작의뢰서 — 앱으로 보낸 설계가 없으면 사양 칸만 비운다 · 자재 요약은 수량만', async () => {
  const fake = fresh();
  const id = await held(fake);
  const r = await html(fake, `/production-requests/${id}/order`, M_OWNER);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.text.includes('앱으로 보낸 설계 없음'));
  assert.ok(r.text.includes('설계 rev -'));
  const snap = SNAP(1, '2026-12-02T01:00:00Z');
  assert.equal(bodyTextOf(snap), 'PB 15T 화이트');
  assert.deepEqual(materialRows(snap), {
    materials: [
      { name: '몸통 PB 15T 화이트', qty: '2장' },
      { name: '도어재 MDF 18T YPA-06', qty: '1장' },
    ],
    parts: [
      { name: '상판 인조대리석 스노우', qty: '2,400mm' },
      { name: '싱크볼 블랑코 Subline 500-U', qty: '1개' },
      { name: '경첩 댐핑', qty: '4' },
      { name: '레일 언더레일', qty: '2' },
    ],
  });
});

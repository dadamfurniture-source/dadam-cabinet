/**
 * 프로젝트 실측 치수 · 철거 확정 (src/company-project-measure.js · DB 0089 · 2026-12-03 대표님 「견적 정확도 높이기」 1단계).
 *
 * 고정하는 것
 *   1) 철거 줄 — 실측 전(미확정) 금액 없는 줄 · 없음 줄 없음 · 있음 = 부위 길이 합 × m당 · 실측 표가 없으면 예전 셈 · 도어교체만은 늘 없음
 *   2) 검사 — 벽 12개 · 길이 꼭 · 범위 · 철거 상태 · 있음이면 길이 하나 이상 · 메모 200자
 *   3) 어긋남 — 플래너가 실측으로 시작한 벽(items[].wall.measure)만, 길이 · 천장 차이 > 허용 차이(기본 10mm) ·
 *      실측 벽 이름(measureName)이 오면 이름으로 맞춘다 — 그룹이 빠져 차례가 당겨져도 같은 벽 (2026-12-10 r10)
 *   5) 사진 위 선(DB 0103 marks) — 검사 · 선 → 벽(그룹마다, 마지막 치수) · 선 → 철거(종류마다 합) · 지운 사진의 선은 「치수만」 줄로 ·
 *      marks 를 보내면 벽 · 철거를 같이 저장 · 남의 사진 422 · DB 0103 전 409 · 단계 칸에도 같이 싣는다
 *   4) 길 — DB 0089 전 GET ready false · PUT 409 db_pending, 누가(대표 · 실장 · 담당자), 진행 중만, 남의 업체 404, 보낸 칸만 바꾼다
 * 가짜 Supabase 는 test/helpers/distribution-fake.js. 시험 데이터는 모두 가짜다.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import worker from '../src/worker.js';
import { ValidationError, clearHqCompanyCache } from '../src/supabase.js';
import { clearAdminCache } from '../src/reports/admin.js';
import {
  MARKS_MAX,
  MARK_LINES_MAX,
  MEASURE_WALLS_MAX,
  cleanDemolition,
  cleanMarks,
  demolitionOfMarks,
  marksView,
  wallsOfMarks,
  cleanWalls,
  measureMismatches,
  measureWallIndexOf,
  measureUsedOf,
  pinnedDemolitionOf,
} from '../src/company-project-measure.js';
import { DEMOLITION_PENDING_NAME, calculateSheetQuote, extraCostLines } from '../src/quote-sheet.js';
import { DEFAULT_QUOTE } from '../src/production/standards.js';
import { demolitionBlock } from '../src/templates/site-order.js';
import { createFake, callWorker } from './helpers/distribution-fake.js';

const require = createRequire(import.meta.url);
const { FIXTURES, designOf } = require('../../../test-utils/bom-golden/fixtures.js');

beforeEach(() => {
  clearHqCompanyCache();
  clearAdminCache();
});

const SINK = designOf(FIXTURES.sink15);
const Q = { ...DEFAULT_QUOTE };
const demolitionLines = (demolition) => extraCostLines(SINK, Q, null, demolition).filter((l) => l.key === 'demolition');

test('철거 줄 — 예전 셈 · 미확정 · 없음 · 있음', () => {
  // 예전 셈 (실측 표가 없다) — 새 장 상 · 하부 폭 합 7.6m
  const legacy = demolitionLines(undefined);
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].qty, 7.6);
  // 미확정 — 금액 없는 줄 하나
  const pending = demolitionLines(null);
  assert.deepEqual(pending.map((l) => [l.name, l.cost, l.pending]), [[DEMOLITION_PENDING_NAME, 0, true]]);
  // 없음 — 줄 없음
  assert.deepEqual(demolitionLines({ state: 'none' }), []);
  // 있음 — 실측 길이 합 (상부 2400 + 하부 3000 + 키큰장 600 = 6m)
  const yes = demolitionLines({ state: 'yes', upper_mm: 2400, lower_mm: 3000, tall_mm: 600 });
  assert.equal(yes.length, 1);
  assert.equal(yes[0].qty, 6);
  assert.equal(yes[0].cost, 6 * Q.demolitionPerMeter);
});

test('철거 줄 — 도어교체만인 설계는 실측이 있음이어도 줄이 없다', () => {
  const door = { items: SINK.items.map((it) => ({ ...it, categoryId: 'door', category: 'door' })) };
  assert.deepEqual(extraCostLines(door, Q, null, { state: 'yes', upper_mm: 1000 }).filter((l) => l.key === 'demolition'), []);
  assert.deepEqual(extraCostLines(door, Q, null, null).filter((l) => l.key === 'demolition'), []);
});

test('견적 — 미확정 철거는 0원 줄로 적고 합계에 넣지 않는다 · 있음은 합계에 든다', () => {
  const base = { design: SINK, bom: { materials: [], hardware: [] }, cutPlan: null };
  const none = calculateSheetQuote({ ...base, demolition: { state: 'none' } });
  const pending = calculateSheetQuote({ ...base, demolition: null });
  const yes = calculateSheetQuote({ ...base, demolition: { state: 'yes', lower_mm: 1000 } });
  assert.equal(pending.total, none.total);
  const row = pending.items.find((i) => i.name === DEMOLITION_PENDING_NAME);
  assert.deepEqual([row.total, row.unit_price, row.pending], [0, null, true]);
  assert.equal(pending.cost.extras.demolition, undefined);
  assert.ok(yes.total > none.total);
  assert.deepEqual([none.demolition, pending.demolition, yes.demolition], ['none', 'unconfirmed', 'yes']);
  assert.equal(calculateSheetQuote(base).demolition, 'legacy');
  // 거래처 금액에도 같은 줄
  assert.ok(pending.partner.items.some((i) => i.name === DEMOLITION_PENDING_NAME));
});

test('동결본에 박는 실측 — 표가 없으면 undefined(예전 셈), 있으면 철거만', () => {
  assert.equal(measureUsedOf({ ready: false, measure: null }), undefined);
  assert.deepEqual(measureUsedOf({ ready: true, measure: null }), { demolition: null, confirmed_at: null });
  const m = { walls: [{ length: 3000 }], demolition: { state: 'none' }, confirmed_at: '2026-12-03T00:00:00Z' };
  assert.deepEqual(measureUsedOf({ ready: true, measure: m }), { demolition: { state: 'none' }, confirmed_at: '2026-12-03T00:00:00Z' });
  assert.equal(pinnedDemolitionOf({}), undefined);
  assert.equal(pinnedDemolitionOf({ measure_used: { demolition: null } }), null);
  assert.deepEqual(pinnedDemolitionOf({ measure_used: { demolition: { state: 'none' } } }), { state: 'none' });
});

test('벽 검사 — 12개 · 길이 꼭 · 범위 · 이름 자르기', () => {
  assert.deepEqual(cleanWalls([{ name: ' A 벽 ', length: '3200.4', ceiling: 2400, depth: null }]), [
    { name: 'A 벽', length: 3200, ceiling: 2400, depth: null },
  ]);
  assert.throws(() => cleanWalls({}), /목록/);
  assert.throws(() => cleanWalls(Array.from({ length: MEASURE_WALLS_MAX + 1 }, () => ({ length: 1000 }))), /12개/);
  assert.throws(() => cleanWalls([{ ceiling: 2400 }]), /길이을\(를\) 적어|길이/);
  assert.throws(() => cleanWalls([{ length: 50 }]), /100 ~ 30000/);
  assert.throws(() => cleanWalls([{ length: 'abc' }]), /숫자/);
});

test('철거 검사 — 상태 · 있음이면 길이 하나 이상 · 메모', () => {
  assert.equal(cleanDemolition(null), null);
  assert.deepEqual(cleanDemolition({ state: 'none', upper_mm: 900 }), { state: 'none' });
  assert.deepEqual(cleanDemolition({ state: 'yes', upper_mm: 2400, lower_mm: 0, note: ' 타일 보존 ' }), { state: 'yes', upper_mm: 2400, note: '타일 보존' });
  assert.throws(() => cleanDemolition({ state: 'maybe' }), /미확정/);
  assert.throws(() => cleanDemolition({ state: 'yes' }), /하나 이상/);
  assert.throws(() => cleanDemolition({ state: 'yes', upper_mm: 100, note: '가'.repeat(201) }), /200자/);
});

test('어긋남 — 실측으로 시작한 벽만, 허용 차이보다 클 때', () => {
  const measure = { walls: [{ name: 'A', length: 3200, ceiling: 2400 }, { name: null, length: 1800, ceiling: 2400 }] };
  const design = {
    items: [
      { wall: { length: 3210, ceiling: 2400, measure: 0 } }, // 10mm — 허용
      { wall: { length: 1800, ceiling: 2380, measure: 1 } }, // 천장 20mm — 어긋남
      { wall: { length: 5000, ceiling: 2400 } }, // 실측에 잇지 않은 벽 — 보지 않는다
      { w: 2000 }, // 벽 칸이 없는 옛 설계 — 보지 않는다
    ],
  };
  assert.deepEqual(measureMismatches(design, measure, 10), [{ wall: '벽 2', item: 1, field: 'ceiling', design: 2380, measured: 2400, diff: 20 }]);
  assert.equal(measureMismatches(design, measure, 30).length, 0);
  assert.equal(measureMismatches(design, measure, 5).length, 2);
  assert.deepEqual(measureMismatches(design, null, 10), []);
});

test('어긋남 — 실측 벽 이름(measureName)이 오면 이름으로 맞춘다: 그룹이 빠져 차례가 당겨져도 같은 벽 (2026-12-10 r10)', () => {
  // 처음 실측: 벽 A · B · C → 플래너가 셋째 벽을 「벽 C」(차례 2)에 이었다
  const line = (group, kind, mm) => ({ group, kind, mm });
  const first = cleanWalls(wallsOfMarks(cleanMarks([{ file: null, lines: [line(0, 'length', 3000), line(1, 'length', 1800), line(2, 'length', 2400), line(2, 'ceiling', 2400)] }])));
  assert.deepEqual(first.map((w) => w.name), ['벽 A', '벽 B', '벽 C']);
  // 다시 실측: 벽 B 의 길이 선을 지웠다 → 벽 목록 [벽 A, 벽 C] — 벽 C 가 차례 1 로 당겨진다
  const again = cleanWalls(wallsOfMarks(cleanMarks([{ file: null, lines: [line(0, 'length', 3000), line(1, 'ceiling', 2400), line(2, 'length', 2400), line(2, 'ceiling', 2400)] }])));
  assert.deepEqual(again.map((w) => [w.name, w.length]), [['벽 A', 3000], ['벽 C', 2400]]);
  const measure = { walls: again };
  const named = { items: [{ wall: { length: 2400, ceiling: 2400, measure: 2, measureName: '벽 C' } }] };
  assert.deepEqual(measureMismatches(named, measure, 10), [], '이름으로 벽 C 와 견준다 — 차이 없음');
  const off = { items: [{ wall: { length: 2450, ceiling: 2400, measure: 2, measureName: '벽 C' } }] };
  assert.deepEqual(measureMismatches(off, measure, 10), [{ wall: '벽 C', item: 0, field: 'length', design: 2450, measured: 2400, diff: 50 }]);
  // 옛 플래너(이름 없음)는 예전 그대로 차례 — 차례 2 가 없어졌으니 보지 않는다, 차례 1 이면 지금 그 자리의 벽(벽 C)
  assert.deepEqual(measureMismatches({ items: [{ wall: { length: 9999, ceiling: 2400, measure: 2 } }] }, measure, 10), []);
  assert.equal(measureMismatches({ items: [{ wall: { length: 1800, ceiling: 2400, measure: 1 } }] }, measure, 10)[0].wall, '벽 C');
  // 이름의 벽이 이제 없다(벽 B — 길이 선을 지움) → 차례 1 의 다른 벽(벽 C)과 견주지 않는다
  assert.deepEqual(measureMismatches({ items: [{ wall: { length: 1800, ceiling: 2400, measure: 1, measureName: '벽 B' } }] }, measure, 10), []);
  // 이름이 차례 자리에 그대로 있으면 그 자리 — 같은 이름이 둘이어도 (옛 숫자 칸으로 적은 실측) 가리킨 자리를 먼저
  const twin = { walls: [{ name: '창 쪽', length: 1000, ceiling: 2400 }, { name: '창 쪽', length: 2000, ceiling: 2400 }] };
  assert.deepEqual(measureMismatches({ items: [{ wall: { length: 2000, ceiling: 2400, measure: 1, measureName: '창 쪽' } }] }, twin, 10), []);
  // 빈 이름은 이름이 없는 것과 같다 (차례)
  assert.deepEqual(measureMismatches({ items: [{ wall: { length: 3000, ceiling: 2400, measure: 0, measureName: '  ' } }] }, measure, 10), []);
});

test('measureWallIndexOf — 이름 먼저 · 없으면 차례 · 없는 벽은 -1', () => {
  const walls = [{ name: '벽 A' }, { name: '벽 C' }, { name: null }];
  assert.equal(measureWallIndexOf(walls, { measure: 2, measureName: '벽 C' }), 1);
  assert.equal(measureWallIndexOf(walls, { measure: 1, measureName: '벽 C' }), 1);
  assert.equal(measureWallIndexOf(walls, { measure: 1, measureName: '벽 B' }), -1);
  assert.equal(measureWallIndexOf(walls, { measure: 2 }), 2);
  assert.equal(measureWallIndexOf(walls, { measure: 3 }), -1);
  assert.equal(measureWallIndexOf(walls, { measureName: '벽 A' }), 0, '차례 없이 이름만 와도 맞춘다');
  assert.equal(measureWallIndexOf(walls, {}), -1);
  assert.equal(measureWallIndexOf(null, { measure: 0 }), -1);
});

test('철거 지시서의 철거 범위 칸 — 있음 = 부위 · 합계 · 메모, 미확정 = 현장 확인, 옛 문서 = 없음', () => {
  const html = demolitionBlock({ state: 'yes', upper_mm: 2400, lower_mm: 3000, note: '<b>타일</b>' });
  assert.match(html, /상부장/);
  assert.match(html, /5,400|5400/);
  assert.match(html, /&lt;b&gt;타일/);
  assert.doesNotMatch(html, /키큰장/);
  assert.match(demolitionBlock({ state: 'unconfirmed' }), /실측 전/);
  assert.equal(demolitionBlock(undefined), '');
});

// ── 길 ──
const uid = (n) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cid = (n) => `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = cid(1);
const B = cid(2);
const OWNER = uid(11);
const STAFF = uid(13); // P1 담당
const STAFF2 = uid(14);
const OWNER_B = uid(21);
const CUS = rid(1);
const P1 = rid(11);
const P3 = rid(13); // 보류
const PB = rid(15); // 남의 업체

function tables({ measures = true, settings = [], files = null } = {}) {
  const project = (id, extra = {}) => ({ id, company_id: A, customer_id: CUS, title: '예시', status: 'active', created_at: '2026-11-01T00:00:00Z', assignee_id: null, ...extra });
  return {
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
    customers: [{ id: CUS, company_id: A, name: '김고객' }],
    projects: [project(P1, { assignee_id: STAFF }), project(P3, { status: 'on_hold' }), project(PB, { company_id: B })],
    company_settings: settings,
    ...(measures ? { project_measures: [] } : {}),
    ...(files ? { project_files: files } : {}),
  };
}
const call = (fake, path, token, opts) => callWorker(worker, fake, path, token, opts);
const get = (fake, id, token = OWNER) => call(fake, `/company/projects/${id}/measure`, token);
const put = (fake, id, body, token = OWNER) => call(fake, `/company/projects/${id}/measure`, token, { method: 'PUT', body });

test('길 — DB 0089 전: GET ready false · PUT 409 db_pending', async () => {
  const fake = createFake({ tables: tables({ measures: false }) });
  const g = await get(fake, P1);
  assert.equal(g.status, 200, JSON.stringify(g.json));
  assert.deepEqual(g.json.data, { project_id: P1, ready: false, measure: null, tolerance: 10, marks_ready: false, marks: [] });
  const p = await put(fake, P1, { demolition: { state: 'none' } });
  assert.equal(p.status, 409);
  assert.equal(p.json.code, 'db_pending');
});

test('길 — 적고 읽기 · 보낸 칸만 바꾼다 · 허용 차이는 생산 설정', async () => {
  const fake = createFake({ tables: tables({ settings: [{ company_id: A, settings: { quote: { measureTolerance: 15 } } }] }) });
  const empty = await get(fake, P1);
  assert.deepEqual(empty.json.data, { project_id: P1, ready: true, measure: null, tolerance: 15, marks_ready: true, marks: [] });

  const a = await put(fake, P1, { walls: [{ name: 'A', length: 3200, ceiling: 2400, depth: 600 }] }, STAFF);
  assert.equal(a.status, 200, JSON.stringify(a.json));
  assert.deepEqual(a.json.data.measure.walls, [{ name: 'A', length: 3200, ceiling: 2400, depth: 600 }]);
  assert.equal(a.json.data.measure.demolition, null);
  assert.ok(a.json.data.measure.confirmed_at);

  const b = await put(fake, P1, { demolition: { state: 'yes', upper_mm: 2400 } });
  assert.equal(b.status, 200, JSON.stringify(b.json));
  assert.equal(b.json.data.measure.walls.length, 1, '벽은 그대로');
  assert.deepEqual(b.json.data.measure.demolition, { state: 'yes', upper_mm: 2400 });
  assert.equal(fake.db.project_measures.length, 1, '프로젝트에 한 줄');
  assert.equal(fake.db.project_measures[0].confirmed_by, OWNER);
  assert.equal(fake.db.project_measures[0].company_id, A);

  // 구성원이면 누구나 읽는다 (플래너)
  const r = await get(fake, P1, STAFF2);
  assert.equal(r.status, 200);
  assert.equal(r.json.data.measure.demolition.state, 'yes');
});

test('길 — 누가 · 어느 프로젝트 · 검사', async () => {
  const fake = createFake({ tables: tables() });
  const other = await put(fake, P1, { demolition: { state: 'none' } }, STAFF2);
  assert.equal(other.status, 403);
  assert.equal(other.json.code, 'not_allowed');
  const held = await put(fake, P3, { demolition: { state: 'none' } });
  assert.equal(held.status, 409);
  assert.equal(held.json.code, 'not_active');
  assert.equal((await put(fake, PB, { demolition: { state: 'none' } })).status, 404);
  assert.equal((await get(fake, PB)).status, 404);
  assert.equal((await put(fake, P1, {})).status, 422);
  assert.equal((await put(fake, P1, { demolition: { state: 'yes' } })).status, 422);
  assert.equal(fake.db.project_measures.length, 0);
});

// ── 동결 — 견적에 실측 철거를 박는다 (snapshots.js createSnapshot · previewQuote) ──
import { createSnapshot, previewQuote } from '../src/snapshots.js';
import { HQ, companyRoute } from './fixtures/company.js';

const specRequire = createRequire(import.meta.url);
const { specOf } = specRequire('../../../test-utils/assembly-fixtures.js');

/** PostgREST 가짜 — 동결본 · 실측 줄을 기억한다. measures = null 이면 실측 표가 없다 (DB 0089 전) */
async function withSnapshots(measures, fn) {
  const original = globalThis.fetch;
  const rows = [];
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    const method = init.method || 'GET';
    if (u.pathname.endsWith('/design_snapshots')) {
      if (method === 'POST') {
        const row = { id: `S${rows.length + 1}`, created_at: '2026-12-03T00:00:00Z', ...JSON.parse(init.body) };
        rows.push(row);
        return json([row], 201);
      }
      const hash = u.searchParams.get('content_hash');
      const sid = u.searchParams.get('id');
      const or = u.searchParams.get('or');
      if (sid) return json(rows.filter((r) => `eq.${r.id}` === sid));
      if (hash) return json(rows.filter((r) => `eq.${r.content_hash}` === hash).slice(0, 1));
      if (or) {
        // 같은 내용의 가장 새 판 (snapshots.js latestByContentQuery) — 처음 판 또는 「~p」 를 붙인 판, rev 내림
        const base = /content_hash\.eq\.([^,]+),/.exec(or)[1];
        return json(rows.filter((r) => r.content_hash === base || r.content_hash.startsWith(`${base}~p`)).sort((a, b) => b.rev - a.rev).slice(0, 1));
      }
      return json(rows.slice().sort((a, b) => b.rev - a.rev).slice(0, 1));
    }
    if (u.pathname.endsWith('/project_measures')) {
      if (!measures) return json({ code: '42P01', message: 'relation "public.project_measures" does not exist' }, 404);
      return json(measures.filter((m) => `eq.${m.project_id}` === u.searchParams.get('project_id')));
    }
    if (companyRoute(u)) return companyRoute(u);
    if (u.pathname.endsWith('/designs')) return json([{ id: 'D1', user_id: 'U1', title: '시험 설계', company_id: HQ, project_id: 'P1' }]);
    if (u.pathname.endsWith('/pricing_rule_sets')) return json([{ id: 'RS1', name: 'seed', is_active: true }]);
    if (u.pathname.endsWith('/pricing_rules')) return json([]);
    throw new Error('unexpected fetch ' + method + ' ' + u);
  };
  const error = console.error;
  console.error = () => {};
  try {
    return await fn(rows);
  } finally {
    globalThis.fetch = original;
    console.error = error;
  }
}
const SENV = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const SUSER = { id: 'U1' };
globalThis.dlog = globalThis.dlog || (() => {});
const sinkBody = () => {
  const { design, materials } = specOf('sink15');
  return { design, bom: { materials } };
};
const demolitionRow = (q) => q.items.find((i) => /철거/.test(i.name));

// ── 사진 위 선 (2026-12-08 대표님 「선마다 종류 · 선은 그룹(벽 A · B …)으로 · 사진 한 장에 A · B 함께」 — DB 0103) ──
const F1 = rid(31);
const F2 = rid(32);
const FX = rid(39); // 설계 단계에 올린 사진 (실측 사진이 아니다)
const fileRow = (id, extra = {}) => ({ id, company_id: A, project_id: P1, stage: 'measure', path: `${A}/${P1}/measure/${id}.jpg`, created_by: OWNER, created_at: '2026-12-08T01:00:00Z', deleted_at: null, ...extra });
const FILES = () => [fileRow(F1), fileRow(F2), fileRow(FX, { stage: 'design' })];
const line = (group, kind, mm, a = [0.1, 0.2], b = [0.6, 0.2]) => ({ group, kind, mm, a, b });
const bare = (group, kind, mm) => ({ group, kind, mm });

test('선 검사 — 사진 번호 · 같은 사진 두 번 · 그룹 12개 · 종류 · 자리 0 ~ 1 · 「치수만」 줄에는 자리가 없다', () => {
  const ok = cleanMarks([
    { file: F1.toUpperCase(), lines: [{ group: 0, kind: 'length', mm: '2400', a: [0.08123456, 0.2], b: [0.62, 0.2] }, line(1, 'other', null)] },
    { file: null, lines: [{ group: 0, kind: 'depth', mm: 600, a: [9, 9] }] },
  ]);
  assert.deepEqual(ok, [
    { file: F1, lines: [{ group: 0, kind: 'length', mm: 2400, a: [0.0812, 0.2], b: [0.62, 0.2] }, { group: 1, kind: 'other', mm: null, a: [0.1, 0.2], b: [0.6, 0.2] }] },
    { file: null, lines: [{ group: 0, kind: 'depth', mm: 600 }] },
  ]);
  assert.deepEqual(cleanMarks([]), []);
  const bad = (marks) => assert.throws(() => cleanMarks(marks), ValidationError);
  bad('x');
  bad(Array.from({ length: MARKS_MAX + 1 }, () => ({ file: null, lines: [] })));
  bad([{ file: 'nope', lines: [] }]);
  bad([{ file: F1, lines: [] }, { file: F1, lines: [] }]);
  bad([{ file: null, lines: [] }, { lines: [] }]);
  bad([{ file: F1 }]);
  bad([{ file: null, lines: Array.from({ length: MARK_LINES_MAX + 1 }, () => bare(0, 'other', 1)) }]);
  bad([{ file: null, lines: [bare(MEASURE_WALLS_MAX, 'length', 1000)] }]);
  bad([{ file: null, lines: [bare(-1, 'length', 1000)] }]);
  bad([{ file: null, lines: [bare(0, 'width', 1000)] }]);
  bad([{ file: null, lines: [bare(0, 'length', 'abc')] }]);
  bad([{ file: F1, lines: [bare(0, 'length', 1000)] }]); // 사진 위 선인데 자리가 없다
  bad([{ file: F1, lines: [line(0, 'length', 1000, [0.1, 1.2])] }]);
  bad([{ file: F1, lines: [line(0, 'length', 1000, [0.1])] }]);
});

test('선 → 벽 — 그룹마다 한 줄 「벽 A」…, 그 종류의 마지막 치수, 사진이 달라도 같은 그룹, 길이 선이 없는 그룹은 벽이 아니다', () => {
  const marks = cleanMarks([
    { file: F1, lines: [line(0, 'length', 2400), line(0, 'ceiling', 2285), line(1, 'length', 1800), line(2, 'ceiling', 2300), line(0, 'other', 55)] },
    { file: F2, lines: [line(1, 'depth', 620), line(0, 'length', 2410), line(1, 'ceiling', null)] },
  ]);
  assert.deepEqual(wallsOfMarks(marks), [
    { name: '벽 A', length: 2410, ceiling: 2285, depth: null },
    { name: '벽 B', length: 1800, ceiling: null, depth: 620 },
  ]);
  assert.deepEqual(wallsOfMarks([]), []);
});

test('선 → 철거 — 종류마다 더한다 · 선이 없으면 상태가 정한다 · 선이 있는데 「없음」은 422', () => {
  const marks = cleanMarks([
    { file: F1, lines: [line(0, 'demo_lower', 2400), line(1, 'demo_lower', 1800), line(0, 'demo_upper', 2400), line(0, 'demo_tall', null)] },
    { file: null, lines: [bare(0, 'demo_wardrobe', 3000)] },
  ]);
  assert.deepEqual(demolitionOfMarks(marks, undefined, undefined), { state: 'yes', lower_mm: 4200, upper_mm: 2400, wardrobe_mm: 3000 });
  assert.deepEqual(cleanDemolition(demolitionOfMarks(marks, 'yes', ' 싱크대 뒤 타일 ')), { state: 'yes', upper_mm: 2400, lower_mm: 4200, wardrobe_mm: 3000, note: '싱크대 뒤 타일' });
  assert.throws(() => demolitionOfMarks(marks, 'none'), ValidationError);
  assert.throws(() => demolitionOfMarks(marks, 'maybe'), ValidationError);
  const none = cleanMarks([{ file: F1, lines: [line(0, 'length', 2400)] }]);
  assert.equal(demolitionOfMarks(none, undefined), null);
  assert.equal(demolitionOfMarks(none, null), null);
  assert.deepEqual(demolitionOfMarks(none, 'none'), { state: 'none' });
  // 있음인데 철거 선이 없다 — 철거 검사가 막는다
  assert.throws(() => cleanDemolition(demolitionOfMarks(none, 'yes')), ValidationError);
});

test('선 보기 — 버킷 경로는 싣지 않는다 · 지운 사진의 선은 「치수만」 줄로 옮긴다 (치수는 남긴다)', () => {
  const raw = [
    { file: F1, path: 'x/1.jpg', lines: [line(0, 'length', 2400)] },
    { file: F2, path: 'x/2.jpg', lines: [line(1, 'length', 1800), { nope: true }] },
    { file: null, path: null, lines: [bare(0, 'depth', 600)] },
    'x',
  ];
  assert.deepEqual(marksView(raw, new Set([F1])), [
    { file: F1, lines: [line(0, 'length', 2400)] },
    { file: null, lines: [bare(1, 'length', 1800), bare(0, 'depth', 600)] },
  ]);
  // 사진을 확인하지 못했으면 그대로
  assert.equal(marksView(raw, null).length, 3);
  assert.deepEqual(marksView(null, null), []);
  // 「치수만」 묶음은 맨 뒤로 옮기지 않는다 — 저장한 자리 그대로 (지운 사진의 선은 처음 나온 「치수만」 자리에 모은다). 빈 묶음은 싣지 않는다
  const first = [
    { file: null, path: null, lines: [bare(0, 'length', 3000)] },
    { file: F1, path: 'x/1.jpg', lines: [line(0, 'length', 3200)] },
    { file: F2, path: 'x/2.jpg', lines: [line(1, 'length', 1800)] },
  ];
  assert.deepEqual(marksView(first, null), [
    { file: null, lines: [bare(0, 'length', 3000)] },
    { file: F1, lines: [line(0, 'length', 3200)] },
    { file: F2, lines: [line(1, 'length', 1800)] },
  ]);
  assert.deepEqual(marksView(first, new Set([F1])), [
    { file: null, lines: [bare(0, 'length', 3000), bare(1, 'length', 1800)] },
    { file: F1, lines: [line(0, 'length', 3200)] },
  ]);
  assert.deepEqual(marksView([{ file: null, lines: [] }, { file: F1, lines: [line(0, 'length', 3200)] }], null), [{ file: F1, lines: [line(0, 'length', 3200)] }]);
});

test('보이는 값 = 저장되는 값 — 예전 숫자(벽 A 3000) 뒤에 사진 선 3200: 받은 차례의 마지막(3200)을 저장하고, 묶음 차례를 그대로 돌려준다 (2026-12-09)', async () => {
  // 화면(segan/measure-marks.js bodyOf)은 묶음을 처음 나온 차례로 보낸다 — 예전 숫자는 「치수만」 줄로 맨 앞에 있다
  const marks = [
    { file: null, lines: [bare(0, 'length', 3000), bare(0, 'ceiling', 2400)] },
    { file: F1, lines: [line(0, 'length', 3200)] },
  ];
  assert.deepEqual(wallsOfMarks(cleanMarks(marks)), [{ name: '벽 A', length: 3200, ceiling: 2400, depth: null }]);
  // 차례가 거꾸로면(사진 선 뒤에 적은 「치수만」 줄) 「치수만」 줄이 마지막
  assert.equal(wallsOfMarks(cleanMarks([marks[1], marks[0]]))[0].length, 3000);

  const fake = createFake({ tables: tables({ files: FILES() }) });
  // 예전 숫자 칸으로 적어 둔 프로젝트
  assert.equal((await put(fake, P1, { walls: [{ name: '주방', length: 3000, ceiling: 2400 }] })).status, 200);
  const a = await put(fake, P1, { marks }, STAFF);
  assert.equal(a.status, 200, JSON.stringify(a.json));
  assert.deepEqual(a.json.data.measure.walls, [{ name: '벽 A', length: 3200, ceiling: 2400, depth: null }]);
  assert.deepEqual(a.json.data.marks, marks);
  // 다시 읽어도 같은 차례 — 화면이 그대로 다시 저장하면 같은 값이 저장된다
  const g = await get(fake, P1, STAFF2);
  assert.deepEqual(g.json.data.marks, marks);
  const b = await put(fake, P1, { marks: g.json.data.marks }, STAFF);
  assert.equal(b.json.data.measure.walls[0].length, 3200);
});

test('길 — 선을 보내면 벽 · 철거를 같이 저장한다 · 읽으면 선이 돌아온다 · 지운 사진의 선은 「치수만」 줄', async () => {
  const fake = createFake({ tables: tables({ files: FILES() }) });
  const marks = [
    { file: F1, lines: [line(0, 'length', 2400), line(0, 'ceiling', 2285), line(0, 'demo_lower', 2400), line(1, 'length', 1800)] },
    { file: null, lines: [bare(1, 'depth', 600)] },
  ];
  const a = await put(fake, P1, { marks, demolition_note: '상판 포함' }, STAFF);
  assert.equal(a.status, 200, JSON.stringify(a.json));
  assert.deepEqual(a.json.data.measure.walls, [
    { name: '벽 A', length: 2400, ceiling: 2285, depth: null },
    { name: '벽 B', length: 1800, ceiling: null, depth: 600 },
  ]);
  assert.deepEqual(a.json.data.measure.demolition, { state: 'yes', lower_mm: 2400, note: '상판 포함' });
  assert.equal(a.json.data.marks_ready, true);
  assert.deepEqual(a.json.data.marks, marks);
  // 저장한 줄에는 버킷 경로가 같이 있다 (DB 0103 의 모양) — 화면에는 주지 않는다
  assert.deepEqual(fake.db.project_measures[0].marks.map((m) => [m.file, m.path]), [[F1, fileRow(F1).path], [null, null]]);
  assert.ok(!JSON.stringify(a.json.data).includes('/measure/'));

  // 선을 모두 지우고 「철거 없음」
  const b = await put(fake, P1, { marks: [], demolition_state: 'none' });
  assert.equal(b.status, 200, JSON.stringify(b.json));
  assert.deepEqual([b.json.data.measure.walls, b.json.data.measure.demolition, b.json.data.marks], [[], { state: 'none' }, []]);

  // 사진을 지우면 그 선은 「치수만」 줄로 (벽 · 철거 값은 다시 저장하기 전까지 그대로)
  await put(fake, P1, { marks });
  fake.db.project_files.find((f) => f.id === F1).deleted_at = '2026-12-09T00:00:00Z';
  const g = await get(fake, P1, STAFF2);
  assert.deepEqual(g.json.data.marks, [
    { file: null, lines: [bare(0, 'length', 2400), bare(0, 'ceiling', 2285), bare(0, 'demo_lower', 2400), bare(1, 'length', 1800), bare(1, 'depth', 600)] },
  ]);
  assert.equal(g.json.data.measure.walls.length, 2);
});

test('길 — 선 검사: 남의 사진 · 다른 단계 사진 · 벽 · 철거와 함께 못 보낸다 · 길이 범위 · 선이 있는데 없음', async () => {
  const fake = createFake({ tables: tables({ files: [...FILES(), fileRow(rid(33), { project_id: PB, company_id: B })] }) });
  const one = (file) => [{ file, lines: [line(0, 'length', 2400)] }];
  for (const body of [
    { marks: one(FX) },
    { marks: one(rid(33)) },
    { marks: one(rid(38)) },
    { marks: one(F1), walls: [] },
    { marks: one(F1), demolition: null },
    { marks: [{ file: F1, lines: [line(0, 'length', 50)] }] },
    { marks: [{ file: F1, lines: [line(0, 'demo_upper', 1000)] }], demolition_state: 'none' },
    { marks: one(F1), demolition_state: 'yes' },
    { marks: one(F1), demolition_state: 'yes', demolition_note: 'x'.repeat(201) },
  ]) {
    const r = await put(fake, P1, body);
    assert.equal(r.status, 422, JSON.stringify([body, r.json]));
  }
  assert.equal(fake.db.project_measures.length, 0);
  assert.equal((await put(fake, P1, { marks: one(F1) }, STAFF2)).status, 403);
  assert.equal((await put(fake, P3, { marks: [] })).json.code, 'not_active');
});

test('길 — DB 0103 전: 읽으면 marks_ready false, 선을 보내면 409 db_pending, 벽 · 철거만 보내는 길은 그대로', async () => {
  const fake = createFake({ tables: tables({ files: FILES() }), marks: false });
  const g = await get(fake, P1);
  assert.deepEqual(g.json.data, { project_id: P1, ready: true, measure: null, tolerance: 10, marks_ready: false, marks: [] });
  const p = await put(fake, P1, { marks: [{ file: F1, lines: [line(0, 'length', 2400)] }] });
  assert.equal(p.status, 409);
  assert.equal(p.json.code, 'db_pending');
  assert.match(p.json.message || p.json.error || JSON.stringify(p.json), /0103/);
  assert.equal(fake.db.project_measures.length, 0);
  const old = await put(fake, P1, { walls: [{ length: 3000 }], demolition: { state: 'none' } });
  assert.equal(old.status, 200, JSON.stringify(old.json));
  assert.equal(old.json.data.marks_ready, false);
  assert.equal(old.json.data.measure.walls[0].length, 3000);
});

test('단계 칸 — 실측 단계 자료의 size 에 선을 같이 싣는다', async () => {
  const fake = createFake({ tables: { ...tables({ files: FILES() }), project_visits: [], designs: [], consultations: [], planner_drafts: [] } });
  const marks = [{ file: F1, lines: [line(0, 'length', 2400)] }];
  assert.equal((await put(fake, P1, { marks })).status, 200);
  const r = await call(fake, `/company/projects/${P1}/stages/measure`, OWNER);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.data.size.marks_ready, true);
  assert.deepEqual(r.json.data.size.marks, marks);
  assert.equal(r.json.data.size.measure.walls[0].name, '벽 A');
});

test('동결 — DB 0089 전이면 예전 셈 그대로 (measure_used 없음)', async () => {
  await withSnapshots(null, async (rows) => {
    await createSnapshot(SENV, { designId: 'D1', user: SUSER, body: sinkBody() });
    const q = rows[0].quote_payload;
    assert.equal(q.measure_used, undefined);
    assert.equal(q.demolition, 'legacy');
    assert.equal(demolitionRow(q).name, '기존 철거');
  });
});

test('동결 — 실측 전이면 0원 미확정 줄 · 철거를 확정하면 같은 설계라도 새 판 · 다시 계산해도 박힌 값', async () => {
  const measures = [];
  await withSnapshots(measures, async (rows) => {
    const a = await createSnapshot(SENV, { designId: 'D1', user: SUSER, body: sinkBody() });
    const qa = rows[0].quote_payload;
    assert.deepEqual(qa.measure_used, { demolition: null, confirmed_at: null });
    assert.deepEqual([demolitionRow(qa).name, demolitionRow(qa).total], [DEMOLITION_PENDING_NAME, 0]);
    assert.equal(qa.demolition, 'unconfirmed');

    // 같은 설계를 다시 보내면 그 판
    assert.equal((await createSnapshot(SENV, { designId: 'D1', user: SUSER, body: sinkBody() })).reused, true);

    // 실측에서 철거 있음 (하부 3000) → 새 판, 철거 3m
    measures.push({ id: 'M1', project_id: 'P1', walls: [], demolition: { state: 'yes', lower_mm: 3000 }, confirmed_at: '2026-12-03T01:00:00Z' });
    const b = await createSnapshot(SENV, { designId: 'D1', user: SUSER, body: sinkBody() });
    assert.equal(b.reused, false);
    assert.notEqual(rows[1].content_hash, rows[0].content_hash);
    const qb = rows[1].quote_payload;
    assert.equal(demolitionRow(qb).quantity, '3m');
    assert.ok(qb.total > qa.total);

    // 실측이 다시 바뀌어도 첫 판을 다시 계산하면 박힌 값(미확정)
    measures[0].demolition = { state: 'none' };
    const again = await previewQuote(SENV, { snapshotId: a.snapshot.id, user: SUSER });
    assert.equal(again.quote.total, qa.total);
    assert.equal(demolitionRow(again.quote).name, DEMOLITION_PENDING_NAME);
  });
});

// 2026-12-08 대표님 「① 추천 진행」 — 「단가 없음」 줄이 있던 판은 다시 보내면 지금 단가로 새 판 (snapshots.js shouldReprice)
test('동결 — 단가 없음 줄이 있던 판을 다시 보내면 지금 단가로 새 판, 한 번 더 보내면 그 새 판', async () => {
  await withSnapshots([], async (rows) => {
    await createSnapshot(SENV, { designId: 'D1', user: SUSER, body: sinkBody() });
    const base = rows[0].content_hash;
    // 그때는 걸레받이카바 값이 없었다 — 판에 「단가 없음」 줄이 남은 모습
    rows[0].quote_payload = { ...rows[0].quote_payload, missing_prices: [{ kind: 'hardware', name: '걸레받이카바', qty: 1, unit: '개' }], settings_used: { ...rows[0].quote_payload.settings_used, kickCover: 0 } };

    const b = await createSnapshot(SENV, { designId: 'D1', user: SUSER, body: sinkBody() });
    assert.equal(b.reused, false);
    assert.equal(rows.length, 2);
    assert.ok(rows[1].content_hash.startsWith(`${base}~p`), '앞은 같은 내용 해시');
    assert.equal(rows[1].rev, rows[0].rev + 1);

    const c = await createSnapshot(SENV, { designId: 'D1', user: SUSER, body: sinkBody() });
    assert.deepEqual([c.reused, c.snapshot.id, rows.length], [true, rows[1].id, 2]);
  });
});

test('동결 — 단가 없음 줄이 없던 판은 다시 보내도 그 판 (설정이 바뀌어도 이미 나간 금액 그대로)', async () => {
  await withSnapshots([], async (rows) => {
    await createSnapshot(SENV, { designId: 'D1', user: SUSER, body: sinkBody() });
    rows[0].quote_payload = { ...rows[0].quote_payload, missing_prices: [], settings_used: { ...rows[0].quote_payload.settings_used, kickCover: 0 } };
    const b = await createSnapshot(SENV, { designId: 'D1', user: SUSER, body: sinkBody() });
    assert.deepEqual([b.reused, rows.length], [true, 1]);
  });
});

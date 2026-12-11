/**
 * @jest-environment node
 *
 * 팩토리에 넘긴 A/S 의 옛 방문 일정 옮기기 (2026-12-11, 점검 결정 r5 뒤 q2) — scripts/as-visit-handover.mjs
 *
 * 고정하는 것:
 *   1) 갈래 — 열린 접수(requested · received) · 수주한 업체의 작업자 배정 없음 · 받은 팩토리 쪽 설계 있음 → 옮긴다.
 *      끝났거나 거둔 접수는 그대로 · 작업자 배정이 있으면 못 옮김 · 팩토리 쪽 설계가 없으면 못 옮김
 *   2) 기본은 읽기만 — BEGIN · UPDATE 가 없다. 건수만 찍는다 (id 없음)
 *   3) --go — BEGIN → 잠그고(FOR UPDATE) 다시 센 것으로 옮긴다 → COMMIT → 다시 센다. 바꾸는 것은 일정 줄의 설계 하나,
 *      UPDATE 는 설계가 센 때 그대로일 때만. 실패하면 ROLLBACK
 *   4) 문장 — 후보는 「일정의 설계 업체 ≠ 받은 팩토리」, 고르는 설계는 서버 takenDesignOf 와 같은 차례
 *
 * 가짜 DB(pg Client 흉내)는 명령이 보내는 문장만 안다. 행 · id 는 모두 지어낸 시험 값이다. 실DB 에 닿지 않는다.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCRIPT = pathToFileURL(path.join(ROOT, 'scripts/as-visit-handover.mjs')).href;

const MANAGER = 'c-manager'; // 수주한 업체 (영업 사원 업체)
const FACTORY = 'c-factory'; // 받은 팩토리

/** 지어낸 DB — 접수 · 일정 · 설계(업체) · 살아 있는 작업 · 팩토리 쪽 설계(takenDesignOf 결과) */
function baseState() {
  return {
    designs: { 'd-m1': MANAGER, 'd-m2': MANAGER, 'd-m3': MANAGER, 'd-m4': MANAGER, 'd-m5': MANAGER, 'd-f1': FACTORY, 'd-f2': FACTORY, 'd-m6': MANAGER },
    schedules: { s1: 'd-m1', s2: 'd-m2', s3: 'd-m3', s4: 'd-m4', s5: 'd-m5', s6: 'd-f2', s7: 'd-m6' },
    as: [
      { id: 'a1', state: 'requested', handler: FACTORY, schedule: 's1', target: 'd-f1' }, // 옮긴다
      { id: 'a2', state: 'received', handler: FACTORY, schedule: 's2', target: 'd-f1' }, // 옮긴다
      { id: 'a3', state: 'done', handler: FACTORY, schedule: 's3', target: 'd-f1' }, // 끝남 — 그대로
      { id: 'a4', state: 'received', handler: FACTORY, schedule: 's4', target: 'd-f1' }, // 작업자 배정 — 못 옮김
      { id: 'a5', state: 'received', handler: FACTORY, schedule: 's5', target: null }, // 팩토리 쪽 설계 없음
      { id: 'a6', state: 'received', handler: FACTORY, schedule: 's6', target: 'd-f2' }, // 이미 팩토리 설계 — 후보 아님
      { id: 'a7', state: 'received', handler: null, schedule: 's7', target: null }, // 넘기지 않은 접수 — 후보 아님
    ],
    jobs: ['s4'],
  };
}

/**
 * 자식 node(ESM)에서 명령을 돌린다. hook: 'close-before-lock' 이면 BEGIN 을 받은 순간 a2 를 끝냄으로 바꾼다
 * (센 뒤 · 잠그기 전에 다른 사람이 바꾼 것). 'fail-update' 면 두 번째 UPDATE 에서 던진다.
 */
function runScript(argv, state, hook = '') {
  const code = `import * as m from ${JSON.stringify(SCRIPT)};
const state = ${JSON.stringify(state)};
const hook = ${JSON.stringify(hook)};
const sql = [];
let updates = 0;
const norm = (s) => s.replace(/\\s+/g, ' ').trim();
const client = {
  async query(text, params) {
    const t = norm(text);
    sql.push({ t, params: params || null });
    if (t === 'BEGIN') { if (hook === 'close-before-lock') state.as.find((a) => a.id === 'a2').state = 'done'; return { rows: [], rowCount: 0 }; }
    if (t === 'COMMIT' || t === 'ROLLBACK') return { rows: [], rowCount: 0 };
    if (t.startsWith(norm(m.CANDIDATES_SQL))) {
      const rows = state.as
        .filter((a) => a.handler && a.schedule && state.designs[state.schedules[a.schedule]] !== a.handler)
        .map((a) => ({ as_id: a.id, state: a.state, schedule_id: a.schedule, from_design: state.schedules[a.schedule], has_job: state.jobs.includes(a.schedule), to_design: a.target }));
      return { rows, rowCount: rows.length };
    }
    if (t === norm(m.MOVE_SQL)) {
      updates += 1;
      if (hook === 'fail-update' && updates === 2) throw new Error('boom');
      const [id, to, from] = params;
      if (state.schedules[id] !== from) return { rows: [], rowCount: 0 };
      state.schedules[id] = to;
      return { rows: [], rowCount: 1 };
    }
    throw new Error('모르는 문장: ' + t.slice(0, 80));
  },
};
const logs = [];
let err = null;
try { await m.run(${JSON.stringify(argv)}, { client, log: (l) => logs.push(l) }); } catch (e) { err = e.message; }
console.log(JSON.stringify({ logs, sql, state, err }));`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, encoding: 'utf8' });
  return JSON.parse(out.trim().split('\n').pop());
}

function pure(expr) {
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `import * as m from ${JSON.stringify(SCRIPT)};\nconsole.log(JSON.stringify(${expr}));`], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return JSON.parse(out.trim());
}

describe('scripts/as-visit-handover.mjs — 팩토리에 넘긴 A/S 의 옛 방문 일정', () => {
  test('갈래 — 열린 접수 · 작업자 배정 없음 · 팩토리 쪽 설계 있음만 옮긴다', () => {
    const r = pure(`[
      m.classify({ state: 'requested', has_job: false, to_design: 'd' }),
      m.classify({ state: 'received', has_job: false, to_design: 'd' }),
      m.classify({ state: 'done', has_job: false, to_design: 'd' }),
      m.classify({ state: 'cancelled', has_job: true, to_design: null }),
      m.classify({ state: 'received', has_job: true, to_design: 'd' }),
      m.classify({ state: 'received', has_job: false, to_design: null }),
    ]`);
    expect(r).toEqual(['move', 'move', 'closed', 'closed', 'has_job', 'no_design']);
  });

  test('문장 — 후보는 받은 팩토리 것이 아닌 일정의 설계, 고르는 설계는 서버 takenDesignOf 와 같은 차례', () => {
    const src = fs.readFileSync(path.join(ROOT, 'scripts/as-visit-handover.mjs'), 'utf8');
    expect(src).toMatch(/a\.handler_company_id IS NOT NULL\s+AND d\.company_id IS DISTINCT FROM a\.handler_company_id/);
    // 가장 새 수주(취소 뺌)의 설계 → 없으면 먼저 만든 설계 (company-sites.js takenDesignOf)
    expect(src).toMatch(/o\.status <> 'cancelled'\s+ORDER BY o\.created_at DESC LIMIT 1\)/);
    expect(src).toMatch(/ORDER BY fd\.created_at ASC LIMIT 1\)/);
    // 바꾸는 칸은 설계 하나 — 센 때 그대로일 때만
    expect(src).toMatch(/UPDATE public\.design_schedules SET design_id = \$2::uuid, updated_at = now\(\)\s+WHERE id = \$1::uuid AND design_id = \$3::uuid/);
    const server = fs.readFileSync(path.join(ROOT, 'workers/workflow-api/src/company-sites.js'), 'utf8');
    expect(server).toMatch(/order: 'created_at\.asc'/);
    expect(server).toMatch(/status: 'neq\.cancelled', select: 'id,design_id', order: 'created_at\.desc'/);
  });

  test('기본은 읽기만 — 바꾸는 문장 없이 건수만 찍는다 (id 없음)', () => {
    const r = runScript([], baseState());
    expect(r.err).toBeNull();
    expect(r.sql.map((s) => s.t.slice(0, 6))).toEqual(['SELECT']);
    expect(r.sql[0].t).not.toMatch(/FOR UPDATE/);
    expect(r.logs).toEqual([
      '팩토리에 넘긴 A/S 의 옛 방문 일정 세기 (읽기만 — 아무것도 바꾸지 않는다)',
      '  옮길 것 — 열린 접수 · 받은 팩토리 쪽 설계 있음: 2건',
      '  그대로 둠 — 끝났거나 거둔 접수(지난 방문): 1건',
      '  못 옮김 — 수주한 업체가 그 방문에 작업자를 배정해 둠: 1건',
      '  못 옮김 — 받은 팩토리 쪽 프로젝트에 설계가 없음: 1건',
      '바꾼 것 없음. 옮기려면 끝에 --go',
    ]);
    expect(r.state.schedules).toEqual(baseState().schedules);
    for (const l of r.logs) expect(l).not.toMatch(/\b[as]\d\b|d-[mf]\d|c-(manager|factory)/);
  });

  test('--go — 한 트랜잭션에서 잠그고 다시 센 뒤 옮기고, 끝에 다시 센다', () => {
    const r = runScript(['--go'], baseState());
    expect(r.err).toBeNull();
    const kinds = r.sql.map((s) => (s.t.startsWith('SELECT') ? (/FOR UPDATE OF a, s$/.test(s.t) ? 'LOCK' : 'SELECT') : s.t.slice(0, 6)));
    expect(kinds).toEqual(['SELECT', 'BEGIN', 'LOCK', 'UPDATE', 'UPDATE', 'COMMIT', 'SELECT']);
    // 바뀐 것은 열린 두 접수의 일정 설계뿐 — 받은 팩토리 쪽 설계로
    expect(r.state.schedules).toEqual({ ...baseState().schedules, s1: 'd-f1', s2: 'd-f1' });
    expect(r.sql.filter((s) => s.t.startsWith('UPDATE')).map((s) => s.params)).toEqual([
      ['s1', 'd-f1', 'd-m1'],
      ['s2', 'd-f1', 'd-m2'],
    ]);
    expect(r.logs).toContain('옮김: 방문 일정 2건 (받은 팩토리 쪽 설계로)');
    // 끝에 다시 센 것 — 옮길 것 0, 남은 셋은 그대로
    expect(r.logs.slice(-5)).toEqual([
      '옮긴 뒤 다시 셈:',
      '  옮길 것 — 열린 접수 · 받은 팩토리 쪽 설계 있음: 0건',
      '  그대로 둠 — 끝났거나 거둔 접수(지난 방문): 1건',
      '  못 옮김 — 수주한 업체가 그 방문에 작업자를 배정해 둠: 1건',
      '  못 옮김 — 받은 팩토리 쪽 프로젝트에 설계가 없음: 1건',
    ]);
  });

  test('--go — 센 뒤 잠그기 전에 끝난 접수는 옮기지 않는다 (잠근 뒤 다시 센 것으로 옮긴다)', () => {
    const r = runScript(['--go'], baseState(), 'close-before-lock');
    expect(r.err).toBeNull();
    expect(r.state.schedules).toEqual({ ...baseState().schedules, s1: 'd-f1' });
    expect(r.logs).toContain('옮김: 방문 일정 1건 (받은 팩토리 쪽 설계로)');
  });

  test('--go — 옮기다 실패하면 ROLLBACK 하고 멈춘다', () => {
    const r = runScript(['--go'], baseState(), 'fail-update');
    expect(r.err).toBe('boom');
    const ts = r.sql.map((s) => s.t);
    expect(ts).toContain('ROLLBACK');
    expect(ts).not.toContain('COMMIT');
  });
});

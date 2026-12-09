/**
 * @jest-environment node
 */
/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, __dirname */
/**
 * database/migrations/0110_design_documents_payload_server_only.sql 정적 시험 (DB 없이).
 *
 *   문서 본문(render_payload — 견적 원가 · 마진율 · 쓴 설정 · 단가)은 서버만 읽는다. 나머지 칸은 그대로.
 *   역할별 동작은 database/probes/0110-design-documents-payload.json 이 실DB 트랜잭션에서 본다.
 *   화면이 이 표를 직접(REST) 읽지 않는다는 것도 여기서 고정한다 — 직접 읽는 화면이 생기면 select=* 가 42501 이 된다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'database', 'migrations');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8').split('\r\n').join('\n');
const SQL = read('0110_design_documents_payload_server_only.sql');
const BASE = read('0000_baseline.sql');
/** 줄 주석을 뺀 본문 */
const CODE = SQL.split('\n')
  .map((l) => l.replace(/--.*$/, ''))
  .join('\n');
const flat = CODE.replace(/\s+/g, ' ');

const TABLE = 'design_documents';
const HIDDEN = ['render_payload'];

/** 기준 SQL 의 표 칸 이름들 (CREATE TABLE 순서) */
function baseColumns(table) {
  const start = BASE.indexOf(`CREATE TABLE public.${table} (`);
  const body = BASE.slice(start, BASE.indexOf('\n);', start));
  return body
    .split('\n')
    .slice(1)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('CONSTRAINT'))
    .map((l) => l.split(' ')[0]);
}

/** 0001 부터의 파일이 이 표에 더한 칸 (ADD COLUMN) — 더했으면 GRANT 목록에도 있어야 읽힌다 */
function laterColumns(table) {
  const out = [];
  for (const f of fs
    .readdirSync(DIR)
    .filter((n) => /^\d{4}_.*\.sql$/.test(n) && !n.startsWith('0000_'))
    .sort()) {
    const text = read(f)
      .split('\n')
      .map((l) => l.replace(/--.*$/, ''))
      .join(' ')
      .replace(/\s+/g, ' ');
    const re = new RegExp(`ALTER TABLE (?:ONLY )?public\\.${table}\\b[^;]*;`, 'g');
    for (const stmt of text.match(re) || []) {
      for (const m of stmt.matchAll(/ADD COLUMN (?:IF NOT EXISTS )?(\w+)/g)) out.push(m[1]);
    }
  }
  return out;
}

function grantedColumns() {
  const m = flat.match(
    new RegExp(`GRANT SELECT \\(([^)]*)\\) ON TABLE public\\.${TABLE} TO authenticated;`)
  );
  expect(m).not.toBeNull();
  return m[1].split(',').map((s) => s.trim());
}

describe('0110 — 형식', () => {
  test('트랜잭션 문이 없다 (도구가 감싼다)', () => {
    expect(CODE).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK|START\s+TRANSACTION|END)\b/im);
  });

  test('표 · 행 · 정책을 지우거나 고치지 않는다 (칸 권한 · 설명만)', () => {
    expect(CODE).not.toMatch(
      /\b(DROP\s+TABLE|DELETE\s+FROM|TRUNCATE|DROP\s+COLUMN|DROP\s+POLICY|CREATE\s+POLICY)\b/i
    );
    expect(CODE).not.toMatch(/^\s*(INSERT|UPDATE|ALTER)\b/im);
    const stmts = flat
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    expect(stmts.map((s) => s.split(' ')[0])).toEqual(['REVOKE', 'GRANT', 'COMMENT']);
  });
});

describe('0110 — 문서 본문은 서버로만', () => {
  test('기준선: authenticated 에 표 전체가 열려 있었다', () => {
    expect(BASE).toContain(`GRANT ALL ON TABLE public.${TABLE} TO authenticated, service_role;`);
    expect(baseColumns(TABLE)).toContain('render_payload');
  });

  test('표 전체 읽기를 거두고, render_payload 만 빼고 나머지 칸은 그대로 읽게', () => {
    expect(flat).toContain(`REVOKE SELECT ON TABLE public.${TABLE} FROM authenticated;`);
    expect(flat.indexOf('REVOKE SELECT')).toBeLessThan(flat.indexOf('GRANT SELECT'));
    const granted = grantedColumns();
    for (const c of HIDDEN) expect(granted).not.toContain(c);
    const expected = baseColumns(TABLE)
      .concat(laterColumns(TABLE))
      .filter((c) => !HIDDEN.includes(c));
    expect([...granted].sort()).toEqual([...new Set(expected)].sort());
    // 고객 금액 · 목록에 쓰는 칸은 그대로
    for (const c of [
      'id',
      'design_id',
      'doc_type',
      'doc_no',
      'status',
      'title',
      'totals',
      'created_at',
    ])
      expect(granted).toContain(c);
  });

  test('authenticated 에게 표 전체 읽기를 다시 주지 않고, 서버(service_role) 권한은 건드리지 않는다', () => {
    expect(CODE).not.toMatch(
      new RegExp(`GRANT\\s+(SELECT|ALL)\\s+ON\\s+TABLE\\s+public\\.${TABLE}\\b`, 'i')
    );
    expect(CODE).not.toMatch(/service_role|anon\b/);
  });
});

describe('0110 — 이 표를 직접(REST) 읽는 화면이 없다', () => {
  // 서버 · 도구 · 시험 · 문서는 뺀다 — 브라우저에 실리는 것만 본다
  const SKIP = new Set([
    'node_modules',
    '__tests__',
    'database',
    'docs',
    'workers',
    'mcp-server',
    'scripts',
    'tools',
    'test-utils',
    'coverage',
    'dist',
  ]);
  const EXT = /\.(html|js|mjs|ts|tsx|jsx)$/;

  function walk(dir, out) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, out);
      else if (EXT.test(e.name)) out.push(p);
    }
    return out;
  }

  test('브라우저 쪽 파일(segan · js · admin · planner · *.html …)에 design_documents 가 없다 — 서버(workflow-api)로만 읽는다', () => {
    const hits = walk(ROOT, [])
      .filter((p) => fs.readFileSync(p, 'utf8').includes(TABLE))
      .map((p) => path.relative(ROOT, p).split(path.sep).join('/'));
    expect(hits).toEqual([]);
  });
});

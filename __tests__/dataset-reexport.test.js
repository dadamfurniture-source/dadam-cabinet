/**
 * @jest-environment node
 *
 * 옛 학습 내보내기 파일 세기 · 지우기 — scripts/dataset-reexport.mjs (2026-12-11, 점검 결정 q8 ①).
 *
 * 고정하는 것:
 *   1) 기본은 세기만 — 지우기 호출 없음 · 건수 · 날짜 · 크기만 찍는다 (표본 id · 파일 내용 없음)
 *   2) 옛 파일(exports/ 아래 날짜 파일 · latest)에 든 표본을 겹치지 않게 세고, 지금 dataset_exportable 과 견준다
 *      (지금도 내보내는 것 · 이제 빠지는 것 · 옛 파일에 없던 것)
 *   3) --go — 다시 센 뒤 exports/ 파일만 모두 지운다 (밖의 파일은 그대로), 다시 만들기는 관리자 단추 · 밤 cron 에 맡긴다
 *   4) 키가 없으면 세기는 파일 수 · 크기만, --go 는 멈춘다
 *   5) 내보내기가 쓰는 자리(버킷 · 폴더 · 파일 이름)가 export.js · wrangler.toml 과 같다
 *
 * 가짜 DB(pg Client 흉내) · 가짜 버킷으로 자식 node 에서 돌린다 (ESM). 실DB · 실제 버킷에 닿지 않는다.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCRIPT = pathToFileURL(path.join(ROOT, 'scripts/dataset-reexport.mjs')).href;
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const line = (id) => JSON.stringify({ sample_id: id, source: 'dadam_collection', image: { url: 'https://example.supabase.co/x.jpg' }, attrs: { title: '시험' } });
const jsonl = (ids) => ids.map(line).join('\n') + '\n';

function world() {
  return {
    objects: {
      'exports/2026-11-01.jsonl': jsonl(['dadam:post:a', 'dadam:post:b']),
      'exports/2026-12-09.jsonl': jsonl(['dadam:post:a', 'dadam:gen:c:room']) + 'not json\n',
      'exports/latest.jsonl': jsonl(['dadam:post:a', 'dadam:gen:c:room']),
      'notes/readme.txt': 'x',
    },
    exportable: [
      { sample_id: 'dadam:post:a', source: 'dadam_collection' },
      { sample_id: 'dadam:post:d', source: 'dadam_collection' },
      { sample_id: 'planner-lite:x', source: 'dadam_planner' },
    ],
  };
}

function runScript(argv, state, { noKey = false } = {}) {
  const code = `import * as m from ${JSON.stringify(SCRIPT)};
const state = ${JSON.stringify(state)};
const sql = [];
const calls = [];
const client = {
  async query(text, params = []) {
    const s = text.replace(/\\s+/g, ' ').trim();
    sql.push(s);
    if (s.startsWith("SELECT name, COALESCE((metadata->>'size')::bigint, 0) AS size FROM storage.objects WHERE bucket_id = $1")) {
      if (params[0] !== 'datasets') throw new Error('bucket ' + params[0]);
      return { rows: Object.keys(state.objects).sort().map((name) => ({ name, size: String(Buffer.byteLength(state.objects[name])) })) };
    }
    if (s === 'SELECT sample_id, source FROM public.dataset_exportable') return { rows: state.exportable };
    throw new Error('unexpected sql: ' + s);
  },
};
const storage = ${noKey ? 'null' : `{
  async download(name) { calls.push(['download', name]); return state.objects[name]; },
  async remove(names) { calls.push(['remove', names]); let n = 0; for (const k of names) if (k in state.objects) { delete state.objects[k]; n++; } return n; },
}`};
const lines = [];
let error = null;
try {
  await m.run(${JSON.stringify(argv)}, { client, storage, log: (l) => lines.push(l) });
} catch (e) { error = e.message; }
console.log(JSON.stringify({ lines, sql, calls, state, error }));`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, encoding: 'utf8' }));
}

const bytesOf = (s) => Buffer.byteLength(s);

describe('scripts/dataset-reexport.mjs', () => {
  test('세기만 — 옛 파일 수 · 크기 · 날짜, 옛 표본과 지금 견줌을 건수로만 찍고 아무것도 지우지 않는다', () => {
    const w = world();
    const r = runScript([], w);
    const total = ['exports/2026-11-01.jsonl', 'exports/2026-12-09.jsonl', 'exports/latest.jsonl'].reduce((s, k) => s + bytesOf(w.objects[k]), 0);
    expect(r.error).toBeNull();
    expect(r.lines).toEqual([
      '옛 학습 내보내기 세기 (읽기만 — 아무것도 바꾸지 않는다)',
      `  옛 내보내기 파일 (버킷 datasets/exports/): 3개 · ${(total / 1024 / 1024).toFixed(2)}MB — 날짜 파일 2개 (2026-11-01 ~ 2026-12-09)`,
      '  exports/ 밖 파일: 1개 (건드리지 않는다)',
      '  옛 파일에 든 표본 (겹치지 않게): 3개 — 지금도 내보내는 것 1개 · 이제 빠지는 것 2개 (읽지 못한 줄 1)',
      '  지금 다시 만들면: 3줄 (dadam_collection 2 · dadam_planner 1) — 옛 파일에 없던 것 2개',
      '바꾼 것 없음. 옛 파일을 지우려면 끝에 --go',
    ]);
    expect(r.calls.filter((c) => c[0] === 'remove')).toEqual([]);
    // exports/ 밖 파일은 열지도 않는다
    expect(r.calls.map((c) => c[1])).toEqual(['exports/2026-11-01.jsonl', 'exports/2026-12-09.jsonl', 'exports/latest.jsonl']);
    expect(r.lines.join('\n')).not.toMatch(/dadam:|planner-lite:|시험|example\.supabase/);
    expect(r.sql.filter((s) => /^(DELETE|UPDATE|INSERT|BEGIN)/.test(s))).toEqual([]);
  });

  test('--go — 다시 센 뒤 exports/ 파일만 모두 지우고, 다시 만들기는 관리자 단추 · 밤 cron 이라고 알린다', () => {
    const r = runScript(['--go'], world());
    expect(r.error).toBeNull();
    expect(r.lines[0]).toBe('옛 학습 내보내기 — 다시 센 뒤 지운다');
    expect(r.lines.slice(-3)).toEqual([
      '지움: 옛 내보내기 파일 3개',
      '남은 exports/ 파일: 0개',
      '다시 만들기: 관리자 화면 「학습 데이터셋」의 「지금 내보내기」를 누른다 (안 누르면 오늘 밤 KST 03:30 에 만든다)',
    ]);
    expect(r.calls.filter((c) => c[0] === 'remove')).toEqual([['remove', ['exports/2026-11-01.jsonl', 'exports/2026-12-09.jsonl', 'exports/latest.jsonl']]]);
    expect(Object.keys(r.state.objects)).toEqual(['notes/readme.txt']);
    // 지우기 전에 센다 (파일 목록 → 지금 내보낼 표본 → 파일 읽기 → 지우기)
    const firstRemove = r.calls.findIndex((c) => c[0] === 'remove');
    expect(r.calls.slice(0, firstRemove).every((c) => c[0] === 'download')).toBe(true);
  });

  test('키가 없으면 세기는 파일 수 · 크기만, --go 는 멈춘다', () => {
    const r = runScript([], world(), { noKey: true });
    expect(r.lines[3]).toBe('  옛 파일 안은 읽지 않았다 (SUPABASE_SECRET_KEY 없음) — 파일 수 · 크기만');
    expect(r.lines[4]).toBe('  지금 다시 만들면: 3줄 (dadam_collection 2 · dadam_planner 1)');
    const g = runScript(['--go'], world(), { noKey: true });
    expect(g.error).toMatch(/SUPABASE_SECRET_KEY/);
    expect(g.lines).toEqual([]);
  });

  test('옛 파일이 없으면 0개 · 지우기 호출 없음', () => {
    const r = runScript(['--go'], { objects: {}, exportable: [] });
    expect(r.lines).toEqual([
      '옛 학습 내보내기 — 다시 센 뒤 지운다',
      '  옛 내보내기 파일 (버킷 datasets/exports/): 0개 · 0.00MB',
      '  옛 파일에 든 표본 (겹치지 않게): 0개 — 지금도 내보내는 것 0개 · 이제 빠지는 것 0개',
      '  지금 다시 만들면: 0줄 — 옛 파일에 없던 것 0개',
      '지움: 옛 내보내기 파일 0개',
      '남은 exports/ 파일: 0개',
      '다시 만들기: 관리자 화면 「학습 데이터셋」의 「지금 내보내기」를 누른다 (안 누르면 오늘 밤 KST 03:30 에 만든다)',
    ]);
    expect(r.calls).toEqual([]);
  });

  test('내보내기가 쓰는 자리와 같다 — 버킷 datasets · exports/{날짜}.jsonl · exports/latest.jsonl', () => {
    const exp = read('workers/dataset-api/src/export.js');
    expect(exp).toContain("env.EXPORT_BUCKET || 'datasets'");
    expect(exp).toContain("prefix = 'exports'");
    expect(exp).toContain('`${prefix}/${day}.jsonl`');
    expect(exp).toContain('`${prefix}/latest.jsonl`');
    expect(read('workers/dataset-api/wrangler.toml')).toMatch(/^EXPORT_BUCKET = "datasets"$/m);
    // 관리자 화면 단추 이름 — 명령이 안내하는 글과 같다
    const admin = read('admin/dataset.html');
    expect(admin).toContain('<title>학습 데이터셋');
    expect(admin).toContain('지금 내보내기</button>');
  });
});

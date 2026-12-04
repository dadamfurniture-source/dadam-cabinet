/**
 * DB 0098 — 연출컷 품목 화면 이름 셋 (database/migrations/0098_item_names.sql)
 *   2026-12-04 대표님: 서재 → 책장 · 사무실 → 책상장 · 침실 → 헤드보드장 (앱 전체).
 *   시공사례 게시물 중 AI 연출컷에서 왔고 옛 이름 그대로인 줄만 바꾼다. 표는 열 가지 전부.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const raw = (name) =>
  fs
    .readFileSync(path.join(ROOT, 'database', 'migrations', name), 'utf8')
    .split('\r\n')
    .join('\n');
const casePairs = (sql, from) => {
  const at = sql.indexOf('CASE g.category', from);
  const out = {};
  for (const m of sql.slice(at, sql.indexOf('END', at)).matchAll(/WHEN '([^']+)' THEN '([^']+)'/g))
    out[m[1]] = m[2];
  return out;
};

describe('0098 품목 화면 이름', () => {
  const f = raw('0098_item_names.sql');
  const body = f.replace(/^--.*$/gm, '');

  test('새 이름 표 = 0049 표에서 셋만 바뀜', () => {
    const before = casePairs(raw('0049_collection_info.sql'), 0);
    const after = casePairs(body, 0);
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(after).toEqual({
      ...before,
      office: '책상장',
      study: '책장',
      bedroom: '헤드보드장',
    });
  });

  test('옛 이름 표 = 0049 의 그 셋 · 옛 이름 그대로인 AI 연출컷 게시물만', () => {
    const before = casePairs(raw('0049_collection_info.sql'), 0);
    const old = casePairs(body, body.indexOf('END AS place_label'));
    expect(old).toEqual({ office: before.office, study: before.study, bedroom: before.bedroom });
    expect(body).toContain("p2.source = 'ai_render'");
    expect(body).toContain("g.category IN ('office', 'study', 'bedroom')");
    expect(body).toContain('AND p.place_label = v.old_label;');
  });

  test('바꾸는 것은 collection_posts.place_label 하나 · 트랜잭션 문 없음', () => {
    expect(body.match(/\bUPDATE\b/g)).toHaveLength(1);
    expect(body).toMatch(
      /UPDATE public\.collection_posts p\s+SET place_label = v\.place_label\s+FROM/
    );
    expect(body).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK|DELETE|INSERT|ALTER|CREATE|DROP)\b/);
  });
});

/**
 * DB 0107 — 현장 자료 (database/migrations/0107_site_archive.sql)
 *   2026-12-09 대표님 「삼성노트 현장 사진은 시공사례에 올리는 거 아니고, 데이터베이스로 사용할 거임」 → 「진행」.
 *   site_archive_sites · site_archive_photos · site_archive_measures · 버킷 site-archive — 모두 서버만.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const f = fs
  .readFileSync(path.join(ROOT, 'database', 'migrations', '0107_site_archive.sql'), 'utf8')
  .split('\r\n')
  .join('\n');

const SPACES = [
  'kitchen',
  'fridge',
  'wardrobe',
  'shoe',
  'dressroom',
  'storage',
  'vanity',
  'study',
  'bath',
  'utility',
  'living',
  'veranda',
  'commercial',
  'material',
  'other',
];
const TABLES = ['site_archive_sites', 'site_archive_photos', 'site_archive_measures'];

function arrayIn(constraint) {
  const m = f.match(new RegExp(`${constraint} CHECK \\([^\\n]*?ARRAY\\[([^\\]]*)\\]`));
  if (!m) return null;
  return [...m[1].matchAll(/'([a-z_]+)'::text/g)].map((x) => x[1]);
}

describe('0107 현장 자료', () => {
  test('공간 열쇠 — 세 표가 같은 열다섯 가지 (같은 차례)', () => {
    expect(arrayIn('site_archive_sites_spaces_check')).toEqual(SPACES);
    expect(arrayIn('site_archive_photos_space_check')).toEqual(SPACES);
    expect(arrayIn('site_archive_measures_space_check')).toEqual(SPACES);
  });

  test('다시 올려도 겹치지 않게 — 출처 · 번호, 현장 · 원본, 현장 · 원본 · 차례가 한 줄', () => {
    expect(f).toContain('CONSTRAINT site_archive_sites_source_key UNIQUE (source, source_ref)');
    expect(f).toContain('CONSTRAINT site_archive_photos_ref_key UNIQUE (site_id, source_ref)');
    expect(f).toContain(
      'CONSTRAINT site_archive_measures_ref_key UNIQUE (site_id, source_ref, seq)'
    );
  });

  test('지우기 — 현장을 지우면 사진 · 치수도, 사진을 지우면 치수의 사진 자리만 비운다', () => {
    expect(f).toContain(
      'CONSTRAINT site_archive_photos_site_fkey FOREIGN KEY (site_id) REFERENCES public.site_archive_sites(id) ON DELETE CASCADE'
    );
    expect(f).toContain(
      'CONSTRAINT site_archive_measures_site_fkey FOREIGN KEY (site_id) REFERENCES public.site_archive_sites(id) ON DELETE CASCADE'
    );
    expect(f).toContain(
      'CONSTRAINT site_archive_measures_photo_fkey FOREIGN KEY (photo_id) REFERENCES public.site_archive_photos(id) ON DELETE SET NULL'
    );
  });

  test('사진 자리는 버킷 안 p/ · t/ 의 .jpg 만', () => {
    expect(f).toContain("CHECK (path ~ '^p/[A-Za-z0-9_-]{1,64}\\.jpg$'::text)");
    expect(f).toContain(
      "CHECK ((thumb_path IS NULL) OR (thumb_path ~ '^t/[A-Za-z0-9_-]{1,64}\\.jpg$'::text))"
    );
  });

  test('권한 — 서버만 (정책 없음 · anon · authenticated 에 아무것도 주지 않는다)', () => {
    for (const t of TABLES) {
      expect(f).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
      expect(f).toContain(
        `REVOKE ALL ON TABLE public.${t} FROM PUBLIC, anon, authenticated, service_role;`
      );
      expect(f).toContain(
        `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.${t} TO service_role;`
      );
    }
    expect(f).not.toMatch(/CREATE POLICY/);
    expect(f).not.toMatch(/TO (anon|authenticated)\b/);
  });

  test('버킷 site-archive — 비공개 · JPEG 만 · 10MB, storage 정책 없음', () => {
    expect(f).toContain(
      "VALUES ('site-archive', 'site-archive', false, 10485760, ARRAY['image/jpeg'])"
    );
    expect(f).not.toMatch(/storage\.objects/);
  });

  test('다시 돌려도 같다 · 이미 있는 표는 바꾸지 않는다', () => {
    expect(f).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK)\s*;/);
    expect(f).not.toMatch(/\bDROP\s+(TABLE|COLUMN)\b/i);
    expect(f).not.toMatch(/ALTER TABLE (?!public\.site_archive_)/);
    for (const t of TABLES) expect(f).toContain(`CREATE TABLE IF NOT EXISTS public.${t} (`);
    expect(f).toMatch(/ON CONFLICT \(id\) DO UPDATE/);
  });
});

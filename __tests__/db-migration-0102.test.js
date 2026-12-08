/**
 * DB 0102 — 우리 집 · 공간 (database/migrations/0102_houses.sql)
 *   2026-12-08 대표님 「이대로 진행」 — 연출컷 탭 공간 맵(안 B). 고객 본인 집만 (답 「고객 집 먼저」).
 *   houses (계정마다 하나) · house_rooms (집마다 1 ~ 10, 종류 = segan/house-data.js SPACES) · generations.house_room_id.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const f = fs
  .readFileSync(path.join(ROOT, 'database', 'migrations', '0102_houses.sql'), 'utf8')
  .split('\r\n')
  .join('\n');

function houseData() {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'segan', 'house-data.js'), 'utf8'), ctx);
  return ctx.window.SeganHouseData;
}

describe('0102 우리 집 · 공간', () => {
  test('공간 종류 = segan/house-data.js SPACES 키 (같은 차례)', () => {
    const m = f.match(/house_rooms_kind_check CHECK \(kind = ANY \(ARRAY\[([^\]]*)\]/);
    expect(m).not.toBeNull();
    const kinds = [...m[1].matchAll(/'([a-z_]+)'::text/g)].map((x) => x[1]);
    expect(kinds).toEqual(houseData().ORDER);
  });

  test('집은 계정마다 하나 · 공간 이름 1 ~ 20자 · 꼭지점 0 ~ 9 (house-data MAX 10 · NAME_MAX 20)', () => {
    const d = houseData();
    expect(d.MAX).toBe(10);
    expect(d.NAME_MAX).toBe(20);
    expect(f).toContain('CONSTRAINT houses_user_key UNIQUE (user_id)');
    expect(f).toContain('CHECK (char_length(btrim(name)) BETWEEN 1 AND 20)');
    expect(f).toContain('CHECK ("position" BETWEEN 0 AND 9)');
    expect(f).toMatch(/>= 10 THEN\s+RAISE EXCEPTION 'house_rooms_limit/);
  });

  test('지우기 — 계정 → 집 → 공간은 같이, 공간 · 연출컷은 서로 비우기만', () => {
    expect(f).toContain('FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE');
    expect(f).toContain('FOREIGN KEY (house_id) REFERENCES public.houses(id) ON DELETE CASCADE');
    expect(f).toContain('FOREIGN KEY (pick_generation_id) REFERENCES public.generations(id) ON DELETE SET NULL');
    expect(f).toContain('FOREIGN KEY (house_room_id) REFERENCES public.house_rooms(id) ON DELETE SET NULL');
  });

  test('권한 — 본인 것만, 칸은 정한 것만 · 연출컷의 공간 칸은 읽기만', () => {
    for (const t of ['houses', 'house_rooms']) {
      expect(f).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
      expect(f).toContain(`REVOKE ALL ON TABLE public.${t} FROM PUBLIC, anon, authenticated;`);
      for (const op of ['select', 'insert', 'update', 'delete']) expect(f).toContain(`CREATE POLICY ${t}_${op} ON public.${t}`);
    }
    expect(f).toContain('GRANT UPDATE (name) ON TABLE public.houses TO authenticated;');
    expect(f).toContain('GRANT UPDATE (name, "position", pick_generation_id, pick_index) ON TABLE public.house_rooms TO authenticated;');
    expect(f).toContain('GRANT SELECT (house_room_id) ON TABLE public.generations TO authenticated;');
    expect(f).not.toMatch(/GRANT UPDATE \([^)]*house_room_id/);
    expect(f).not.toMatch(/TO anon/);
  });

  test('다시 돌려도 같다 · 행은 바꾸지 않는다', () => {
    expect(f).toContain('CREATE TABLE IF NOT EXISTS public.houses');
    expect(f).toContain('CREATE TABLE IF NOT EXISTS public.house_rooms');
    expect(f).toContain('ADD COLUMN IF NOT EXISTS house_room_id uuid;');
    expect(f).toContain('DROP CONSTRAINT IF EXISTS generations_house_room_fkey;');
    for (const p of f.matchAll(/CREATE POLICY (\w+) ON/g)) expect(f).toContain(`DROP POLICY IF EXISTS ${p[1]} ON`);
    for (const t of f.matchAll(/CREATE TRIGGER (\w+)/g)) expect(f).toContain(`DROP TRIGGER IF EXISTS ${t[1]} ON`);
    const outside = f.replace(/\$\$[\s\S]*?\$\$/g, ''); // 함수 본문(BEGIN … END) 은 빼고
    expect(outside).not.toMatch(/^\s*(UPDATE|DELETE|INSERT)\b/m);
    expect(outside).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\b/m);
  });

  test('확인표가 있다 — 남의 것 막힘 · 열한 번째 막힘 · 지우기 뒤 모습', () => {
    const probe = JSON.parse(fs.readFileSync(path.join(ROOT, 'database', 'probes', '0102-houses.json'), 'utf8'));
    const all = probe.checks.flatMap((c) => Object.values(c.expect));
    expect(all.filter((x) => x === 'deny').length).toBeGreaterThanOrEqual(8);
    expect(all).toContain('err:23505');
    expect(all.filter((x) => x === 'err:23514')).toHaveLength(3);
    expect(probe.setup.some((s) => s.startsWith('DELETE FROM auth.users'))).toBe(true);
  });
});

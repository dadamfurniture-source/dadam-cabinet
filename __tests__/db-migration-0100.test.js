/**
 * DB 0100 — 회사 등록 요청 (database/migrations/0100_company_register_request.sql)
 *   partner_applications.kind 에 register 를 더하고, register 만 plan expert 를 받는다 (옛 신청은 agent 그대로).
 *   팩토리가 있어야 하는 것은 0011 의 upgrade_company_check(kind = 'new' OR company_id IS NOT NULL)가 지킨다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const raw = (name) =>
  fs
    .readFileSync(path.join(ROOT, 'database', 'migrations', name), 'utf8')
    .split('\r\n')
    .join('\n');

describe('0100 회사 등록 요청', () => {
  const f = raw('0100_company_register_request.sql');

  test('종류 셋 — new · upgrade · register', () => {
    expect(f).toContain(
      "CHECK (kind = ANY (ARRAY['new'::text, 'upgrade'::text, 'register'::text]))"
    );
  });

  test('등급 — 옛 신청은 agent 만, 회사 등록 요청은 expert 도', () => {
    expect(f).toContain(
      "CHECK (plan = 'agent'::text OR (kind = 'register'::text AND plan = 'expert'::text))"
    );
  });

  test('팩토리가 있어야 한다 — 0011 의 제약이 그대로다 (0100 은 건드리지 않는다)', () => {
    expect(raw('0011_partner_signup.sql')).toContain(
      "CONSTRAINT partner_applications_upgrade_company_check CHECK (kind = 'new'::text OR company_id IS NOT NULL)"
    );
    expect(f).not.toMatch(/DROP CONSTRAINT IF EXISTS partner_applications_upgrade_company_check/);
  });

  test('다시 돌려도 같다 — 제약마다 지우고 다시 건다 · 행은 바꾸지 않는다', () => {
    for (const c of ['partner_applications_kind_check', 'partner_applications_plan_check']) {
      expect(f).toContain(`DROP CONSTRAINT IF EXISTS ${c};`);
    }
    expect(f).not.toMatch(/^\s*(UPDATE|DELETE|INSERT)\b/m);
  });

  test('확인표가 있다', () => {
    const probe = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'database', 'probes', '0100-company-register.json'), 'utf8')
    );
    const want = probe.checks.map((c) => c.expect.service_role);
    expect(want.filter((x) => x === 'ok')).toHaveLength(2);
    expect(want.filter((x) => x === 'err:23514')).toHaveLength(4);
  });
});

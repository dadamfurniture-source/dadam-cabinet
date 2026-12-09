/**
 * DB 0111 — 앱 알림 종류 owner_transferred (database/migrations/0111_owner_transferred_notice.sql)
 *   2026-12-10 대표님 r9 「대표 넘기기 — 받는 분에게 알림」. notification_outbox.kind 에 owner_transferred 하나를 더한다.
 *   업체 없이 넣는 종류(notification_outbox_company_check)는 그대로 — 이 알림은 그 팩토리 칸으로 넣는다.
 *   workflow-api messages.js NOTIFICATION_KINDS 와 같은 목록이어야 한다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const raw = (name) =>
  fs
    .readFileSync(path.join(ROOT, 'database', 'migrations', name), 'utf8')
    .split('\r\n')
    .join('\n');
const kindsOf = (sql, constraint) => {
  const at = sql.lastIndexOf(`ADD CONSTRAINT ${constraint}`);
  const m = sql.slice(at).match(/ARRAY\[([^\]]*)\]/);
  return m ? [...m[1].matchAll(/'([a-z_]+)'::text/g)].map((x) => x[1]) : [];
};

describe('0111 대표 넘겨받음 알림 종류', () => {
  const f = raw('0111_owner_transferred_notice.sql');

  test('알림 종류 — 0101 의 모든 종류 + owner_transferred', () => {
    const before = kindsOf(raw('0101_customer_update_consult_address.sql'), 'notification_outbox_kind_check');
    expect(before).toContain('customer_update');
    expect(kindsOf(f, 'notification_outbox_kind_check')).toEqual([...before, 'owner_transferred']);
  });

  test('workflow-api messages.js 의 종류 목록과 같은 모음이다 (차례는 다를 수 있다)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'workers', 'workflow-api', 'src', 'push', 'messages.js'), 'utf8');
    const block = /NOTIFICATION_KINDS = Object\.freeze\(\[([\s\S]*?)\]\)/.exec(src)[1];
    const kinds = [...block.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
    expect(kinds).toContain('owner_transferred');
    expect([...kinds].sort()).toEqual([...kindsOf(f, 'notification_outbox_kind_check')].sort());
  });

  test('업체 없이 넣는 종류는 건드리지 않는다 · 다시 돌려도 같다 · 행은 바꾸지 않는다', () => {
    const code = f.split('\n').filter((l) => !l.startsWith('--')).join('\n');
    expect(code).not.toContain('notification_outbox_company_check');
    expect(f).toContain('DROP CONSTRAINT IF EXISTS notification_outbox_kind_check;');
    expect(f).not.toMatch(/^\s*(UPDATE|DELETE|INSERT)\b/m);
    expect(f).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\b/m);
  });

  test('확인표가 있다 — 넣기 되는 것 · 막히는 것', () => {
    const probe = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'database', 'probes', '0111-owner-transferred-notice.json'), 'utf8')
    );
    const want = probe.checks.map((c) => c.expect.service_role);
    expect(want.filter((x) => x === 'ok')).toHaveLength(1);
    expect(want.filter((x) => x === 'err:23514')).toHaveLength(2);
    // 확인표 규칙: 바꾸기는 setup 에서만, 칸은 읽기 · 넣기 한 문장
    for (const c of probe.checks) expect(c.sql).not.toMatch(/;\s*\S/);
  });
});

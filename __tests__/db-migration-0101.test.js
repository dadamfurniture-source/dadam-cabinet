/**
 * DB 0101 — 고객 앱 알림 · 상담 신청 시공 주소 (database/migrations/0101_customer_update_consult_address.sql)
 *   2026-12-07 대표님 5차 리허설 D5 「고객에게도 앱 알림」 · F28 「상담 신청 때 주소」.
 *   notification_outbox.kind 에 customer_update (업체 없이 넣는 종류) · consultations.address (1 ~ 200자, 비어도 됨).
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

describe('0101 고객 앱 알림 · 상담 주소', () => {
  const f = raw('0101_customer_update_consult_address.sql');

  test('알림 종류 — 0099 의 모든 종류 + customer_update', () => {
    const before = kindsOf(raw('0099_customer_link.sql'), 'notification_outbox_kind_check');
    expect(before).toContain('measure_visit');
    expect(kindsOf(f, 'notification_outbox_kind_check')).toEqual([...before, 'customer_update']);
  });

  test('업체 없이 넣는 종류 — 0095 의 것 + customer_update', () => {
    const before = kindsOf(raw('0095_credit_auto_topup.sql'), 'notification_outbox_company_check');
    expect(before).toContain('topup_expiring');
    expect(kindsOf(f, 'notification_outbox_company_check')).toEqual([...before, 'customer_update']);
  });

  test('상담 주소 — 비어도 되고, 있으면 1 ~ 200자', () => {
    expect(f).toContain('ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS address text;');
    expect(f).toContain('CHECK (address IS NULL OR (char_length(address) BETWEEN 1 AND 200))');
  });

  test('다시 돌려도 같다 — 제약마다 지우고 다시 건다 · 행은 바꾸지 않는다', () => {
    for (const c of ['notification_outbox_kind_check', 'notification_outbox_company_check', 'consultations_address_check']) {
      expect(f).toContain(`DROP CONSTRAINT IF EXISTS ${c};`);
    }
    expect(f).not.toMatch(/^\s*(UPDATE|DELETE|INSERT)\b/m);
    expect(f).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\b/m);
  });

  test('확인표가 있다 — 넣기 되는 것 · 막히는 것', () => {
    const probe = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'database', 'probes', '0101-customer-update-address.json'), 'utf8')
    );
    const want = probe.checks.map((c) => c.expect.service_role);
    expect(want.filter((x) => x === 'ok')).toHaveLength(2);
    expect(want.filter((x) => x === 'err:23514')).toHaveLength(4);
  });
});

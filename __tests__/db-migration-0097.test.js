/**
 * DB 0097 — 팩토리 진행 단계 · 팩토리 완료 보고 · 알림 종류 둘 (database/migrations/0097_factory_stage.sql)
 *   알림 종류는 0095 목록 그대로에 둘만 더하고, 서버 알림 목록(push/messages.js)과 같다.
 *   값은 database/probes/0097-factory-stage.json 이 실DB 트랜잭션에서 본다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const raw = (name) =>
  fs
    .readFileSync(path.join(ROOT, 'database', 'migrations', name), 'utf8')
    .split('\r\n')
    .join('\n');
const kindsOf = (sql) => {
  const m = /notification_outbox_kind_check CHECK \(kind = ANY \(ARRAY\[([^\]]+)\]\)\)/.exec(sql);
  return m ? [...m[1].matchAll(/'([a-z_]+)'::text/g)].map((x) => x[1]) : null;
};
const NEW = ['production_stage', 'production_install'];

describe('0097 팩토리 진행 단계', () => {
  const f = raw('0097_factory_stage.sql');

  test('알림 종류 — 0095 목록 그대로에 둘만', () => {
    expect(kindsOf(f)).toEqual([...kindsOf(raw('0095_credit_auto_topup.sql')), ...NEW]);
    expect(raw('0096_trash.sql')).not.toContain('notification_outbox_kind_check');
  });

  test('서버 알림 목록(workflow-api push/messages.js)과 같다 · 끝 둘이 진행 단계', () => {
    const msg = fs.readFileSync(
      path.join(ROOT, 'workers', 'workflow-api', 'src', 'push', 'messages.js'),
      'utf8'
    );
    const block = /NOTIFICATION_KINDS = Object\.freeze\(\[([\s\S]*?)\]\)/.exec(msg)[1];
    // 뒤 번호 0099 가 실측 알림 하나를 더한다 (db-migration-0099 시험이 본다)
    const LATER = ['measure_visit', 'customer_update', 'owner_transferred'];
    const server = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).filter((k) => !LATER.includes(k));
    expect([...server].sort()).toEqual([...kindsOf(f)].sort());
    expect(server.slice(-2)).toEqual(NEW);
  });

  test('지킴이 — 0088 본문 그대로 + 진행 단계는 받은 의뢰에서 앞으로만', () => {
    expect(f).toContain("ARRAY['in_production', 'shipped', 'installed', 'done']");
    expect(f).toContain(
      "IF OLD.status <> 'accepted' OR NEW.status <> 'accepted' OR NEW.work_stage IS NULL"
    );
    expect(f).toContain("RAISE EXCEPTION 'production_requests: 끝난 의뢰는 바뀌지 않습니다'");
    expect(f).toContain(
      "RAISE EXCEPTION 'production_requests: 미리 보기 사본은 제작 대기에서 한 번만 적습니다'"
    );
    expect(f).toContain(
      'REVOKE ALL ON FUNCTION public.production_requests_guard() FROM PUBLIC, anon, authenticated, service_role;'
    );
  });
});

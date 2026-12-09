/**
 * DB 0099 — 고객 전용 링크 · 실측 담당자 알림 (database/migrations/0099_customer_link.sql)
 *   알림 종류는 0097 목록 그대로에 measure_visit 하나만 더하고(0098 은 종류를 건드리지 않는다),
 *   서버 알림 목록(workflow-api push/messages.js)과 같다. 맨 끝이 measure_visit.
 *   링크 표는 서버(workflow-api src/customer-link.js)가 쓰는 모양 — 해시 64자 · 프로젝트마다 살아 있는 링크 하나 · 서버만.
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
const NEW = ['measure_visit'];

describe('0099 고객 전용 링크 · 실측 알림', () => {
  const f = raw('0099_customer_link.sql');

  test('알림 종류 — 0097 목록 그대로에 하나만 (0098 은 종류를 건드리지 않는다)', () => {
    expect(kindsOf(f)).toEqual([...kindsOf(raw('0097_factory_stage.sql')), ...NEW]);
    expect(raw('0098_item_names.sql')).not.toContain('notification_outbox_kind_check');
  });

  test('서버 알림 목록(workflow-api push/messages.js)과 같다 · 맨 끝이 실측 알림', () => {
    const msg = fs.readFileSync(
      path.join(ROOT, 'workers', 'workflow-api', 'src', 'push', 'messages.js'),
      'utf8'
    );
    const block = /NOTIFICATION_KINDS = Object\.freeze\(\[([\s\S]*?)\]\)/.exec(msg)[1];
    const server = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    // 0101 고객 앱 알림(customer_update) · 0111 대표 넘겨받음(owner_transferred)이 그 뒤에 붙는다 (db-migration-0101 · 0111 시험이 본다)
    const later = ['customer_update', 'owner_transferred'];
    expect(server.filter((k) => !later.includes(k)).sort()).toEqual([...kindsOf(f)].sort());
    expect(server.filter((k) => !later.includes(k)).slice(-1)).toEqual(NEW);
    // 업체 구성원에게 가는 알림 — 업체 없이 넣는 종류(PERSON · WORK)에 들지 않는다
    expect(msg).toContain(
      "PERSON_NOTIFICATION_KINDS = Object.freeze(['biz_cert_decided', 'topup_charged', 'topup_auto_stopped', 'topup_expiring', 'customer_update'])"
    );
  });

  test('링크 표 — 해시 64자 · 프로젝트마다 살아 있는 링크 하나 · 지킴이 · 서버만', () => {
    expect(f).toContain('CREATE TABLE IF NOT EXISTS public.project_customer_links (');
    expect(f).toContain("CHECK (token_hash ~ '^[0-9a-f]{64}$'::text)");
    expect(f).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_project_customer_links_live\n    ON public.project_customer_links USING btree (project_id) WHERE (closed_at IS NULL);'
    );
    expect(f).toContain("RAISE EXCEPTION 'project_customer_links: 닫은 링크는 다시 열거나 고치지 못합니다'");
    expect(f).toContain(
      'REVOKE ALL ON TABLE public.project_customer_links FROM PUBLIC, anon, authenticated, service_role;'
    );
    expect(f).toContain('GRANT SELECT, INSERT, UPDATE ON TABLE public.project_customer_links TO service_role;');
    // 서버가 쓰는 칸 (src/customer-link.js)
    const server = fs.readFileSync(
      path.join(ROOT, 'workers', 'workflow-api', 'src', 'customer-link.js'),
      'utf8'
    );
    for (const col of ['token_hash', 'closed_at', 'closed_by', 'last_opened_at', 'created_by'])
      expect(f).toContain(`    ${col} `);
    expect(server).toContain("const TABLE = 'project_customer_links';");
  });
});

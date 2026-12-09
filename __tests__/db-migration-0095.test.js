/**
 * @jest-environment node
 */
/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, __dirname */
/**
 * database/migrations/0095_credit_auto_topup.sql 정적 시험 (DB 없이) — 크레딧 자동충전 (2026-12-03 충전 계획 6단계).
 *   설정 표(카드 결제 키는 서버만) · 자동충전할 통장 함수(서버만) · 알림 종류 셋(업체 없이).
 *   알림 종류는 0082 목록 그대로에 셋만 더하고, 서버 알림 목록(push/messages.js)과 같다.
 *   값은 database/probes/0095-credit-auto-topup.json 이 실DB 트랜잭션에서 본다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'database', 'migrations');
const raw = (name) => fs.readFileSync(path.join(DIR, name), 'utf8').split('\r\n').join('\n');
const noComments = (t) =>
  t
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');
const flat = (t) => noComments(t).replace(/\s+/g, ' ').trim();
const f = flat(raw('0095_credit_auto_topup.sql'));
const listOf = (sql, name) => {
  const m = flat(sql).match(
    new RegExp(
      `${name} CHECK \\((?:company_id IS NOT NULL OR )?kind = ANY \\(ARRAY\\[(.*?)\\]\\)\\)`
    )
  );
  return m ? m[1].match(/'([a-z_]+)'::text/g).map((x) => x.slice(1, -7)) : null;
};
const NEW = ['topup_charged', 'topup_auto_stopped', 'topup_expiring'];

describe('0095 크레딧 자동충전', () => {
  test('알림 종류 — 0082 목록 그대로에 충전 셋만, 업체 없이 넣는 종류는 0077 목록에 셋만', () => {
    const before = listOf(
      raw('0082_customer_invites_as_handler.sql'),
      'notification_outbox_kind_check'
    );
    expect(before).not.toBeNull();
    expect(listOf(raw('0095_credit_auto_topup.sql'), 'notification_outbox_kind_check')).toEqual([
      ...before,
      ...NEW,
    ]);
    const company = listOf(
      raw('0077_business_cert_trial.sql'),
      'notification_outbox_company_check'
    );
    expect(listOf(raw('0095_credit_auto_topup.sql'), 'notification_outbox_company_check')).toEqual([
      ...company,
      ...NEW,
    ]);
    // 0082 · 0077 뒤 다른 파일이 그 목록을 바꾸지 않았다
    const later = fs
      .readdirSync(DIR)
      .filter((n) => /^\d{4}_/.test(n) && Number(n.slice(0, 4)) > 82 && Number(n.slice(0, 4)) < 95)
      .filter((n) => /notification_outbox_(kind|company)_check/.test(raw(n)));
    expect(later).toEqual([]);
  });

  test('서버 알림 목록(workflow-api push/messages.js)과 같다 · 충전 셋은 그 사람에게(업체 없이)', () => {
    const msg = fs.readFileSync(
      path.join(ROOT, 'workers', 'workflow-api', 'src', 'push', 'messages.js'),
      'utf8'
    );
    const block = /NOTIFICATION_KINDS = Object\.freeze\(\[([\s\S]*?)\]\)/.exec(msg)[1];
    // 뒤 번호 0097 이 팩토리 진행 단계 알림 둘을, 0099 가 실측 알림 하나를 더한다 (db-migration-0097 · 0099 시험이 본다)
    const LATER = ['production_stage', 'production_install', 'measure_visit', 'customer_update', 'owner_transferred'];
    const server = [...block.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).filter((k) => !LATER.includes(k));
    // 차례는 다를 수 있다 (예전부터 장부 알림 둘의 차례가 다르다) — 같은 종류인지만, 끝 셋은 충전
    expect([...server].sort()).toEqual(
      [...listOf(raw('0095_credit_auto_topup.sql'), 'notification_outbox_kind_check')].sort()
    );
    expect(server.slice(-3)).toEqual(NEW);
    expect(msg).toContain(
      "PERSON_NOTIFICATION_KINDS = Object.freeze(['biz_cert_decided', 'topup_charged', 'topup_auto_stopped', 'topup_expiring', 'customer_update'])" // 0101 고객 앱 알림도 업체 없이
    );
  });

  test('설정 표 — 카드 결제 키 · 고객 키는 사람 권한에 없다, 쓰기는 서버만, 본인만 읽는다', () => {
    const grant = f.match(
      /GRANT SELECT \(([^)]*)\) ON TABLE public\.credit_auto_topups TO authenticated;/
    );
    expect(grant).not.toBeNull();
    expect(grant[1]).not.toMatch(/billing_key|customer_key|last_error/);
    expect(f).toContain('GRANT ALL ON TABLE public.credit_auto_topups TO service_role;');
    expect(f).not.toMatch(
      /GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*credit_auto_topups TO (anon|authenticated)/
    );
    expect(f).toContain('USING (user_id = auth.uid());');
  });

  test('켜기 조건 · 기준 20 · 40 · 100 · 한 달 3번 · 금액은 충전 값 표에서', () => {
    expect(f).toContain(
      'CHECK (NOT enabled OR (threshold IS NOT NULL AND amount_krw IS NOT NULL AND billing_key IS NOT NULL AND agreed_at IS NOT NULL))'
    );
    expect(f).toContain('CHECK (threshold IS NULL OR threshold IN (20, 40, 100))');
    expect(f).toContain('CHECK (month_count >= 0 AND month_count <= 3)');
    expect(f).toContain(
      'FOREIGN KEY (amount_krw) REFERENCES public.credit_topup_packs(amount_krw)'
    );
  });

  test('자동충전할 통장 — 서버만, 기준 아래 · 이번 달 3번 미만 · 15분 안 ready 없음 · 개인은 팩토리 구성원이 아닐 때 · 팩토리는 대표', () => {
    expect(f).toContain(
      'GRANT EXECUTE ON FUNCTION public.auto_topup_due(integer) TO service_role;'
    );
    expect(f).toContain(
      'REVOKE ALL ON FUNCTION public.auto_topup_due(integer) FROM PUBLIC, anon, authenticated, service_role;'
    );
    expect(f).toContain(
      'WHERE s.total < s.threshold AND (s.month_key IS DISTINCT FROM s.this_month OR s.month_count < 3)'
    );
    expect(f).toContain(
      "t.auto AND t.status = 'ready' AND t.created_at > now() - INTERVAL '15 minutes'"
    );
    expect(f).toContain("m.role = 'owner'");
    expect(f).toContain("to_char(now() AT TIME ZONE 'Asia/Seoul', 'YYYY-MM')");
  });

  test('0093 의 함수(크레딧 쓰기 · 충전 · 환불)는 다시 쓰지 않는다 · 트랜잭션 문 없음', () => {
    expect(f).not.toMatch(
      /FUNCTION public\.(consume_credit|refund_credit|topup_open|topup_mark_paid|my_credit_wallet)\(/
    );
    expect(f).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK)\s*;/);
    const probe = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'database', 'probes', '0095-credit-auto-topup.json'), 'utf8')
    );
    expect(probe.title).toContain('--migration database/migrations/0095_credit_auto_topup.sql');
  });
});

/**
 * @jest-environment node
 */
/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, describe, test, expect, __dirname */
/**
 * database/migrations/0092_credit_topup.sql 정적 시험 (DB 없이).
 *
 *   크레딧 충전 (2026-12-03 대표님 「추천 진행」 — 충전 계획 2단계)
 *   충전 값      1만 100 · 3만 320 · 5만 550 · 10만 1,200 (10만 원만 환불 95 %) — 표에 두고 누구나 읽는다
 *   충전 줄      본인 · 업체 구성원만 읽기, 결제 키는 빼고, 쓰기는 서버 · 함수만
 *   크레딧 쓰기   0057 본문에서 「모자라면 막기」 자리만 바뀐다 — 지급분 먼저, 모자라면 충전분
 *   환불         같은 ref 의 줄을 모두 쓴 자리로 (사람 · 서버 함수는 같은 도우미로)
 *   값은 database/probes/0092-credit-topup.json 이 실DB 트랜잭션에서 본다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'database', 'migrations');
const PROBE = path.join(ROOT, 'database', 'probes', '0092-credit-topup.json');
const raw = (name) => fs.readFileSync(path.join(DIR, name), 'utf8').split('\r\n').join('\n');
const noComments = (text) =>
  text
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');
const flat = (text) => text.replace(/\s+/g, ' ').trim();
const f = flat(noComments(raw('0092_credit_topup.sql')));
const old = flat(noComments(raw('0057_factory_as_agent.sql')));

/** 함수 하나의 본문 ($function$ 사이) */
function body(text, name) {
  const at = text.indexOf(`FUNCTION public.${name}(`);
  expect(at).toBeGreaterThanOrEqual(0);
  const start = text.indexOf('$function$', at) + '$function$'.length;
  return text.slice(start, text.indexOf('$function$', start)).trim();
}

describe('0092 크레딧 충전', () => {
  test('충전 값 — 대표님이 고르신 추천안 넷, 10만 원만 95 %', () => {
    expect(f).toContain(
      'INSERT INTO public.credit_topup_packs (amount_krw, credits, refund_rate, sort) VALUES (10000, 100, 0.900, 1), (30000, 320, 0.900, 2), (50000, 550, 0.900, 3), (100000, 1200, 0.950, 4) ON CONFLICT (amount_krw) DO NOTHING;'
    );
    expect(f).toContain('GRANT SELECT ON TABLE public.credit_topup_packs TO anon, authenticated;');
    expect(f).toMatch(
      /CREATE POLICY credit_topup_packs_read ON public.credit_topup_packs FOR SELECT TO anon, authenticated USING \(active\);/
    );
  });

  test('충전 줄 — 결제 키는 사람 권한에 없다, 쓰기 권한은 서버만, 회원을 지워도 결제 기록은 남는다', () => {
    const grant = f.match(
      /GRANT SELECT \(([^)]*)\) ON TABLE public.credit_topups TO authenticated;/
    );
    expect(grant).not.toBeNull();
    expect(grant[1]).not.toMatch(/payment_key/);
    expect(grant[1]).not.toMatch(/\bnote\b/);
    expect(f).toContain('GRANT ALL ON TABLE public.credit_topups TO service_role;');
    expect(f).not.toMatch(
      /GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*credit_topups TO (anon|authenticated)/
    );
    expect(f).toContain('REFERENCES auth.users(id) ON DELETE SET NULL');
    expect(f).toContain(
      "CHECK (status IN ('ready', 'paid', 'cancelled', 'refunded', 'expired', 'failed'))"
    );
  });

  test('크레딧 쓰기 — 0057 본문과 「모자라면 막기」 앞까지 같고, 두 갈래 모두 지급분 → 충전분 차례', () => {
    const a = body(old, 'consume_credit');
    const b = body(f, 'consume_credit');
    // 선언에 두 변수만 더했다
    const decl = (s) => s.slice(0, s.indexOf('BEGIN'));
    expect(decl(b)).toBe(decl(a).replace('v_plan TEXT;', 'v_plan TEXT; v_top INT; v_take INT;'));
    // 업체 통장 고르기 · 월 지급 덮어쓰기까지는 그대로
    const head = (s) => s.slice(s.indexOf('BEGIN'), s.indexOf('IF v_balance < v_cost THEN'));
    const headB = b.slice(b.indexOf('BEGIN'), b.indexOf('v_top := CASE'));
    expect(headB).toBe(head(a));
    // 두 갈래 모두: 충전분은 모자랄 때만 세고, 합이 모자라면 같은 오류, 지급분 먼저 · 나머지는 충전분
    for (const scope of ['v_company', 'NULL']) {
      expect(b).toContain(
        `v_top := CASE WHEN v_balance < v_cost THEN public.credit_topup_usable(v_user, ${scope}) ELSE 0 END;`
      );
      expect(b).toContain(
        `PERFORM public.credit_take_topups(v_user, ${scope}, v_cost - v_take, p_reason, v_ref);`
      );
    }
    expect(
      b.match(/IF v_balance \+ v_top < v_cost THEN RAISE EXCEPTION 'insufficient_credit'; END IF;/g)
    ).toHaveLength(2);
    expect(b.match(/v_take := LEAST\(v_balance, v_cost\);/g)).toHaveLength(2);
    expect(b).not.toContain('IF v_balance < v_cost THEN');
  });

  test('충전분은 먼저 산 것부터 · 기간 안 · 낸 것만, 모자라면 insufficient_credit', () => {
    const take = body(f, 'credit_take_topups');
    expect(take).toContain("x.status = 'paid'");
    expect(take).toContain('x.expires_at > now()');
    expect(take).toContain('ORDER BY x.paid_at, x.id FOR UPDATE');
    expect(take).toContain("RAISE EXCEPTION 'insufficient_credit'");
    const usable = body(f, 'credit_topup_usable');
    expect(usable).toContain("t.status = 'paid'");
    expect(usable).toContain('t.expires_at > now()');
  });

  test('생성 실패 환불 — 사람 · 서버 함수 모두 같은 도우미, 조건은 0011 그대로(30분 · 차감 줄 · 아직 안 돌려줌)', () => {
    expect(body(f, 'refund_credit')).toContain('RETURN public.credit_refund_ref(p_ref, v_user);');
    expect(body(f, 'refund_credit_svc')).toContain('RETURN public.credit_refund_ref(p_ref, NULL);');
    const r = body(f, 'credit_refund_ref');
    expect(r).toContain("l.created_at > now() - INTERVAL '30 minutes'");
    expect(r).toContain('l.delta < 0');
    expect(r).toContain('l.refunded = FALSE');
    expect(r).toContain("RAISE EXCEPTION 'refund_not_applicable'");
    expect(r).toContain("t.status = 'paid'");
  });

  test('통장 — 칸 둘(topup · topup_expires)을 더해 다시 만들고 권한은 0057 그대로', () => {
    expect(f).toContain('DROP FUNCTION IF EXISTS public.my_credit_wallet();');
    expect(f).toContain(
      'RETURNS TABLE(scope text, company_id uuid, plan text, balance integer, monthly integer, period_end timestamp with time zone, usable boolean, topup integer, topup_expires timestamp with time zone)'
    );
    expect(f).toContain(
      'GRANT EXECUTE ON FUNCTION public.my_credit_wallet() TO authenticated, service_role;'
    );
  });

  test('충전 함수는 서버만, 안쪽 도우미는 아무도 — 만들고 바로 권한을 걷는다', () => {
    for (const sig of [
      'credit_topup_usable(uuid, uuid)',
      'credit_take_topups(uuid, uuid, integer, text, uuid)',
      'credit_refund_ref(uuid, uuid)',
    ]) {
      expect(f).toContain(
        `REVOKE ALL ON FUNCTION public.${sig} FROM PUBLIC, anon, authenticated, service_role;`
      );
      expect(f).not.toContain(`GRANT EXECUTE ON FUNCTION public.${sig}`);
    }
    for (const sig of [
      'topup_open(uuid, uuid, integer, text, boolean)',
      'topup_mark_paid(text, text, text, integer)',
      'topup_mark_failed(text)',
      'topup_refund_quote(uuid)',
      'topup_record_refund(uuid, integer, text)',
      'topup_expire()',
    ]) {
      expect(f).toContain(
        `REVOKE ALL ON FUNCTION public.${sig} FROM PUBLIC, anon, authenticated, service_role;`
      );
      expect(f).toContain(`GRANT EXECUTE ON FUNCTION public.${sig} TO service_role;`);
    }
  });

  test('충전 규칙 — 금액은 표에서 · 업체 충전은 대표만 · 같은 주문은 한 번만 · 5년 · 7일 안 전액 · 그 밖은 비율(버림)', () => {
    const open = body(f, 'topup_open');
    expect(open).toContain('WHERE k.amount_krw = p_amount AND k.active');
    expect(open).toContain("m.role = 'owner'");
    const paid = body(f, 'topup_mark_paid');
    expect(paid).toContain("IF t.status = 'paid' THEN RETURN QUERY SELECT t.id, t.credits, false;");
    expect(paid).toContain("RAISE EXCEPTION 'amount_mismatch'");
    expect(paid).toContain("expires_at = now() + INTERVAL '5 years'");
    const quote = body(f, 'topup_refund_quote');
    expect(quote).toContain(
      "WHEN t.remaining = t.credits AND t.paid_at > now() - INTERVAL '7 days' THEN t.amount_krw"
    );
    expect(quote).toContain(
      'floor(t.remaining::numeric * t.amount_krw / t.credits * t.refund_rate)::int'
    );
  });

  test('장부 ref 유일 색인 — ref 하나에 한 줄 → (ref, topup_id) 하나에 한 줄 (섞어 쓰면 줄이 둘)', () => {
    expect(f).toContain('DROP INDEX IF EXISTS public.idx_credit_ledger_ref;');
    expect(f).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_ledger_ref_part ON public.credit_ledger USING btree (ref, topup_id) NULLS NOT DISTINCT WHERE (ref IS NOT NULL);'
    );
    // 기준선에 있던 그 색인이 맞다 (이름이 바뀌면 DROP 이 헛돈다)
    expect(raw('0000_baseline.sql')).toContain(
      'CREATE UNIQUE INDEX idx_credit_ledger_ref ON public.credit_ledger USING btree (ref) WHERE (ref IS NOT NULL);'
    );
  });

  test('자동충전은 이 파일에 없다 (6단계) · 트랜잭션 문 · 표 지우기 없음', () => {
    expect(f).not.toMatch(/auto_topup|autotopup/i);
    expect(f).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK)\s*;/);
    expect(f).not.toMatch(/DROP TABLE/i);
  });

  test('확인표가 있고 이 파일을 미리 돌려 본다', () => {
    const p = JSON.parse(fs.readFileSync(PROBE, 'utf8'));
    expect(p.title).toContain('--migration database/migrations/0092_credit_topup.sql');
    expect(p.checks.length).toBeGreaterThanOrEqual(20);
  });
});

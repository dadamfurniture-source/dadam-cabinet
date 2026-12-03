-- =============================================
-- 0093 크레딧 충전 (2026-12-03 대표님 「추천 진행」 — 충전 계획 2단계 · 약관 초안 제7조의2)
--
--   지금까지 크레딧은 등급마다 매달 주는 「지급 크레딧」 하나였다. 달이 바뀌면 통장 잔액을 월 지급량으로 덮어쓴다.
--   돈을 내고 사는 「충전 크레딧」은 그 통장에 넣으면 다음 달에 사라지므로 충전마다 따로 센다.
--
-- 정해 둔 값 (대표님이 추천안을 고르심 — 충전 계획 페이지 C4AGPgKY9vr3AyXnm7G3f7 · 약관 초안 DDg3is9nUbiyyh48wzuXob)
--   충전 값       1만 100 · 3만 320 · 5만 550 · 10만 1,200 크레딧 (부가세 포함 금액). 표 credit_topup_packs 에 둔다 —
--                 배포 없이 바꾼다. 퓨전 원가를 관문에서 재고 나서 확정한다
--   쓸 수 있는 기간  결제한 날부터 5년
--   환불           7일 안 · 그 충전분을 하나도 안 썼으면 전액 취소. 그 밖에는 남은 충전 크레딧 × (결제 금액 ÷ 받은 크레딧)
--                 × 90 % (10만 원 충전분은 95 %), 원 단위 아래 버림. 비율은 산 때의 값을 충전 줄에 얼려 둔다
--   쓰는 차례      지급 크레딧 먼저(모자라면 있는 만큼), 나머지는 충전 크레딧에서 먼저 산 것부터
--   통장           지금 통장 고르기 그대로 — 협력업체 · 다담 공장 active 구성원은 업체 충전분, 그 밖은 개인 충전분.
--                 업체 충전은 업체 대표만 (서버가 보고, 여기서도 한 번 더 본다)
--
-- 바꾸는 것
--   표   credit_topup_packs (충전 값) · credit_topups (충전 한 번 = 한 줄 — 결제 · 남은 양 · 끝나는 날 · 환불)
--   칸   credit_ledger.topup_id — 충전분에서 쓰거나 돌려준 줄
--   색인 장부 ref 유일 색인 — ref 하나에 한 줄 → (ref, topup_id) 하나에 한 줄 (섞어 쓰면 한 ref 에 지급 · 충전 줄이 함께 생긴다)
--   함수 consume_credit     충전분이 없으면 지금과 한 글자도 다르지 않게 돈다 (지급분 ≥ 단가면 줄 하나 그대로).
--                          돌려주는 balance = 지급 잔액 + 쓸 수 있는 충전분 (충전이 없으면 지금 값과 같다)
--        refund_credit(_svc) 한 번 쓴 것이 여러 줄(지급 · 충전)일 수 있어 같은 ref 의 줄을 모두 쓴 자리로 돌려준다
--        my_credit_wallet   칸 둘을 더한다 — topup(쓸 수 있는 충전분) · topup_expires(가장 먼저 끝나는 날). 칸이 늘어 DROP 뒤 다시 만든다
--        topup_* (서버만)  열기 · 결제 확인 · 7일 안 취소 · 환불 금액 셈 · 환불 · 기간 끝남
--
-- 바꾸지 않는 것
--   지급 크레딧의 월 지급 · 덮어쓰기 · 단가(credit_costs) · 업체 등급 바뀜 트리거, 표 user_credits · company_credits
--   자동충전 — 6단계에서 따로 (설정 · 대기 줄). 이 파일에는 없다
--
-- 다시 돌려도 된다 (IF NOT EXISTS · OR REPLACE · ON CONFLICT DO NOTHING · DROP IF EXISTS).
-- =============================================

-- 1) 충전 값 ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.credit_topup_packs (
    amount_krw integer NOT NULL,
    credits integer NOT NULL,
    refund_rate numeric(4,3) NOT NULL,
    active boolean NOT NULL DEFAULT true,
    sort smallint NOT NULL DEFAULT 0,
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT credit_topup_packs_pkey PRIMARY KEY (amount_krw),
    CONSTRAINT credit_topup_packs_amount_check CHECK (amount_krw > 0),
    CONSTRAINT credit_topup_packs_credits_check CHECK (credits > 0),
    CONSTRAINT credit_topup_packs_rate_check CHECK (refund_rate > 0 AND refund_rate <= 1)
);

COMMENT ON TABLE public.credit_topup_packs IS '크레딧 충전 값 — 금액(원, 부가세 포함) · 받는 크레딧 · 7일 뒤 환불 비율 (0093 · 2026-12-03)';

INSERT INTO public.credit_topup_packs (amount_krw, credits, refund_rate, sort) VALUES
    (10000, 100, 0.900, 1),
    (30000, 320, 0.900, 2),
    (50000, 550, 0.900, 3),
    (100000, 1200, 0.950, 4)
ON CONFLICT (amount_krw) DO NOTHING;

ALTER TABLE public.credit_topup_packs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.credit_topup_packs FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.credit_topup_packs TO anon, authenticated;
GRANT ALL ON TABLE public.credit_topup_packs TO service_role;

-- 구독 화면은 로그인 없이 금액을 보인다 — 켜 둔 값만
DROP POLICY IF EXISTS credit_topup_packs_read ON public.credit_topup_packs;
CREATE POLICY credit_topup_packs_read ON public.credit_topup_packs
    FOR SELECT
    TO anon, authenticated
    USING (active);

-- 2) 충전 한 번 = 한 줄 -------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.credit_topups (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    order_id text NOT NULL,
    user_id uuid,
    company_id uuid,
    amount_krw integer NOT NULL,
    credits integer NOT NULL,
    refund_rate numeric(4,3) NOT NULL,
    remaining integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'ready',
    auto boolean NOT NULL DEFAULT false,
    payment_key text,
    method text,
    paid_at timestamp with time zone,
    expires_at timestamp with time zone,
    refund_requested_at timestamp with time zone,
    refund_amount_krw integer,
    refunded_at timestamp with time zone,
    note text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT credit_topups_pkey PRIMARY KEY (id),
    CONSTRAINT credit_topups_order_id_key UNIQUE (order_id),
    -- 결제 기록은 5년 보관(전자상거래법) — 회원을 지워도 줄은 남기고 사람 칸만 비운다
    CONSTRAINT credit_topups_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL,
    CONSTRAINT credit_topups_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id),
    CONSTRAINT credit_topups_status_check CHECK (status IN ('ready', 'paid', 'cancelled', 'refunded', 'expired', 'failed')),
    CONSTRAINT credit_topups_amount_check CHECK (amount_krw > 0 AND credits > 0),
    CONSTRAINT credit_topups_remaining_check CHECK (remaining >= 0 AND remaining <= credits),
    CONSTRAINT credit_topups_refund_check CHECK (refund_amount_krw IS NULL OR (refund_amount_krw >= 0 AND refund_amount_krw <= amount_krw)),
    CONSTRAINT credit_topups_paid_check CHECK (status IN ('ready', 'failed') OR (paid_at IS NOT NULL AND expires_at IS NOT NULL))
);

COMMENT ON TABLE public.credit_topups IS '크레딧 충전 — 한 번 = 한 줄. company_id 가 있으면 업체 충전분(구성원이 함께 쓴다), 없으면 user_id 의 개인 충전분. 쓰기는 서버 · 함수만 (0093)';
COMMENT ON COLUMN public.credit_topups.remaining IS '아직 쓸 수 있는 크레딧 — 쓰면 줄고 생성 실패 환불이면 돌아온다. 취소 · 환불 · 기간 끝이면 0';
COMMENT ON COLUMN public.credit_topups.refund_rate IS '7일 뒤 환불 비율 — 산 때의 충전 값에서 옮겨 얼린다';

CREATE INDEX IF NOT EXISTS idx_credit_topups_user ON public.credit_topups USING btree (user_id, created_at DESC) WHERE (company_id IS NULL);
CREATE INDEX IF NOT EXISTS idx_credit_topups_company ON public.credit_topups USING btree (company_id, created_at DESC) WHERE (company_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_credit_topups_usable ON public.credit_topups USING btree (expires_at) WHERE (status = 'paid' AND remaining > 0);

ALTER TABLE public.credit_topups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.credit_topups FROM PUBLIC, anon, authenticated, service_role;
-- 결제 키는 화면에 내보내지 않는다
GRANT SELECT (id, order_id, user_id, company_id, amount_krw, credits, refund_rate, remaining, status, auto, method,
              paid_at, expires_at, refund_requested_at, refund_amount_krw, refunded_at, created_at)
    ON TABLE public.credit_topups TO authenticated;
GRANT ALL ON TABLE public.credit_topups TO service_role;

DROP POLICY IF EXISTS credit_topups_own_read ON public.credit_topups;
CREATE POLICY credit_topups_own_read ON public.credit_topups
    FOR SELECT
    TO authenticated
    USING ((company_id IS NULL AND user_id = auth.uid()) OR (company_id IS NOT NULL AND company_id IN (SELECT public.my_company_ids())));

DROP POLICY IF EXISTS credit_topups_admin_read ON public.credit_topups;
CREATE POLICY credit_topups_admin_read ON public.credit_topups
    FOR SELECT
    TO authenticated
    USING (public.is_admin());

-- 3) 장부 — 충전분에서 쓰거나 돌려준 줄 --------------------------------------------------

ALTER TABLE public.credit_ledger ADD COLUMN IF NOT EXISTS topup_id uuid;
ALTER TABLE public.credit_ledger DROP CONSTRAINT IF EXISTS credit_ledger_topup_id_fkey;
ALTER TABLE public.credit_ledger ADD CONSTRAINT credit_ledger_topup_id_fkey FOREIGN KEY (topup_id) REFERENCES public.credit_topups(id);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_topup ON public.credit_ledger USING btree (topup_id) WHERE (topup_id IS NOT NULL);
-- 기준선의 「한 번 쓴 것(ref) = 장부 한 줄」 유일 색인을 「ref 안에서 지급분 한 줄 + 충전마다 한 줄」로 넓힌다.
--   지급분이 모자라 충전분과 섞어 쓰면 같은 ref 로 줄이 둘 이상 생긴다 (2026-12-03 확인표에서 23505 로 걸림).
--   ref 가 없는 줄(월 지급 · 환불 · 충전 · 기간 끝)은 그대로 색인 밖이다.
DROP INDEX IF EXISTS public.idx_credit_ledger_ref;
CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_ledger_ref_part ON public.credit_ledger USING btree (ref, topup_id) NULLS NOT DISTINCT WHERE (ref IS NOT NULL);
COMMENT ON COLUMN public.credit_ledger.topup_id IS '충전분 줄 — 있으면 balance_after 는 그 충전의 남은 양 (0093)';
GRANT SELECT (topup_id) ON TABLE public.credit_ledger TO authenticated;

-- 4) 안쪽 도우미 (아무도 직접 못 부른다 — consume_credit · refund_credit 가 부른다) -------------

-- 그 통장에서 지금 쓸 수 있는 충전분 합
CREATE OR REPLACE FUNCTION public.credit_topup_usable(p_user uuid, p_company uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT COALESCE(sum(t.remaining), 0)::int
    FROM public.credit_topups t
   WHERE t.status = 'paid'
     AND t.remaining > 0
     AND t.expires_at > now()
     AND ((p_company IS NOT NULL AND t.company_id = p_company)
       OR (p_company IS NULL AND t.company_id IS NULL AND t.user_id = p_user));
$function$;

REVOKE ALL ON FUNCTION public.credit_topup_usable(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- 충전분에서 p_need 만큼 — 먼저 산 것부터. 모자라면 insufficient_credit (부른 쪽 트랜잭션이 통째로 되돌아간다)
CREATE OR REPLACE FUNCTION public.credit_take_topups(p_user uuid, p_company uuid, p_need integer, p_reason text, p_ref uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_left int := p_need;
  v_take int;
  v_after int;
  t record;
BEGIN
  IF v_left <= 0 THEN
    RETURN;
  END IF;
  FOR t IN
    SELECT x.id, x.remaining
      FROM public.credit_topups x
     WHERE x.status = 'paid'
       AND x.remaining > 0
       AND x.expires_at > now()
       AND ((p_company IS NOT NULL AND x.company_id = p_company)
         OR (p_company IS NULL AND x.company_id IS NULL AND x.user_id = p_user))
     ORDER BY x.paid_at, x.id
     FOR UPDATE
  LOOP
    EXIT WHEN v_left <= 0;
    v_take := LEAST(t.remaining, v_left);
    UPDATE public.credit_topups x
       SET remaining = x.remaining - v_take, updated_at = now()
     WHERE x.id = t.id
     RETURNING x.remaining INTO v_after;
    INSERT INTO public.credit_ledger (user_id, company_id, delta, reason, ref, balance_after, topup_id)
    VALUES (p_user, p_company, -v_take, p_reason, p_ref, v_after, t.id);
    v_left := v_left - v_take;
  END LOOP;
  IF v_left > 0 THEN
    RAISE EXCEPTION 'insufficient_credit';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.credit_take_topups(uuid, uuid, integer, text, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- 5) 크레딧 쓰기 — 지급분 먼저, 모자라면 충전분 -------------------------------------------------
--   0057 본문에서 바뀐 곳: 「IF v_balance < v_cost THEN RAISE」 자리부터 끝까지 (두 갈래 모두).
--   충전분이 0 이면: 지급분 ≥ 단가 → 지금과 같은 줄 하나 · 같은 balance, 지급분 < 단가 → 지금과 같은 insufficient_credit.

CREATE OR REPLACE FUNCTION public.consume_credit(p_reason text DEFAULT 'generate'::text)
 RETURNS TABLE(ref uuid, balance integer, cost integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user UUID := auth.uid();
  v_tier TEXT;
  v_grant INT;
  v_cost INT;
  v_ref UUID := gen_random_uuid();
  v_balance INT;
  v_company UUID;
  v_company_status TEXT;
  v_plan TEXT;
  v_top INT;
  v_take INT;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'unauthenticated';
  END IF;

  -- 등록되지 않은 동작은 기본 단가로 받는다. 0 이나 NULL 로 떨어뜨리면
  -- 오타 하나에 공짜 생성이 열린다.
  SELECT cc.credits INTO v_cost FROM credit_costs cc WHERE cc.action = p_reason;
  v_cost := COALESCE(v_cost, (SELECT cc.credits FROM credit_costs cc WHERE cc.action = 'generate'), 20);

  -- 협력업체 · 다담 공장 구성원이면 업체 통장에서 쓴다 (한 사람은 한 업체에서만 active).
  -- 다담 공장은 plan 이 없어 Agent 로 친다 (0057)
  SELECT c.id, c.status, CASE WHEN c.kind = 'hq' THEN 'agent' ELSE c.plan END
    INTO v_company, v_company_status, v_plan
    FROM company_members m
    JOIN companies c ON c.id = m.company_id
   WHERE m.user_id = v_user
     AND m.status = 'active'
     AND c.kind IN ('partner', 'hq')
   LIMIT 1;

  IF v_company IS NOT NULL THEN
    IF v_company_status <> 'active' THEN
      RAISE EXCEPTION 'company_inactive';
    END IF;

    SELECT cp.monthly_credits INTO v_grant FROM credit_plans cp WHERE cp.tier = v_plan;
    v_grant := COALESCE(v_grant, 0);

    INSERT INTO company_credits (company_id, balance, period_start, period_end)
    VALUES (v_company, v_grant, now(), now() + INTERVAL '1 month')
    ON CONFLICT (company_id) DO NOTHING;

    SELECT w.balance INTO v_balance FROM company_credits w WHERE w.company_id = v_company FOR UPDATE;

    IF (SELECT w.period_end FROM company_credits w WHERE w.company_id = v_company) <= now() THEN
      UPDATE company_credits w
        SET balance = v_grant, period_start = now(), period_end = now() + INTERVAL '1 month', updated_at = now()
        WHERE w.company_id = v_company;
      v_balance := v_grant;
      INSERT INTO credit_ledger (user_id, company_id, delta, reason, balance_after)
      VALUES (v_user, v_company, v_grant, 'plan_reset', v_grant);
    END IF;

    -- 충전분 (0093) — 지급분으로 모자랄 때만 센다
    v_top := CASE WHEN v_balance < v_cost THEN public.credit_topup_usable(v_user, v_company) ELSE 0 END;
    IF v_balance + v_top < v_cost THEN
      RAISE EXCEPTION 'insufficient_credit';
    END IF;

    v_take := LEAST(v_balance, v_cost);
    IF v_take > 0 THEN
      UPDATE company_credits w
        SET balance = w.balance - v_take, updated_at = now()
        WHERE w.company_id = v_company
        RETURNING w.balance INTO v_balance;

      INSERT INTO credit_ledger (user_id, company_id, delta, reason, ref, balance_after)
      VALUES (v_user, v_company, -v_take, p_reason, v_ref, v_balance);
    END IF;
    PERFORM public.credit_take_topups(v_user, v_company, v_cost - v_take, p_reason, v_ref);

    RETURN QUERY SELECT v_ref, v_balance + CASE WHEN v_top > 0 THEN public.credit_topup_usable(v_user, v_company) ELSE 0 END, v_cost;
    RETURN;
  END IF;

  SELECT p.tier INTO v_tier FROM profiles p WHERE p.id = v_user;
  SELECT cp.monthly_credits INTO v_grant FROM credit_plans cp WHERE cp.tier = COALESCE(v_tier, 'standard');
  v_grant := COALESCE(v_grant, 0);

  INSERT INTO user_credits (user_id, balance, period_start, period_end)
  VALUES (v_user, v_grant, now(), now() + INTERVAL '1 month')
  ON CONFLICT (user_id) DO NOTHING;

  SELECT uc.balance INTO v_balance FROM user_credits uc WHERE uc.user_id = v_user FOR UPDATE;

  IF (SELECT uc.period_end FROM user_credits uc WHERE uc.user_id = v_user) <= now() THEN
    UPDATE user_credits uc
      SET balance = v_grant, period_start = now(), period_end = now() + INTERVAL '1 month', updated_at = now()
      WHERE uc.user_id = v_user;
    v_balance := v_grant;
    INSERT INTO credit_ledger (user_id, delta, reason, balance_after)
    VALUES (v_user, v_grant, 'plan_reset', v_grant);
  END IF;

  -- 남은 게 단가보다 적으면 못 쓴다. 0 보다 큰지가 아니라 단가와 견준다 —
  -- 안 그러면 5 크레딧 남은 사람이 20짜리 생성을 하고 잔액이 음수가 된다.
  -- 충전분 (0093) — 지급분으로 모자랄 때만 센다
  v_top := CASE WHEN v_balance < v_cost THEN public.credit_topup_usable(v_user, NULL) ELSE 0 END;
  IF v_balance + v_top < v_cost THEN
    RAISE EXCEPTION 'insufficient_credit';
  END IF;

  v_take := LEAST(v_balance, v_cost);
  IF v_take > 0 THEN
    UPDATE user_credits uc
      SET balance = uc.balance - v_take, updated_at = now()
      WHERE uc.user_id = v_user
      RETURNING uc.balance INTO v_balance;

    INSERT INTO credit_ledger (user_id, delta, reason, ref, balance_after)
    VALUES (v_user, -v_take, p_reason, v_ref, v_balance);
  END IF;
  PERFORM public.credit_take_topups(v_user, NULL, v_cost - v_take, p_reason, v_ref);

  RETURN QUERY SELECT v_ref, v_balance + CASE WHEN v_top > 0 THEN public.credit_topup_usable(v_user, NULL) ELSE 0 END, v_cost;
END;
$function$;

-- 6) 생성 실패 환불 — 같은 ref 의 줄(지급 · 충전)을 모두 쓴 자리로 -------------------------------
--   조건은 0011 그대로: 그 ref 의 차감 줄 · 아직 안 돌려줌 · 30분 안. 사람 함수는 본인 줄만.
--   충전분이 그 사이 취소 · 환불 · 기간 끝(paid 아님)이 되었으면 그 몫은 돌려줄 곳이 없다 — 줄만 돌려줌으로 적는다.
--   돌려주는 값 = 그 통장의 지급 잔액 + 쓸 수 있는 충전분.

CREATE OR REPLACE FUNCTION public.credit_refund_ref(p_ref uuid, p_user uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_row record;
  v_found boolean := false;
  v_after int;
  v_company uuid;
  v_owner uuid;
  v_bal int;
BEGIN
  FOR v_row IN
    SELECT l.*
      FROM public.credit_ledger l
     WHERE l.ref = p_ref
       AND (p_user IS NULL OR l.user_id = p_user)
       AND l.delta < 0
       AND l.refunded = FALSE
       AND l.created_at > now() - INTERVAL '30 minutes'
     ORDER BY l.created_at, l.id
     FOR UPDATE
  LOOP
    v_found := true;
    v_company := v_row.company_id;
    v_owner := v_row.user_id;
    IF v_row.topup_id IS NOT NULL THEN
      v_after := NULL;
      UPDATE public.credit_topups t
         SET remaining = LEAST(t.credits, t.remaining + (-v_row.delta)), updated_at = now()
       WHERE t.id = v_row.topup_id AND t.status = 'paid'
       RETURNING t.remaining INTO v_after;
      IF v_after IS NOT NULL THEN
        INSERT INTO public.credit_ledger (user_id, company_id, delta, reason, balance_after, topup_id)
        VALUES (v_row.user_id, v_row.company_id, -v_row.delta, 'refund', v_after, v_row.topup_id);
      END IF;
    ELSIF v_row.company_id IS NOT NULL THEN
      UPDATE public.company_credits w SET balance = w.balance + (-v_row.delta), updated_at = now()
        WHERE w.company_id = v_row.company_id RETURNING w.balance INTO v_after;
      INSERT INTO public.credit_ledger (user_id, company_id, delta, reason, balance_after)
      VALUES (v_row.user_id, v_row.company_id, -v_row.delta, 'refund', v_after);
    ELSE
      UPDATE public.user_credits uc SET balance = uc.balance + (-v_row.delta), updated_at = now()
        WHERE uc.user_id = v_row.user_id RETURNING uc.balance INTO v_after;
      INSERT INTO public.credit_ledger (user_id, company_id, delta, reason, balance_after)
      VALUES (v_row.user_id, NULL, -v_row.delta, 'refund', v_after);
    END IF;
    UPDATE public.credit_ledger l SET refunded = TRUE WHERE l.id = v_row.id;
  END LOOP;

  IF NOT v_found THEN
    RAISE EXCEPTION 'refund_not_applicable';
  END IF;

  IF v_company IS NOT NULL THEN
    SELECT w.balance INTO v_bal FROM public.company_credits w WHERE w.company_id = v_company;
  ELSE
    SELECT uc.balance INTO v_bal FROM public.user_credits uc WHERE uc.user_id = v_owner;
  END IF;
  RETURN COALESCE(v_bal, 0) + public.credit_topup_usable(v_owner, v_company);
END;
$function$;

REVOKE ALL ON FUNCTION public.credit_refund_ref(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.refund_credit(p_ref uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user UUID := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'unauthenticated';
  END IF;
  RETURN public.credit_refund_ref(p_ref, v_user);
END;
$function$;

CREATE OR REPLACE FUNCTION public.refund_credit_svc(p_ref uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN public.credit_refund_ref(p_ref, NULL);
END;
$function$;

-- 7) 화면용 통장 — 충전분 두 칸을 더한다 (칸이 늘어 다시 만든다) ---------------------------------

DROP FUNCTION IF EXISTS public.my_credit_wallet();

CREATE FUNCTION public.my_credit_wallet()
 RETURNS TABLE(scope text, company_id uuid, plan text, balance integer, monthly integer, period_end timestamp with time zone, usable boolean, topup integer, topup_expires timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_company uuid;
  v_status text;
  v_plan text;
  v_grant int;
  v_bal int;
  v_end timestamptz;
  v_top_end timestamptz;
BEGIN
  IF v_user IS NULL THEN
    RETURN;
  END IF;

  SELECT c.id, c.status, CASE WHEN c.kind = 'hq' THEN 'agent' ELSE c.plan END
    INTO v_company, v_status, v_plan
    FROM company_members m
    JOIN companies c ON c.id = m.company_id
   WHERE m.user_id = v_user
     AND m.status = 'active'
     AND c.kind IN ('partner', 'hq')
   LIMIT 1;

  IF v_company IS NOT NULL THEN
    SELECT cp.monthly_credits INTO v_grant FROM credit_plans cp WHERE cp.tier = v_plan;
    SELECT w.balance, w.period_end INTO v_bal, v_end FROM company_credits w WHERE w.company_id = v_company;
    IF v_end IS NULL OR v_end <= now() THEN
      v_bal := COALESCE(v_grant, 0);
      v_end := NULL;
    END IF;
    SELECT min(t.expires_at) INTO v_top_end FROM credit_topups t
     WHERE t.company_id = v_company AND t.status = 'paid' AND t.remaining > 0 AND t.expires_at > now();
    RETURN QUERY SELECT 'company'::text, v_company, v_plan, v_bal, COALESCE(v_grant, 0), v_end, (v_status = 'active'),
                        public.credit_topup_usable(v_user, v_company), v_top_end;
    RETURN;
  END IF;

  SELECT p.tier INTO v_plan FROM profiles p WHERE p.id = v_user;
  v_plan := COALESCE(v_plan, 'standard');
  SELECT cp.monthly_credits INTO v_grant FROM credit_plans cp WHERE cp.tier = v_plan;
  SELECT uc.balance, uc.period_end INTO v_bal, v_end FROM user_credits uc WHERE uc.user_id = v_user;
  IF v_end IS NULL OR v_end <= now() THEN
    v_bal := COALESCE(v_grant, 0);
    v_end := NULL;
  END IF;
  SELECT min(t.expires_at) INTO v_top_end FROM credit_topups t
   WHERE t.company_id IS NULL AND t.user_id = v_user AND t.status = 'paid' AND t.remaining > 0 AND t.expires_at > now();
  RETURN QUERY SELECT 'personal'::text, NULL::uuid, v_plan, v_bal, COALESCE(v_grant, 0), v_end, true,
                      public.credit_topup_usable(v_user, NULL), v_top_end;
END;
$function$;

REVOKE ALL ON FUNCTION public.my_credit_wallet() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_credit_wallet() TO authenticated, service_role;

-- 8) 충전 — 서버(결제 서버 payments-api)만 부른다 ------------------------------------------

-- 열기: 결제창을 열기 전에 ready 줄 하나. 금액은 충전 값 표에서만 (화면이 보낸 금액을 믿지 않는다).
-- 업체 충전은 그 업체의 active 대표만. 돌려주는 것: 줄 id · 금액 · 크레딧
CREATE OR REPLACE FUNCTION public.topup_open(p_user uuid, p_company uuid, p_amount integer, p_order_id text, p_auto boolean DEFAULT false)
 RETURNS TABLE(id uuid, amount_krw integer, credits integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_pack record;
  v_id uuid;
BEGIN
  IF p_user IS NULL OR p_order_id IS NULL OR length(p_order_id) < 6 OR length(p_order_id) > 64 THEN
    RAISE EXCEPTION 'bad_request';
  END IF;
  SELECT k.amount_krw, k.credits, k.refund_rate INTO v_pack
    FROM public.credit_topup_packs k WHERE k.amount_krw = p_amount AND k.active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown_pack';
  END IF;
  IF p_company IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.company_members m JOIN public.companies c ON c.id = m.company_id
        WHERE m.company_id = p_company AND m.user_id = p_user AND m.status = 'active' AND m.role = 'owner'
          AND c.status = 'active' AND c.kind IN ('partner', 'hq')) THEN
    RAISE EXCEPTION 'not_owner';
  END IF;
  INSERT INTO public.credit_topups (order_id, user_id, company_id, amount_krw, credits, refund_rate, auto)
  VALUES (p_order_id, p_user, p_company, v_pack.amount_krw, v_pack.credits, v_pack.refund_rate, COALESCE(p_auto, false))
  RETURNING credit_topups.id INTO v_id;
  RETURN QUERY SELECT v_id, v_pack.amount_krw, v_pack.credits;
END;
$function$;

-- 결제 확인: 결제사가 승인한 금액이 줄의 금액과 같을 때만 paid · 크레딧을 채운다. 같은 주문을 다시 불러도 한 번만 채운다
-- (승인 응답과 웹훅이 겹쳐도 — 이미 paid 면 그대로 돌려준다). 돌려주는 것: 채운 크레딧 · 처음 채웠는지
CREATE OR REPLACE FUNCTION public.topup_mark_paid(p_order_id text, p_payment_key text, p_method text, p_amount integer)
 RETURNS TABLE(id uuid, credits integer, first_time boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  t record;
BEGIN
  SELECT x.* INTO t FROM public.credit_topups x WHERE x.order_id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown_order';
  END IF;
  IF t.status = 'paid' THEN
    RETURN QUERY SELECT t.id, t.credits, false;
    RETURN;
  END IF;
  IF t.status <> 'ready' THEN
    RAISE EXCEPTION 'not_ready';
  END IF;
  IF p_amount IS DISTINCT FROM t.amount_krw THEN
    RAISE EXCEPTION 'amount_mismatch';
  END IF;
  UPDATE public.credit_topups x
     SET status = 'paid', remaining = x.credits, payment_key = p_payment_key, method = left(p_method, 40),
         paid_at = now(), expires_at = now() + INTERVAL '5 years', updated_at = now()
   WHERE x.id = t.id;
  INSERT INTO public.credit_ledger (user_id, company_id, delta, reason, balance_after, topup_id)
  VALUES (t.user_id, t.company_id, t.credits, 'topup', t.credits, t.id);
  RETURN QUERY SELECT t.id, t.credits, true;
END;
$function$;

-- 결제 실패 · 창을 닫음: ready 줄을 failed 로 (채운 것이 없으니 장부 줄도 없다)
CREATE OR REPLACE FUNCTION public.topup_mark_failed(p_order_id text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH u AS (
    UPDATE public.credit_topups x SET status = 'failed', updated_at = now()
     WHERE x.order_id = p_order_id AND x.status = 'ready'
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM u);
$function$;

-- 환불 금액 셈 — 7일 안 · 하나도 안 썼으면 결제 금액 전부, 그 밖에는 남은 크레딧 × 한 개 값 × 비율(원 아래 버림).
-- 쓸 수 없는 줄(paid 아님 · 남은 것 0)은 0
CREATE OR REPLACE FUNCTION public.topup_refund_quote(p_topup uuid)
 RETURNS TABLE(full_cancel boolean, amount_krw integer, remaining integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT (t.remaining = t.credits AND t.paid_at > now() - INTERVAL '7 days'),
         CASE
           WHEN t.status <> 'paid' OR t.remaining <= 0 THEN 0
           WHEN t.remaining = t.credits AND t.paid_at > now() - INTERVAL '7 days' THEN t.amount_krw
           ELSE floor(t.remaining::numeric * t.amount_krw / t.credits * t.refund_rate)::int
         END,
         CASE WHEN t.status = 'paid' THEN t.remaining ELSE 0 END
    FROM public.credit_topups t
   WHERE t.id = p_topup;
$function$;

-- 환불(취소 포함)을 적는다 — 결제사 취소가 끝난 뒤 서버가 부른다. 남은 크레딧을 0 으로, 장부에 빼는 줄 하나.
-- p_amount: 돌려준 금액(원). 서비스가 안내와 다르게 제공되어 다 돌려줄 때는 결제 금액까지 받는다
CREATE OR REPLACE FUNCTION public.topup_record_refund(p_topup uuid, p_amount integer, p_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  t record;
  v_full boolean;
BEGIN
  SELECT x.* INTO t FROM public.credit_topups x WHERE x.id = p_topup FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'unknown_topup';
  END IF;
  IF t.status <> 'paid' OR t.remaining <= 0 THEN
    RAISE EXCEPTION 'not_refundable';
  END IF;
  IF p_amount IS NULL OR p_amount < 0 OR p_amount > t.amount_krw THEN
    RAISE EXCEPTION 'bad_amount';
  END IF;
  v_full := t.remaining = t.credits AND t.paid_at > now() - INTERVAL '7 days' AND p_amount = t.amount_krw;
  UPDATE public.credit_topups x
     SET status = CASE WHEN v_full THEN 'cancelled' ELSE 'refunded' END,
         remaining = 0, refund_amount_krw = p_amount, refunded_at = now(), note = left(p_note, 300), updated_at = now()
   WHERE x.id = t.id;
  INSERT INTO public.credit_ledger (user_id, company_id, delta, reason, balance_after, topup_id)
  VALUES (t.user_id, t.company_id, -t.remaining, CASE WHEN v_full THEN 'topup_cancel' ELSE 'topup_refund' END, 0, t.id);
  RETURN t.remaining;
END;
$function$;

-- 쓸 수 있는 기간이 끝난 충전분을 닫는다 (하루 한 번 서버가 부른다). 돌려주는 것: 닫은 줄 수
CREATE OR REPLACE FUNCTION public.topup_expire()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  t record;
  v_n int := 0;
BEGIN
  FOR t IN
    SELECT x.id, x.user_id, x.company_id, x.remaining
      FROM public.credit_topups x
     WHERE x.status = 'paid' AND x.expires_at <= now()
     FOR UPDATE
  LOOP
    UPDATE public.credit_topups x SET status = 'expired', remaining = 0, updated_at = now() WHERE x.id = t.id;
    IF t.remaining > 0 THEN
      INSERT INTO public.credit_ledger (user_id, company_id, delta, reason, balance_after, topup_id)
      VALUES (t.user_id, t.company_id, -t.remaining, 'topup_expire', 0, t.id);
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$function$;

REVOKE ALL ON FUNCTION public.topup_open(uuid, uuid, integer, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.topup_mark_paid(text, text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.topup_mark_failed(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.topup_refund_quote(uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.topup_record_refund(uuid, integer, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.topup_expire() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.topup_open(uuid, uuid, integer, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.topup_mark_paid(text, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.topup_mark_failed(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.topup_refund_quote(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.topup_record_refund(uuid, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.topup_expire() TO service_role;

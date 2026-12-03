-- =============================================
-- 0095 크레딧 자동충전 (2026-12-03 대표님 「다음 단계 진행」 — 충전 계획 6단계 · 약관 초안 제7조의3)
--
--   크레딧이 고객이 고른 기준 아래로 내려가면 고른 금액을 등록한 카드로 결제해 충전한다.
--   결제 서버(payments-api)가 10분마다 auto_topup_due() 로 기준 아래인 통장을 찾아 결제하고,
--   결제 · 충전은 0093 의 topup_open(auto) · topup_mark_paid 를 그대로 쓴다.
--
-- 정해 둔 값 (충전 계획 · 약관 초안 — 대표님 승인)
--   기본 꺼짐 · 고객이 직접 켠다 · 켤 때 기준과 금액을 한 화면에서 고르고 동의(agreed_at)
--   기준 20 · 40 · 100 크레딧 가운데, 금액은 충전 값 표(credit_topup_packs) 가운데 — 미리 골라 두지 않는다(화면)
--   한 달(한국 달) 3번까지 — 넘으면 멈추고 알린다 · 결제에 실패하면 끄고 알린다 · 결제할 때마다 알린다
--   팩토리(업체) 통장은 그 팩토리의 active 대표만 켠다 (충전과 같다)
--
-- 바꾸는 것
--   표   credit_auto_topups — 통장 하나에 한 줄 (개인: user_id, 팩토리: company_id). 카드 결제 키는 서버만 읽는다
--   함수 credit_wallet_total(사람, 업체) — 지금 쓸 수 있는 크레딧 (지급 잔액 — 기간이 끝났으면 다음 지급량 — + 충전분)
--        auto_topup_due(n)           — 켜져 있고 · 카드가 있고 · 기준 아래 · 이번 달 3번 미만 · 15분 안에 연 자동충전이 없는 통장
--   알림 종류 셋 (업체 없이 그 사람에게 — 0077 biz_cert_decided 와 같은 길)
--        topup_charged       자동충전했다
--        topup_auto_stopped  자동충전을 멈췄다 (한 달 상한 · 결제 실패)
--        topup_expiring      충전 크레딧이 30일 뒤 끝난다 (약관 초안 제7조의2 3호)
--
-- 바꾸지 않는 것
--   0093 의 충전 · 환불 함수 · 크레딧 쓰기 (consume_credit) — 자동충전은 크레딧 쓰기와 따로 돈다
--
-- 다시 돌려도 된다.
-- =============================================

-- 1) 자동충전 설정 ----------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.credit_auto_topups (
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL,
    company_id uuid,
    enabled boolean NOT NULL DEFAULT false,
    threshold integer,
    amount_krw integer,
    billing_key text,
    customer_key text,
    card_label text,
    agreed_at timestamp with time zone,
    month_key text,
    month_count integer NOT NULL DEFAULT 0,
    last_charged_at timestamp with time zone,
    stopped_reason text,
    last_error text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    updated_at timestamp with time zone NOT NULL DEFAULT now(),
    CONSTRAINT credit_auto_topups_pkey PRIMARY KEY (id),
    CONSTRAINT credit_auto_topups_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
    CONSTRAINT credit_auto_topups_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE CASCADE,
    CONSTRAINT credit_auto_topups_amount_fkey FOREIGN KEY (amount_krw) REFERENCES public.credit_topup_packs(amount_krw),
    CONSTRAINT credit_auto_topups_threshold_check CHECK (threshold IS NULL OR threshold IN (20, 40, 100)),
    CONSTRAINT credit_auto_topups_month_count_check CHECK (month_count >= 0 AND month_count <= 3),
    CONSTRAINT credit_auto_topups_month_key_check CHECK (month_key IS NULL OR month_key ~ '^\d{4}-\d{2}$'),
    CONSTRAINT credit_auto_topups_stopped_check CHECK (stopped_reason IS NULL OR stopped_reason IN ('limit', 'failed', 'not_owner')),
    -- 켜려면 기준 · 금액 · 카드 · 동의가 다 있어야 한다
    CONSTRAINT credit_auto_topups_enabled_check CHECK (NOT enabled OR (threshold IS NOT NULL AND amount_krw IS NOT NULL AND billing_key IS NOT NULL AND agreed_at IS NOT NULL))
);

COMMENT ON TABLE public.credit_auto_topups IS '크레딧 자동충전 설정 — 통장 하나에 한 줄 (company_id 가 있으면 팩토리 통장, 없으면 user_id 의 개인 통장). 쓰기는 서버만, 카드 결제 키는 화면에 내보내지 않는다 (0095 · 2026-12-03)';
COMMENT ON COLUMN public.credit_auto_topups.month_key IS '한 달 상한을 세는 한국 달 YYYY-MM — 달이 바뀌면 서버가 month_count 를 0 으로';

CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_auto_topups_company ON public.credit_auto_topups USING btree (company_id) WHERE (company_id IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_auto_topups_user ON public.credit_auto_topups USING btree (user_id) WHERE (company_id IS NULL);

ALTER TABLE public.credit_auto_topups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.credit_auto_topups FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (id, user_id, company_id, enabled, threshold, amount_krw, card_label, agreed_at, month_key, month_count,
              last_charged_at, stopped_reason, created_at, updated_at)
    ON TABLE public.credit_auto_topups TO authenticated;
GRANT ALL ON TABLE public.credit_auto_topups TO service_role;

-- 설정한 사람 본인만 읽는다 (팩토리 통장도 켠 대표만)
DROP POLICY IF EXISTS credit_auto_topups_own_read ON public.credit_auto_topups;
CREATE POLICY credit_auto_topups_own_read ON public.credit_auto_topups
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

-- 2) 지금 쓸 수 있는 크레딧 — my_credit_wallet 과 같은 셈 (지급 잔액, 기간이 끝났으면 다음 지급량) + 충전분 ---------

CREATE OR REPLACE FUNCTION public.credit_wallet_total(p_user uuid, p_company uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_plan text;
  v_grant int;
  v_bal int;
  v_end timestamptz;
BEGIN
  IF p_company IS NOT NULL THEN
    SELECT CASE WHEN c.kind = 'hq' THEN 'agent' ELSE c.plan END INTO v_plan FROM public.companies c WHERE c.id = p_company;
    SELECT cp.monthly_credits INTO v_grant FROM public.credit_plans cp WHERE cp.tier = v_plan;
    SELECT w.balance, w.period_end INTO v_bal, v_end FROM public.company_credits w WHERE w.company_id = p_company;
  ELSE
    SELECT COALESCE(p.tier, 'standard') INTO v_plan FROM public.profiles p WHERE p.id = p_user;
    SELECT cp.monthly_credits INTO v_grant FROM public.credit_plans cp WHERE cp.tier = COALESCE(v_plan, 'standard');
    SELECT uc.balance, uc.period_end INTO v_bal, v_end FROM public.user_credits uc WHERE uc.user_id = p_user;
  END IF;
  IF v_end IS NULL OR v_end <= now() THEN
    v_bal := COALESCE(v_grant, 0);
  END IF;
  RETURN COALESCE(v_bal, 0) + public.credit_topup_usable(p_user, p_company);
END;
$function$;

REVOKE ALL ON FUNCTION public.credit_wallet_total(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.credit_wallet_total(uuid, uuid) TO service_role;

-- 3) 자동충전할 통장 — 서버(10분마다)만 부른다 ------------------------------------------------
--   개인 설정은 그 사람이 지금 팩토리 구성원이 아닐 때만 (구성원이면 팩토리 통장을 쓰므로 개인 충전분이 쓰이지 않는다).
--   팩토리 설정은 설정한 사람이 아직 그 팩토리의 active 대표 · 팩토리가 active 일 때만.
--   한 달 상한: 이번 한국 달(month_key)에 3번이면 빼고, 달이 바뀌었으면 센다.
--   같은 통장에 15분 안에 연 자동충전(ready)이 있으면 뺀다 — 결제 결과를 기다리는 중에 두 번 결제하지 않게.

CREATE OR REPLACE FUNCTION public.auto_topup_due(p_limit integer DEFAULT 20)
 RETURNS TABLE(id uuid, user_id uuid, company_id uuid, threshold integer, amount_krw integer, billing_key text, customer_key text, month_key text, month_count integer, total integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH s AS (
    SELECT a.*, public.credit_wallet_total(a.user_id, a.company_id) AS total,
           to_char(now() AT TIME ZONE 'Asia/Seoul', 'YYYY-MM') AS this_month
      FROM public.credit_auto_topups a
     WHERE a.enabled
       AND a.billing_key IS NOT NULL
       AND (
         (a.company_id IS NULL AND NOT EXISTS (
            SELECT 1 FROM public.company_members m JOIN public.companies c ON c.id = m.company_id
             WHERE m.user_id = a.user_id AND m.status = 'active' AND c.kind IN ('partner', 'hq')))
         OR (a.company_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.company_members m JOIN public.companies c ON c.id = m.company_id
             WHERE m.company_id = a.company_id AND m.user_id = a.user_id AND m.status = 'active' AND m.role = 'owner'
               AND c.status = 'active'))
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.credit_topups t
          WHERE t.auto AND t.status = 'ready' AND t.created_at > now() - INTERVAL '15 minutes'
            AND ((a.company_id IS NOT NULL AND t.company_id = a.company_id)
              OR (a.company_id IS NULL AND t.company_id IS NULL AND t.user_id = a.user_id)))
  )
  SELECT s.id, s.user_id, s.company_id, s.threshold, s.amount_krw, s.billing_key, s.customer_key, s.month_key,
         CASE WHEN s.month_key = s.this_month THEN s.month_count ELSE 0 END, s.total
    FROM s
   WHERE s.total < s.threshold
     AND (s.month_key IS DISTINCT FROM s.this_month OR s.month_count < 3)
   ORDER BY s.updated_at
   LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100));
$function$;

REVOKE ALL ON FUNCTION public.auto_topup_due(integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.auto_topup_due(integer) TO service_role;

-- 4) 알림 종류 셋 — 업체 없이 그 사람에게 (자동충전 · 충전 기간은 결제한 사람 · 켠 사람에게 간다) -------------

ALTER TABLE public.notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_kind_check;
ALTER TABLE public.notification_outbox
    ADD CONSTRAINT notification_outbox_kind_check CHECK (kind = ANY (ARRAY['order_request'::text, 'order_request_decided'::text, 'confirmation_decided'::text, 'partner_application'::text, 'billing_failed'::text, 'company_suspended'::text, 'consult_assigned'::text, 'work_invited'::text, 'work_registration'::text, 'work_assigned'::text, 'work_schedule'::text, 'ledger_pending'::text, 'ledger_returned'::text, 'assistant_brief'::text, 'ledger_notice'::text, 'as_request'::text, 'production_recommended'::text, 'production_offered'::text, 'production_answered'::text, 'production_cancelled'::text, 'work_link_request'::text, 'work_reply'::text, 'work_report'::text, 'system_check_failed'::text, 'stock_band_low'::text, 'trial_ending'::text, 'biz_cert_review'::text, 'biz_cert_decided'::text, 'as_factory'::text, 'install_change'::text, 'topup_charged'::text, 'topup_auto_stopped'::text, 'topup_expiring'::text]));

ALTER TABLE public.notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_company_check;
ALTER TABLE public.notification_outbox
    ADD CONSTRAINT notification_outbox_company_check CHECK (company_id IS NOT NULL OR kind = ANY (ARRAY['partner_application'::text, 'work_invited'::text, 'work_registration'::text, 'work_assigned'::text, 'work_schedule'::text, 'biz_cert_decided'::text, 'topup_charged'::text, 'topup_auto_stopped'::text, 'topup_expiring'::text]));

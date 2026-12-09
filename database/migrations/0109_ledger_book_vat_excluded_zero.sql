-- =============================================
-- 0109 — 장부 줄: 일반과세 업체의 부가세 미포함 계약 수금은 부가세 0 (모름이 아니라 없음)
--
--   2026-12-09 앱 코드 점검 (대표님 「높음 · 중간을 차례로 고친다」).
--   0106 은 부가세 미포함 계약(orders.vat_included = false)의 수금을 받은 돈 그대로 두면서 부가세 칸을 NULL 로 줬다.
--   NULL 은 화면에서 「부가세 모름」이다 (장부 표 「모름」 · 합계 줄 「부가세 모름 N」 · 달 요약 「부가세를 모르는 줄 N개」) —
--   안내 글도 까닭을 「옛 원가 줄이거나 일반과세가 아닌 업체의 수금」이라고 해서 맞지 않았다.
--   부가세를 받지 않는 계약이니 모르는 것이 아니라 없는 것(0)이다.
--
-- 바꾸는 것
--   ledger_book(uuid, date, date, boolean) — 받은 수금(payment) 줄의 부가세 칸(vat_amount) 한 곳.
--     일반과세 · 부가세 미포함 계약: NULL → 0. 금액(받은 돈 그대로) · 계산값 표시(false)는 0106 그대로.
--
-- 바꾸지 않는 것
--   함수 모양(받는 값 · 돌려주는 16칸과 차례) · 권한(service_role 만) · 장부 줄(entry) · 낸 원가(cost) 갈래,
--   부가세 포함 계약의 수금 계산(÷ 1.1), 일반과세가 아닌 업체의 수금(부가세 NULL = 모름 그대로),
--   부가세 칸이 생기기 전 원가 줄(NULL = 모름 그대로). 0106 파일은 적용이 끝나 고치지 않는다.
--   ledger_summary · ledger_month_* 는 이 함수를 읽으므로 그대로 따라온다 (합은 같다 — NULL 을 0 으로 세던 곳).
--
-- 다시 돌려도 된다.
-- =============================================

CREATE OR REPLACE FUNCTION public.ledger_book(p_company uuid, p_from date, p_to date, p_include_void boolean DEFAULT false)
 RETURNS TABLE(source text, id uuid, entry_date date, seq bigint, direction text, account text, description text,
               counterparty_name text, amount bigint, vat_amount bigint, vat_computed boolean, evidence_type text,
               order_id uuid, order_no text, voided_at timestamp with time zone, counterparty_biz_no text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  WITH s AS (
    SELECT coalesce(cs.settings #>> '{tax,vat_type}', '') AS vat_type,
           coalesce(cs.settings #>> '{tax,business_kind}', '') AS business_kind
      FROM (SELECT 1) AS one
      LEFT JOIN public.company_settings cs ON cs.company_id = p_company
  )
  SELECT 'entry'::text, e.id, e.entry_date, e.seq, e.direction, e.account, e.description,
         e.counterparty_name, e.amount, e.vat_amount, false, e.evidence_type,
         NULL::uuid, NULL::text, e.voided_at, e.counterparty_biz_no
    FROM public.ledger_entries e
   WHERE e.company_id = p_company
     AND e.entry_date BETWEEN p_from AND p_to
     AND (p_include_void OR e.voided_at IS NULL)
  UNION ALL
  -- 받은 수금 — 일반과세이고 부가세 포함 계약일 때만 공급가 · 부가세로 나눈다 (0106: 미포함 계약은 받은 돈 그대로).
  --   부가세 칸: 일반과세 · 포함 = 계산값, 일반과세 · 미포함 = 0 (부가세 없음 — 0109), 일반과세가 아닌 업체 = NULL (모름)
  SELECT 'payment'::text, p.id, p.paid_on, NULL::bigint, 'income'::text, 'income.sales'::text, p.stage,
         o.customer_name,
         CASE WHEN s.vat_type = 'general' AND o.vat_included THEN round(p.amount::numeric / 1.1)::bigint ELSE p.amount END,
         CASE WHEN s.vat_type = 'general' AND o.vat_included THEN p.amount - round(p.amount::numeric / 1.1)::bigint
              WHEN s.vat_type = 'general' AND NOT o.vat_included THEN 0::bigint END,
         s.vat_type = 'general' AND o.vat_included, NULL::text,
         p.order_id, o.order_no, NULL::timestamp with time zone, NULL::text
    FROM public.order_payments p
    JOIN public.orders o ON o.id = p.order_id
   CROSS JOIN s
   WHERE o.company_id = p_company
     AND p.paid_on BETWEEN p_from AND p_to
  UNION ALL
  SELECT 'cost'::text, c.id, c.spent_on, NULL::bigint, 'expense'::text, m.account, c.description,
         coalesce(cp.name, c.vendor_name), c.amount, c.vat_amount, false, c.evidence_type,
         c.order_id, o.order_no, NULL::timestamp with time zone, cp.biz_no
    FROM public.order_costs c
    JOIN public.orders o ON o.id = c.order_id
   CROSS JOIN s
    LEFT JOIN public.ledger_cost_accounts m ON m.category = c.category AND m.business_kind IN (s.business_kind, 'any')
    LEFT JOIN public.counterparties cp ON cp.id = c.counterparty_id
   WHERE o.company_id = p_company
     AND c.spent_on BETWEEN p_from AND p_to;
$function$;

COMMENT ON FUNCTION public.ledger_book(uuid, date, date, boolean) IS '장부 줄 — 장부 줄(entry) + 받은 수금(payment, 일반과세 · 부가세 포함 계약은 공급가 · 부가세 계산값, 부가세 미포함 계약(orders.vat_included = false)은 받은 돈 그대로 · 부가세 0 — 0106 · 0109, 일반과세가 아닌 업체의 수금은 부가세 NULL = 모름) + 낸 원가(cost, 계정은 업종 잇기 · 없으면 NULL). 낸 날이 빈 원가는 넣지 않는다. counterparty_biz_no = 장부 줄은 적은 번호 · 원가는 고른 거래처 번호 · 수금은 NULL. service_role 전용';

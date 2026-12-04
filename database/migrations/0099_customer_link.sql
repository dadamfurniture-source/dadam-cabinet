-- =============================================
-- 0099 — 고객 전용 링크(확인서 · 진행 사항) · 실측 담당자 알림
--
--   2026-12-04 대표님 (전체 워크플로우 계획 4차):
--     · 「고객 링크는 별도로 고객 전용으로 고객 확인서와 진행 사항 알 수 있도록 만들어줘」
--       — 프로젝트마다 고객 전용 링크 하나. 로그인 없이 열고, 확인서 · 진행 단계 · 실측 / 설치 날 · 완료 보고를 본다.
--       링크 토큰은 해시만 남긴다 (확인서 공유 링크 share_token_hash 와 같은 결). 새로 만들면 앞 링크는 닫힌다.
--     · 실측 담당자 알림 — 실측 일정이 잡히거나 바뀌면 · 하루 전 (업체 구성원에게, 알림 종류 measure_visit).
--
-- 바꾸는 것
--   project_customer_links   새 표. 프로젝트마다 살아 있는 링크는 하나 (closed_at IS NULL).
--                            지킴이: 링크 내용(업체 · 프로젝트 · 해시 · 만든 때)은 바뀌지 않고, 닫은 링크는 다시 열지 못한다.
--                            서버(service_role)만 읽고 쓴다.
--   notification_outbox      kind 에 measure_visit (업체 구성원 — company_id 있음)
--
-- 바꾸지 않는 것
--   확인서(documents) 공유 링크 · PIN, 다른 표.
--
-- 다시 돌려도 된다.
-- =============================================

-- 1) 고객 전용 링크 ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_customer_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id uuid NOT NULL,
    project_id uuid NOT NULL,
    token_hash text NOT NULL,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    closed_by uuid,
    last_opened_at timestamp with time zone,
    CONSTRAINT project_customer_links_pkey PRIMARY KEY (id),
    CONSTRAINT project_customer_links_token_key UNIQUE (token_hash),
    CONSTRAINT project_customer_links_token_check CHECK (token_hash ~ '^[0-9a-f]{64}$'::text),
    CONSTRAINT project_customer_links_closed_check CHECK ((closed_by IS NULL) OR (closed_at IS NOT NULL)),
    CONSTRAINT project_customer_links_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id),
    CONSTRAINT project_customer_links_project_fkey FOREIGN KEY (project_id, company_id) REFERENCES public.projects(id, company_id) ON DELETE CASCADE,
    CONSTRAINT project_customer_links_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL,
    CONSTRAINT project_customer_links_closed_by_fkey FOREIGN KEY (closed_by) REFERENCES auth.users(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.project_customer_links IS '고객 전용 링크 — 프로젝트마다 하나, 로그인 없이 확인서 · 진행 사항을 본다 (0099 · 2026-12-04 대표님). 토큰은 해시만. 새로 만들면 앞 링크를 닫는다. 서버만 쓰고 읽는다';
COMMENT ON COLUMN public.project_customer_links.token_hash IS '링크 토큰의 해시 (sha-256 hex, 서버 SHARE_TOKEN_PEPPER — workflow-api share.js 와 같은 결)';
COMMENT ON COLUMN public.project_customer_links.last_opened_at IS '고객이 마지막으로 연 때 (서버가 적는다)';

CREATE UNIQUE INDEX IF NOT EXISTS uq_project_customer_links_live
    ON public.project_customer_links USING btree (project_id) WHERE (closed_at IS NULL);

-- 지킴이 — 새 줄은 닫힌 것으로 넣지 못한다 · 링크 내용은 바뀌지 않는다 · 닫은 링크는 다시 열지 못한다
CREATE OR REPLACE FUNCTION public.project_customer_links_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.closed_at IS NOT NULL OR NEW.closed_by IS NOT NULL OR NEW.last_opened_at IS NOT NULL THEN
      RAISE EXCEPTION 'project_customer_links: 새 링크는 열린 채로만 넣습니다' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.company_id, NEW.project_id, NEW.token_hash, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.company_id, OLD.project_id, OLD.token_hash, OLD.created_at)
     OR (NEW.created_by IS NOT NULL AND NEW.created_by IS DISTINCT FROM OLD.created_by) THEN
    RAISE EXCEPTION 'project_customer_links: 링크 내용은 바꿀 수 없습니다' USING ERRCODE = '22023';
  END IF;
  IF OLD.closed_at IS NOT NULL
     AND (NEW.closed_at IS DISTINCT FROM OLD.closed_at
          OR (NEW.closed_by IS NOT NULL AND NEW.closed_by IS DISTINCT FROM OLD.closed_by)
          OR NEW.last_opened_at IS DISTINCT FROM OLD.last_opened_at) THEN
    RAISE EXCEPTION 'project_customer_links: 닫은 링크는 다시 열거나 고치지 못합니다' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.project_customer_links_guard() IS '고객 전용 링크 지킴이 — 새 줄은 열린 채로, 링크 내용은 그대로, 닫은 링크는 다시 열지 못한다 (0099)';

REVOKE ALL ON FUNCTION public.project_customer_links_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_project_customer_links_guard ON public.project_customer_links;
CREATE TRIGGER trg_project_customer_links_guard BEFORE INSERT OR UPDATE ON public.project_customer_links FOR EACH ROW EXECUTE FUNCTION public.project_customer_links_guard();

ALTER TABLE public.project_customer_links ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.project_customer_links FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.project_customer_links TO service_role;

-- 2) 알림 종류 -----------------------------------------------------------------------
ALTER TABLE public.notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_kind_check;
ALTER TABLE public.notification_outbox
    ADD CONSTRAINT notification_outbox_kind_check CHECK (kind = ANY (ARRAY['order_request'::text, 'order_request_decided'::text, 'confirmation_decided'::text, 'partner_application'::text, 'billing_failed'::text, 'company_suspended'::text, 'consult_assigned'::text, 'work_invited'::text, 'work_registration'::text, 'work_assigned'::text, 'work_schedule'::text, 'ledger_pending'::text, 'ledger_returned'::text, 'assistant_brief'::text, 'ledger_notice'::text, 'as_request'::text, 'production_recommended'::text, 'production_offered'::text, 'production_answered'::text, 'production_cancelled'::text, 'work_link_request'::text, 'work_reply'::text, 'work_report'::text, 'system_check_failed'::text, 'stock_band_low'::text, 'trial_ending'::text, 'biz_cert_review'::text, 'biz_cert_decided'::text, 'as_factory'::text, 'install_change'::text, 'topup_charged'::text, 'topup_auto_stopped'::text, 'topup_expiring'::text, 'production_stage'::text, 'production_install'::text, 'measure_visit'::text]));

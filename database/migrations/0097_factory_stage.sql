-- =============================================
-- 0097 — 제작 의뢰를 받은 팩토리가 설치까지: 진행 단계 · 완료 보고를 영업 사원 수주로
--
--   2026-12-03 대표님 답 (전체 워크플로우 계획 3차):
--     · 제작 의뢰를 받은 팩토리가 설치까지 한다. 영업 사원 · 고객 화면은 팩토리 단계를 그대로 따라간다.
--     · 설치 날짜는 영업 사원이 정한다 (고객 「이 날 좋아요 / 바꿔 주세요」가 붙은 영업 사원 쪽 설치 일정 그대로).
--     · 제작 시작 뒤 팩토리에 고객 이름 · 주소 · 전화를 보인다 (서버가 읽어 줄 뿐, 여기 적지 않는다).
--     · 팩토리 완료 보고(사진 · 메모)는 영업 사원 + 고객에게 보인다 — 영업 사원 수주의 완료 보고 줄로 남긴다.
--
-- 바꾸는 것
--   production_requests  work_stage (NULL = 받음 · in_production 생산 중 · shipped 출고 · installed 설치 완료 · done 완료 보고)
--                        stage_at · installed_at · done_at — 지킴이가 찍는다.
--                        지킴이: 받은(accepted) 의뢰에서만, 앞으로만. 다른 칸 규칙(0088)은 그대로.
--   order_reports        production_request_id · factory_company_id — 팩토리가 쓴 완료 보고 표시 (둘 다 있거나 둘 다 없다).
--                        쓰기는 지금처럼 service_role 만 (서버가 영업 사원 수주에 대신 적는다).
--   notification_outbox  kind 에 production_stage (팩토리 단계 → 영업 사원) · production_install (설치일 → 팩토리)
--
-- 바꾸지 않는 것
--   표 권한 · 정책, 수주 상태 규칙(order_events — 서버가 같은 길로 옮긴다), 설치 일정 표.
--
-- 다시 돌려도 된다.
-- =============================================

-- 1) 제작 의뢰 진행 단계 ---------------------------------------------------------------
ALTER TABLE public.production_requests ADD COLUMN IF NOT EXISTS work_stage text;
ALTER TABLE public.production_requests ADD COLUMN IF NOT EXISTS stage_at timestamp with time zone;
ALTER TABLE public.production_requests ADD COLUMN IF NOT EXISTS installed_at timestamp with time zone;
ALTER TABLE public.production_requests ADD COLUMN IF NOT EXISTS done_at timestamp with time zone;

ALTER TABLE public.production_requests DROP CONSTRAINT IF EXISTS production_requests_stage_check;
ALTER TABLE public.production_requests
    ADD CONSTRAINT production_requests_stage_check CHECK (
        (work_stage IS NULL OR (work_stage = ANY (ARRAY['in_production'::text, 'shipped'::text, 'installed'::text, 'done'::text]) AND status = 'accepted'::text))
        AND ((work_stage IS NULL) = (stage_at IS NULL))
        AND ((done_at IS NULL) = (work_stage IS DISTINCT FROM 'done'::text)));

COMMENT ON COLUMN public.production_requests.work_stage IS '받은 팩토리의 진행 단계 — NULL 받음 · in_production 생산 중 · shipped 출고 · installed 설치 완료 · done 완료 보고. 앞으로만 (0097)';
COMMENT ON COLUMN public.production_requests.stage_at IS '진행 단계가 마지막으로 바뀐 때 (지킴이가 찍는다, 0097)';
COMMENT ON COLUMN public.production_requests.installed_at IS '설치 완료로 간 때 (지킴이, 0097)';
COMMENT ON COLUMN public.production_requests.done_at IS '완료 보고를 올린 때 (지킴이, 0097)';

CREATE INDEX IF NOT EXISTS idx_production_requests_factory_stage
    ON public.production_requests USING btree (factory_company_id, work_stage) WHERE (status = 'accepted'::text);

-- 지킴이 — 0088 그대로 + 받은 뒤 진행 단계
CREATE OR REPLACE FUNCTION public.production_requests_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF (NEW.id, NEW.company_id, NEW.draft_id, NEW.draft_rev, NEW.design_id, NEW.project_id, NEW.item, NEW.note,
      NEW.sido, NEW.gugun, NEW.wanted_done_date, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.company_id, OLD.draft_id, OLD.draft_rev, OLD.design_id, OLD.project_id, OLD.item, OLD.note,
      OLD.sido, OLD.gugun, OLD.wanted_done_date, OLD.created_at)
     OR (NEW.created_by IS NOT NULL AND NEW.created_by IS DISTINCT FROM OLD.created_by) THEN
    RAISE EXCEPTION 'production_requests: 의뢰 내용은 바꿀 수 없습니다' USING ERRCODE = '22023';
  END IF;
  -- 진행 단계 때 칸은 지킴이가 찍는다 (보낸 값 무시)
  NEW.stage_at := OLD.stage_at;
  NEW.installed_at := OLD.installed_at;
  NEW.done_at := OLD.done_at;
  IF NEW.work_stage IS DISTINCT FROM OLD.work_stage THEN
    -- 받은(accepted) 의뢰에서만, 앞으로만 (생산 중 → 출고 → 설치 완료 → 완료 보고), 건너뛰기는 앞으로만 된다
    IF OLD.status <> 'accepted' OR NEW.status <> 'accepted' OR NEW.work_stage IS NULL
       OR array_position(ARRAY['in_production', 'shipped', 'installed', 'done'], NEW.work_stage)
          <= coalesce(array_position(ARRAY['in_production', 'shipped', 'installed', 'done'], OLD.work_stage), 0) THEN
      RAISE EXCEPTION 'production_requests: 진행 단계는 받은 의뢰에서 앞으로만 갑니다 (% -> %)', OLD.work_stage, NEW.work_stage USING ERRCODE = '22023';
    END IF;
    NEW.stage_at := now();
    IF NEW.work_stage IN ('installed', 'done') AND OLD.installed_at IS NULL THEN
      NEW.installed_at := now();
    END IF;
    IF NEW.work_stage = 'done' THEN
      NEW.done_at := now();
    END IF;
  END IF;
  IF OLD.status IN ('accepted', 'cancelled') THEN
    -- 끝난 의뢰 — 받은 팩토리의 설계 사본을 한 번 적는 것 · 진행 단계(위)만 된다
    IF (NEW.status, NEW.round, NEW.hq_note, NEW.factory_company_id, NEW.factory_project_id, NEW.status_at, NEW.preview_draft_id)
       IS DISTINCT FROM (OLD.status, OLD.round, OLD.hq_note, OLD.factory_company_id, OLD.factory_project_id, OLD.status_at, OLD.preview_draft_id)
       OR (NEW.factory_draft_id IS DISTINCT FROM OLD.factory_draft_id
           AND NOT (OLD.status = 'accepted' AND OLD.factory_draft_id IS NULL)) THEN
      RAISE EXCEPTION 'production_requests: 끝난 의뢰는 바뀌지 않습니다' USING ERRCODE = '22023';
    END IF;
    IF NEW IS DISTINCT FROM OLD THEN
      NEW.updated_at := now();
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT ((OLD.status = 'submitted' AND NEW.status IN ('recommending', 'recommended', 'cancelled'))
            OR (OLD.status = 'recommending' AND NEW.status IN ('recommended', 'cancelled'))
            OR (OLD.status = 'recommended' AND NEW.status IN ('chosen', 'cancelled'))
            OR (OLD.status = 'chosen' AND NEW.status IN ('held', 'accepted', 'declined', 'expired', 'cancelled'))
            OR (OLD.status = 'held' AND NEW.status IN ('accepted', 'declined', 'cancelled'))
            OR (OLD.status IN ('declined', 'expired') AND NEW.status IN ('recommended', 'cancelled'))) THEN
      RAISE EXCEPTION 'production_requests: % -> % 는 안 됩니다', OLD.status, NEW.status USING ERRCODE = '22023';
    END IF;
    NEW.status_at := now();
  END IF;
  IF NEW.round IS DISTINCT FROM OLD.round OR NEW.hq_note IS DISTINCT FROM OLD.hq_note THEN
    -- 추천(다시 추천)할 때만 — 차례가 커지고 상태는 recommended
    IF NOT (NEW.round > OLD.round AND NEW.status = 'recommended') THEN
      RAISE EXCEPTION 'production_requests: 추천 차례 · 본사 말은 추천할 때만 바뀝니다' USING ERRCODE = '22023';
    END IF;
    NEW.status_at := now();
  END IF;
  IF NEW.factory_company_id IS DISTINCT FROM OLD.factory_company_id
     AND NOT ((OLD.status = 'recommended' AND NEW.status = 'chosen' AND NEW.factory_company_id IS NOT NULL)
              OR (NEW.factory_company_id IS NULL AND NEW.status IN ('recommended', 'cancelled'))) THEN
    RAISE EXCEPTION 'production_requests: 고른 팩토리는 고를 때만 정합니다' USING ERRCODE = '22023';
  END IF;
  IF NEW.factory_project_id IS DISTINCT FROM OLD.factory_project_id
     AND NOT (OLD.status IN ('chosen', 'held') AND NEW.status = 'accepted') THEN
    RAISE EXCEPTION 'production_requests: 팩토리 프로젝트는 받을 때만 잇습니다' USING ERRCODE = '22023';
  END IF;
  IF NEW.factory_draft_id IS DISTINCT FROM OLD.factory_draft_id
     AND NOT (OLD.status IN ('chosen', 'held') AND NEW.status = 'accepted') THEN
    RAISE EXCEPTION 'production_requests: 설계 사본은 받은 뒤 한 번만 적습니다' USING ERRCODE = '22023';
  END IF;
  IF NEW.preview_draft_id IS DISTINCT FROM OLD.preview_draft_id
     AND NOT (OLD.preview_draft_id IS NULL AND NEW.status = 'held') THEN
    RAISE EXCEPTION 'production_requests: 미리 보기 사본은 제작 대기에서 한 번만 적습니다' USING ERRCODE = '22023';
  END IF;
  IF NEW IS DISTINCT FROM OLD THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.production_requests_guard() IS '제작 의뢰 지킴이 — 의뢰 내용 그대로, 상태 차례(submitted → recommending → recommended → chosen → held → accepted | declined | expired, declined · expired → recommended, accepted 전 cancelled), 차례는 추천 때만, 미리 보기 사본은 제작 대기에서 한 번, 상태 바뀐 때를 찍는다 받은 뒤 진행 단계는 앞으로만 · 때는 지킴이가 찍는다 (0050 · 0088 · 0097)';

REVOKE ALL ON FUNCTION public.production_requests_guard() FROM PUBLIC, anon, authenticated, service_role;

-- 2) 팩토리가 쓴 완료 보고 ---------------------------------------------------------------
ALTER TABLE public.order_reports ADD COLUMN IF NOT EXISTS production_request_id uuid;
ALTER TABLE public.order_reports ADD COLUMN IF NOT EXISTS factory_company_id uuid;

ALTER TABLE public.order_reports DROP CONSTRAINT IF EXISTS order_reports_request_fkey;
ALTER TABLE public.order_reports
    ADD CONSTRAINT order_reports_request_fkey FOREIGN KEY (production_request_id) REFERENCES public.production_requests(id) ON DELETE RESTRICT;
ALTER TABLE public.order_reports DROP CONSTRAINT IF EXISTS order_reports_factory_fkey;
ALTER TABLE public.order_reports
    ADD CONSTRAINT order_reports_factory_fkey FOREIGN KEY (factory_company_id) REFERENCES public.companies(id) ON DELETE RESTRICT;
ALTER TABLE public.order_reports DROP CONSTRAINT IF EXISTS order_reports_factory_check;
ALTER TABLE public.order_reports
    ADD CONSTRAINT order_reports_factory_check CHECK ((production_request_id IS NULL) = (factory_company_id IS NULL));

COMMENT ON COLUMN public.order_reports.production_request_id IS '팩토리가 쓴 완료 보고 — 그 제작 의뢰 (0097)';
COMMENT ON COLUMN public.order_reports.factory_company_id IS '팩토리가 쓴 완료 보고 — 쓴 팩토리 (0097, 영업 사원 · 고객 화면에 표시)';

CREATE INDEX IF NOT EXISTS idx_order_reports_request ON public.order_reports USING btree (production_request_id) WHERE (production_request_id IS NOT NULL);

-- 고치기 막기 — 0043 그대로 + 새 두 칸도 바뀌지 않는다
CREATE OR REPLACE FUNCTION public.order_reports_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF (NEW.id, NEW.company_id, NEW.order_id, NEW.kind, NEW.note, NEW.photos, NEW.created_at, NEW.production_request_id, NEW.factory_company_id)
     IS DISTINCT FROM (OLD.id, OLD.company_id, OLD.order_id, OLD.kind, OLD.note, OLD.photos, OLD.created_at, OLD.production_request_id, OLD.factory_company_id)
     OR (NEW.reported_by IS NOT NULL AND NEW.reported_by IS DISTINCT FROM OLD.reported_by) THEN
    RAISE EXCEPTION 'order_reports: 보고 내용은 바꿀 수 없습니다' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.order_reports_guard() IS '완료 보고 지킴이 — 내용은 바뀌지 않는다 (누른 사람 칸이 지워져 비는 것만, 0043 · 0097)';

REVOKE ALL ON FUNCTION public.order_reports_guard() FROM PUBLIC, anon, authenticated, service_role;

-- 3) 알림 종류 -----------------------------------------------------------------------
ALTER TABLE public.notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_kind_check;
ALTER TABLE public.notification_outbox
    ADD CONSTRAINT notification_outbox_kind_check CHECK (kind = ANY (ARRAY['order_request'::text, 'order_request_decided'::text, 'confirmation_decided'::text, 'partner_application'::text, 'billing_failed'::text, 'company_suspended'::text, 'consult_assigned'::text, 'work_invited'::text, 'work_registration'::text, 'work_assigned'::text, 'work_schedule'::text, 'ledger_pending'::text, 'ledger_returned'::text, 'assistant_brief'::text, 'ledger_notice'::text, 'as_request'::text, 'production_recommended'::text, 'production_offered'::text, 'production_answered'::text, 'production_cancelled'::text, 'work_link_request'::text, 'work_reply'::text, 'work_report'::text, 'system_check_failed'::text, 'stock_band_low'::text, 'trial_ending'::text, 'biz_cert_review'::text, 'biz_cert_decided'::text, 'as_factory'::text, 'install_change'::text, 'topup_charged'::text, 'topup_auto_stopped'::text, 'topup_expiring'::text, 'production_stage'::text, 'production_install'::text]));

-- =============================================
-- 0088 — 제작 의뢰 「제작 대기」(held) · 제작 시작
--
--   2026-12-02 대표님: 「플래너에서 바로 제작 의뢰 … 제작에서 먼저 받아 볼수 있고, 계약금을 받고,
--   영업사원이 제작 시작(계약금 완료) 시동 걸면 제작 의뢰 되도록」.
--   지금까지는 계약금 받은 날을 적어야 의뢰를 냈다 (2026-11-23). 이제는 계약금 전에도 의뢰를 내고,
--   고른 팩토리가 「미리 받기」로 설계를 먼저 받아 본다 (held). 계약금 뒤 영업 사원이 「제작 시작」을 누르면
--   그때 받음(accepted) — 팩토리 프로젝트 · 정식 설계 사본이 생긴다 (workflow-api production-requests/*).
--
-- 바꾸는 것
--   1) production_requests
--        status           + held 「제작 대기」 (chosen → held → accepted | declined | cancelled)
--        preview_draft_id 팩토리 쪽 미리 보기 설계 사본 id (held 일 때 한 번 — 정식 사본 factory_draft_id 는 accepted 때 그대로)
--        factory_check    고른 팩토리는 held 에도 있다. 팩토리 프로젝트 · 정식 사본은 accepted 만 (그대로)
--        지킴이            새 차례 · 팩토리 프로젝트 · 정식 사본은 chosen | held → accepted 때 · 미리 보기 사본은 held 에서 한 번
--   2) production_recommendations 지킴이 (0055 본문 그대로 — 예상 가격대 · 제작 기간도 추천 내용)
--        팩토리 답은 한 번 — 다만 「받음(accepted)」으로 미리 받은 줄을, 그 의뢰가 제작 대기에서 못 받음(declined)으로
--        돌아간 뒤 declined 로 한 번 고칠 수 있다 (제작 대기 중에 팩토리가 못 받게 됐을 때 — 본사가 다시 추천한다).
--
-- 바꾸지 않는 것
--   표 권한 · 정책 (둘 다 service_role 만), 열린 의뢰 유니크(받음 · 거둠 전 — held 도 열린 의뢰다), 추천 줄의 칸 · 기한(24시간),
--   앱 알림 종류 (미리 받음은 production_answered, 제작 시작은 production_offered 를 그대로 쓴다 — 글만 다르다).
--   chosen → accepted 는 그대로 된다 (이 번호 적용 전 워커의 받기 — 적용 뒤 워커는 held 를 거친다).
--
-- 다시 돌려도 된다.
-- =============================================

-- 1) 의뢰 ---------------------------------------------------------------------------------
ALTER TABLE public.production_requests ADD COLUMN IF NOT EXISTS preview_draft_id text;

ALTER TABLE public.production_requests DROP CONSTRAINT IF EXISTS production_requests_preview_draft_check;
ALTER TABLE public.production_requests
    ADD CONSTRAINT production_requests_preview_draft_check CHECK (preview_draft_id IS NULL OR preview_draft_id ~ '^[A-Za-z0-9][A-Za-z0-9-]{3,80}$'::text);

ALTER TABLE public.production_requests DROP CONSTRAINT IF EXISTS production_requests_status_check;
ALTER TABLE public.production_requests
    ADD CONSTRAINT production_requests_status_check CHECK (status = ANY (ARRAY['submitted'::text, 'recommending'::text, 'recommended'::text, 'chosen'::text, 'held'::text, 'accepted'::text, 'declined'::text, 'expired'::text, 'cancelled'::text]));

ALTER TABLE public.production_requests DROP CONSTRAINT IF EXISTS production_requests_factory_check;
ALTER TABLE public.production_requests
    ADD CONSTRAINT production_requests_factory_check CHECK (((status = ANY (ARRAY['chosen'::text, 'held'::text, 'accepted'::text, 'declined'::text, 'expired'::text])) = (factory_company_id IS NOT NULL))
        AND (factory_project_id IS NULL OR status = 'accepted'::text)
        AND (factory_draft_id IS NULL OR status = 'accepted'::text));

COMMENT ON TABLE public.production_requests IS 'Manager 업체 제작 의뢰 — 본사 추천 → Manager 고름 → 팩토리 24시간 안에 미리 받기(제작 대기) → 계약금 뒤 Manager 제작 시작 (2026-11-08 · 2026-12-02 대표님 결정). 상태 submitted → recommending → recommended → chosen → held → accepted | declined | expired (declined · expired → recommended), accepted 전 cancelled. 쓰기는 service_role 만, 지우지 않는다';
COMMENT ON COLUMN public.production_requests.factory_company_id IS '고른 팩토리 — chosen · held · accepted · declined · expired 일 때만 (다시 추천 · 거두면 비운다)';
COMMENT ON COLUMN public.production_requests.preview_draft_id IS '고른 팩토리 쪽 미리 보기 설계 사본 id — 제작 대기(held)에서 한 번. 정식 사본(factory_draft_id)은 제작 시작(accepted) 때 그때의 설계로 따로 만든다 (0088)';

-- 지킴이 — 0050 그대로 + 제작 대기(held) 차례 · 미리 보기 사본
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
  IF OLD.status IN ('accepted', 'cancelled') THEN
    -- 끝난 의뢰 — 받은 팩토리의 설계 사본을 한 번 적는 것만 된다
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

COMMENT ON FUNCTION public.production_requests_guard() IS '제작 의뢰 지킴이 — 의뢰 내용 그대로, 상태 차례(submitted → recommending → recommended → chosen → held → accepted | declined | expired, declined · expired → recommended, accepted 전 cancelled), 차례는 추천 때만, 미리 보기 사본은 제작 대기에서 한 번, 상태 바뀐 때를 찍는다 (0050 · 0088)';

REVOKE ALL ON FUNCTION public.production_requests_guard() FROM PUBLIC, anon, authenticated, service_role;

-- 2) 추천 줄 지킴이 — 0055 본문(0050 + 예상 가격대 · 제작 기간) 그대로 + 미리 받은 줄(accepted)을 제작 대기에서 못 받음(declined)으로 한 번
CREATE OR REPLACE FUNCTION public.production_recommendations_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_round integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT r.round INTO v_round FROM public.production_requests r WHERE r.id = NEW.request_id;
    IF v_round IS NULL OR NEW.round <= v_round THEN
      RAISE EXCEPTION 'production_recommendations: 새 추천은 의뢰의 다음 차례로만 넣습니다' USING ERRCODE = '22023';
    END IF;
    IF NEW.chosen OR NEW.response IS NOT NULL OR NEW.reason IS NOT NULL OR NEW.responded_by IS NOT NULL THEN
      RAISE EXCEPTION 'production_recommendations: 새 추천은 고르기 · 답 없이 넣습니다' USING ERRCODE = '22023';
    END IF;
    NEW.chosen_at := NULL;
    NEW.expires_at := NULL;
    NEW.responded_at := NULL;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.request_id, NEW.company_id, NEW.round, NEW.rank, NEW.note, NEW.price_min, NEW.price_max, NEW.lead_days, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.request_id, OLD.company_id, OLD.round, OLD.rank, OLD.note, OLD.price_min, OLD.price_max, OLD.lead_days, OLD.created_at)
     OR (NEW.created_by IS NOT NULL AND NEW.created_by IS DISTINCT FROM OLD.created_by)
     OR (NEW.responded_by IS NOT NULL AND NEW.responded_by IS DISTINCT FROM OLD.responded_by
         AND NEW.response IS NOT DISTINCT FROM OLD.response) THEN
    RAISE EXCEPTION 'production_recommendations: 추천 내용은 바꿀 수 없습니다' USING ERRCODE = '22023';
  END IF;
  IF NEW.chosen IS DISTINCT FROM OLD.chosen THEN
    IF OLD.chosen THEN
      RAISE EXCEPTION 'production_recommendations: 고른 줄은 되돌릴 수 없습니다' USING ERRCODE = '22023';
    END IF;
    NEW.chosen_at := now();
    NEW.expires_at := now() + interval '24 hours';
  ELSIF (NEW.chosen_at, NEW.expires_at) IS DISTINCT FROM (OLD.chosen_at, OLD.expires_at) THEN
    RAISE EXCEPTION 'production_recommendations: 고른 때 · 기한은 고를 때만 찍힌다' USING ERRCODE = '22023';
  END IF;
  IF NEW.response IS DISTINCT FROM OLD.response THEN
    IF OLD.response IS NOT NULL THEN
      -- 미리 받은 줄 — 그 의뢰가 제작 대기에서 못 받음으로 돌아간 뒤에만 declined 로 (0088)
      IF NOT (OLD.response = 'accepted' AND NEW.response = 'declined'
              AND EXISTS (SELECT 1 FROM public.production_requests r
                          WHERE r.id = NEW.request_id AND r.round = NEW.round
                            AND r.factory_company_id = NEW.company_id AND r.status = 'declined')) THEN
        RAISE EXCEPTION 'production_recommendations: 팩토리 답은 한 번만 적습니다' USING ERRCODE = '22023';
      END IF;
    END IF;
    NEW.responded_at := now();
  ELSIF NEW.responded_at IS DISTINCT FROM OLD.responded_at OR NEW.reason IS DISTINCT FROM OLD.reason THEN
    RAISE EXCEPTION 'production_recommendations: 답한 때 · 사유는 답할 때만 적습니다' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.production_recommendations_guard() IS '제작 의뢰 추천 지킴이 — 새 추천은 의뢰의 다음 차례로만 · 고르기 · 답 없이, 추천 내용(소개 · 예상 가격대 · 제작 기간 포함) 그대로, 고르기 · 답은 한 번(미리 받은 줄은 제작 대기에서 못 받음으로 한 번 더), 고른 때 · 기한(+24시간) · 답한 때는 여기서 찍는다 (0050 · 0055 · 0088)';

REVOKE ALL ON FUNCTION public.production_recommendations_guard() FROM PUBLIC, anon, authenticated, service_role;

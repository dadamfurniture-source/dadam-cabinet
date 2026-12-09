-- =============================================
-- 0104 — 제작 의뢰: 제작 시작 전에 설치일이 바뀌면 그 팩토리에 다시 묻는다
--
--   2026-12-08 대표님: 「설치일에 따라 팩토리 상황에 대한 제작의뢰 승인 여부 달라질 수 있으니 제작의뢰 전 설치일 확정 해야할 듯.」
--   답 (질문 창): 「의뢰 창에서 필수」 · 「제작 시작 전이면 다시 답」 — 제작 대기(held) 중에 설치일이 바뀌면
--   그 팩토리에 다시 묻고(24시간 · 못 받음이면 본사로), 제작 시작(accepted) 뒤에는 알림만 (지금 그대로).
--   1단계(의뢰 때 설치일 꼭 — 서버 #2016)는 DB 를 바꾸지 않았다. 이 번호는 2단계다.
--
-- 바꾸는 것
--   1) production_requests
--        wanted_done_date   (의뢰의 설치일) 받기 · 거두기 전이면 바뀔 수 있다 — 바뀌면 install_changed_at 을 지킴이가 찍는다.
--                           받은(accepted) · 거둔(cancelled) 의뢰는 그대로 못 바꾼다.
--        install_changed_at 새 칸 — 설치일이 마지막으로 바뀐 때 (지킴이만 찍는다, 보낸 값은 무시)
--        상태 차례          + held → chosen : 같은 바꾸기에서 설치일이 바뀔 때만 (다시 묻기)
--   2) production_recommendations 지킴이 (0088 본문 그대로)
--        다시 묻기 — 그 의뢰가 이 줄의 팩토리 · 차례로 chosen 이고 설치일이 이 줄을 고른 때보다 뒤에 바뀌었으면
--        고른 때 · 기한을 한 번 새로 찍고(지금 · 지금 + 24시간), 미리 받은 답(accepted)을 비운다.
--        새로 찍은 뒤에는 설치일이 다시 바뀌기 전까지 또 못 한다.
--
-- 바꾸지 않는 것
--   표 권한 · 정책 (둘 다 service_role 만), 다른 칸 규칙 (0050 · 0088 · 0097), 미리 보기 사본 칸(한 번 적고 그대로 —
--   다시 미리 받아도 같은 사본), 추천 내용 · 답 기한 길이(24시간), 알림 종류.
--
-- 다시 돌려도 된다.
-- =============================================

-- 1) 의뢰 ---------------------------------------------------------------------------------
ALTER TABLE public.production_requests ADD COLUMN IF NOT EXISTS install_changed_at timestamp with time zone;

COMMENT ON COLUMN public.production_requests.wanted_done_date IS '설치일 — 의뢰를 낼 때 꼭 (2026-12-08). 받기 · 거두기 전에는 설치 일정을 옮기면 같이 바뀐다 (0104)';
COMMENT ON COLUMN public.production_requests.install_changed_at IS '설치일이 마지막으로 바뀐 때 — 지킴이가 찍는다. 고른 팩토리에 다시 묻는 기준 (0104)';

-- 지킴이 — 0097 그대로 + 설치일 바꾸기 · 제작 대기에서 다시 묻기(held → chosen)
CREATE OR REPLACE FUNCTION public.production_requests_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF (NEW.id, NEW.company_id, NEW.draft_id, NEW.draft_rev, NEW.design_id, NEW.project_id, NEW.item, NEW.note,
      NEW.sido, NEW.gugun, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.company_id, OLD.draft_id, OLD.draft_rev, OLD.design_id, OLD.project_id, OLD.item, OLD.note,
      OLD.sido, OLD.gugun, OLD.created_at)
     OR (NEW.created_by IS NOT NULL AND NEW.created_by IS DISTINCT FROM OLD.created_by) THEN
    RAISE EXCEPTION 'production_requests: 의뢰 내용은 바꿀 수 없습니다' USING ERRCODE = '22023';
  END IF;
  -- 설치일 — 받기 · 거두기 전에만, 비울 수 없다. 바뀐 때는 지킴이가 찍는다 (0104)
  NEW.install_changed_at := OLD.install_changed_at;
  IF NEW.wanted_done_date IS DISTINCT FROM OLD.wanted_done_date THEN
    IF OLD.status IN ('accepted', 'cancelled') OR NEW.wanted_done_date IS NULL THEN
      RAISE EXCEPTION 'production_requests: 설치일은 받기 · 거두기 전에만 바꿉니다' USING ERRCODE = '22023';
    END IF;
    NEW.install_changed_at := now();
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
            -- 다시 묻기 — 제작 대기 중 설치일이 바뀐 바로 그 바꾸기에서만 (0104)
            OR (OLD.status = 'held' AND NEW.status = 'chosen' AND NEW.wanted_done_date IS DISTINCT FROM OLD.wanted_done_date)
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

COMMENT ON FUNCTION public.production_requests_guard() IS '제작 의뢰 지킴이 — 의뢰 내용 그대로(설치일은 받기 · 거두기 전에만 바뀌고 바뀐 때를 찍는다), 상태 차례(submitted → recommending → recommended → chosen → held → accepted | declined | expired, declined · expired → recommended, 설치일이 바뀌면 held → chosen, accepted 전 cancelled), 차례는 추천 때만, 미리 보기 사본은 제작 대기에서 한 번, 상태 바뀐 때를 찍는다, 받은 뒤 진행 단계는 앞으로만 · 때는 지킴이가 찍는다 (0050 · 0088 · 0097 · 0104)';

REVOKE ALL ON FUNCTION public.production_requests_guard() FROM PUBLIC, anon, authenticated, service_role;

-- 2) 추천 줄 지킴이 — 0088 본문 그대로 + 설치일이 바뀐 뒤 다시 묻기
CREATE OR REPLACE FUNCTION public.production_recommendations_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  v_round integer;
  v_reask boolean := false;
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
  -- 다시 묻기 (0104) — 이 줄을 고른 뒤에 설치일이 바뀌었고, 의뢰가 이 팩토리 · 차례로 답을 기다린다
  IF OLD.chosen AND NEW.chosen THEN
    v_reask := EXISTS (SELECT 1 FROM public.production_requests r
                       WHERE r.id = NEW.request_id AND r.round = NEW.round
                         AND r.factory_company_id = NEW.company_id AND r.status = 'chosen'
                         AND r.install_changed_at IS NOT NULL AND r.install_changed_at >= OLD.chosen_at);
  END IF;
  IF NEW.chosen IS DISTINCT FROM OLD.chosen THEN
    IF OLD.chosen THEN
      RAISE EXCEPTION 'production_recommendations: 고른 줄은 되돌릴 수 없습니다' USING ERRCODE = '22023';
    END IF;
    NEW.chosen_at := now();
    NEW.expires_at := now() + interval '24 hours';
  ELSIF (NEW.chosen_at, NEW.expires_at) IS DISTINCT FROM (OLD.chosen_at, OLD.expires_at) THEN
    IF NOT v_reask THEN
      RAISE EXCEPTION 'production_recommendations: 고른 때 · 기한은 고를 때만 찍힌다' USING ERRCODE = '22023';
    END IF;
    NEW.chosen_at := now();
    NEW.expires_at := now() + interval '24 hours';
  END IF;
  IF NEW.response IS DISTINCT FROM OLD.response THEN
    IF NEW.response IS NULL AND OLD.response = 'accepted' AND v_reask THEN
      -- 미리 받은 답을 비운다 — 다시 답을 기다린다 (0104)
      NEW.reason := NULL;
      NEW.responded_by := NULL;
      NEW.responded_at := NULL;
      RETURN NEW;
    END IF;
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

COMMENT ON FUNCTION public.production_recommendations_guard() IS '제작 의뢰 추천 지킴이 — 새 추천은 의뢰의 다음 차례로만 · 고르기 · 답 없이, 추천 내용(소개 · 예상 가격대 · 제작 기간 포함) 그대로, 고르기 · 답은 한 번(미리 받은 줄은 제작 대기에서 못 받음으로 한 번 더), 고른 때 · 기한(+24시간) · 답한 때는 여기서 찍는다, 고른 뒤 설치일이 바뀌면 고른 때 · 기한을 한 번 새로 찍고 미리 받은 답을 비운다 (0050 · 0055 · 0088 · 0104)';

REVOKE ALL ON FUNCTION public.production_recommendations_guard() FROM PUBLIC, anon, authenticated, service_role;

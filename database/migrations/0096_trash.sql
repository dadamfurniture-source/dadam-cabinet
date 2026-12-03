-- =============================================
-- 0096 — 휴지통 (프로젝트 · 설계 지우기 → 30일 보관 → 지움)
--
--   2026-12-03 대표님: 「휴지통 만들어서 설계 삭제, 프로젝트 삭제 만들고, 삭제하면 30일 동안 휴지통에 보관하도록 하고 삭제」.
--   같은 날 고르신 것:
--     · 수주 · 제작 의뢰가 생긴 프로젝트도 지울 수 있다 — 사유서(trash_reason)를 쓴다. 30일 뒤에는 프로젝트를 숨긴 채
--       수주 · 수금 기록은 남긴다 (완전히 지우지 못함 — 표가 RESTRICT 로 잡고 있다).
--     · 프로젝트를 지우면 그 안의 설계도 같이 휴지통 · 같이 되살림 (planner_drafts.trashed_project_id).
--     · 30일 뒤 지울 때 이미 모은 학습 자료(planner_draft_learn · 유전체 패널)는 남긴다.
--
-- 바꾸는 것
--   projects        trashed_at · trashed_by · trash_reason · purge_after · purged_at
--                   휴지통에 넣으면 purge_after = trashed_at + 30일 (DB 가 정한다). 되살리면 다섯 칸이 빈다.
--                   purged_at = 30일이 지나 지운 때 — 기록이 남는 프로젝트만 이 줄로 남는다(숨김, 되살리지 못함).
--                   기록이 없는 프로젝트는 줄째 지운다 (워커 company-trash.js runTrashPurge).
--   planner_drafts  purge_after · purged_at · trashed_by · trashed_project_id
--                   「버리기」(discarded_at)가 곧 휴지통이다. 버리면 purge_after = discarded_at + 30일,
--                   그 안에는 되살릴 수 있다(discarded_at 을 비움). 30일 뒤 지울 때는 내용(이름 · 설계 · 요약 · 앱 상태)을
--                   비우고 purged_at 을 찍는다 — 줄은 학습 자료 · 제작 의뢰가 RESTRICT 로 잡고 있어 남는다.
--                   이 번호 전에 버린 설계는 적용한 때부터 30일 (purge_after = now() + 30일).
--   고객 읽기 정책   projects_customer_read — 휴지통 · 지운 프로젝트는 고객에게 보이지 않는다.
--
-- 바꾸지 않는 것
--   표 권한, 다른 정책, 다른 표의 외래 키 (수주 · 제작 의뢰 · A/S 의 RESTRICT 그대로), 플래너 설계의 rev 규칙.
--
-- 다시 돌려도 된다.
-- =============================================

-- 1) 프로젝트 -----------------------------------------------------------------------
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS trashed_at timestamp with time zone;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS trashed_by uuid;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS trash_reason text;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS purge_after timestamp with time zone;
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS purged_at timestamp with time zone;

ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_trashed_by_fkey;
ALTER TABLE public.projects
    ADD CONSTRAINT projects_trashed_by_fkey FOREIGN KEY (trashed_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_trash_check;
ALTER TABLE public.projects
    ADD CONSTRAINT projects_trash_check CHECK (
        ((trashed_at IS NULL) = (purge_after IS NULL))
        AND (purged_at IS NULL OR trashed_at IS NOT NULL)
        AND (trashed_at IS NOT NULL OR (trash_reason IS NULL AND trashed_by IS NULL))
        AND (trash_reason IS NULL OR length(trash_reason) BETWEEN 1 AND 500)
    );

COMMENT ON COLUMN public.projects.trashed_at IS '휴지통에 넣은 때 — 있으면 목록에서 빠진다. 되살리면 빈다 (0096)';
COMMENT ON COLUMN public.projects.trashed_by IS '휴지통에 넣은 사람 (0096)';
COMMENT ON COLUMN public.projects.trash_reason IS '지운 까닭(사유서) — 수주 · 제작 의뢰가 있는 프로젝트는 워커가 꼭 받는다, 500자까지 (0096)';
COMMENT ON COLUMN public.projects.purge_after IS '이때부터 지운다 = trashed_at + 30일. DB 가 정한다 (0096)';
COMMENT ON COLUMN public.projects.purged_at IS '30일이 지나 지운 때 — 수주 · 수금 기록이 남는 프로젝트만 숨긴 채 이 줄로 남는다. 되살리지 못한다 (0096)';

CREATE OR REPLACE FUNCTION public.projects_trash_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF (NEW.trashed_at, NEW.trashed_by, NEW.trash_reason, NEW.purge_after, NEW.purged_at) IS DISTINCT FROM (NULL::timestamptz, NULL::uuid, NULL::text, NULL::timestamptz, NULL::timestamptz) THEN
      RAISE EXCEPTION 'projects: 새 프로젝트는 휴지통에 넣은 채 만들 수 없습니다' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;
  -- 지운(purged) 프로젝트 — 휴지통 칸은 그대로 (사람이 지워져 trashed_by 가 비는 것만)
  IF OLD.purged_at IS NOT NULL THEN
    IF (NEW.trashed_at, NEW.trash_reason, NEW.purge_after, NEW.purged_at) IS DISTINCT FROM (OLD.trashed_at, OLD.trash_reason, OLD.purge_after, OLD.purged_at)
       OR (NEW.trashed_by IS NOT NULL AND NEW.trashed_by IS DISTINCT FROM OLD.trashed_by) THEN
      RAISE EXCEPTION 'projects: 지운 프로젝트는 되살리거나 바꿀 수 없습니다' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.trashed_at IS NULL THEN
    IF NEW.purged_at IS NOT NULL THEN
      RAISE EXCEPTION 'projects: 휴지통을 거치지 않고 지울 수 없습니다' USING ERRCODE = '22023';
    END IF;
    IF NEW.trashed_at IS NULL THEN
      -- 휴지통 밖 — 휴지통 칸은 비어 있다
      NEW.trashed_by := NULL;
      NEW.trash_reason := NULL;
      NEW.purge_after := NULL;
      RETURN NEW;
    END IF;
    -- 휴지통에 넣기 — 지울 날은 DB 가 정한다
    NEW.purge_after := NEW.trashed_at + interval '30 days';
    RETURN NEW;
  END IF;
  -- 휴지통 안
  IF NEW.trashed_at IS NULL THEN
    -- 되살리기 — 지울 날 전까지만
    IF now() >= OLD.purge_after THEN
      RAISE EXCEPTION 'projects: 보관 30일이 지나 되살릴 수 없습니다' USING ERRCODE = '22023';
    END IF;
    NEW.trashed_by := NULL;
    NEW.trash_reason := NULL;
    NEW.purge_after := NULL;
    NEW.purged_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.trashed_at IS DISTINCT FROM OLD.trashed_at OR NEW.purge_after IS DISTINCT FROM OLD.purge_after
     OR NEW.trash_reason IS DISTINCT FROM OLD.trash_reason
     OR (NEW.trashed_by IS NOT NULL AND NEW.trashed_by IS DISTINCT FROM OLD.trashed_by) THEN
    RAISE EXCEPTION 'projects: 휴지통에 넣은 때 · 지울 날 · 사유는 바꿀 수 없습니다' USING ERRCODE = '22023';
  END IF;
  IF NEW.purged_at IS NOT NULL AND now() < OLD.purge_after THEN
    RAISE EXCEPTION 'projects: 보관 30일이 지나야 지웁니다' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.projects_trash_guard() IS '프로젝트 휴지통 지킴이 — 넣으면 지울 날 = 30일 뒤, 그 전에만 되살림, 지울 날 뒤에만 지움 표시, 지운 것은 그대로 (0096)';

REVOKE ALL ON FUNCTION public.projects_trash_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_projects_trash_guard ON public.projects;
CREATE TRIGGER trg_projects_trash_guard BEFORE INSERT OR UPDATE ON public.projects
    FOR EACH ROW EXECUTE FUNCTION public.projects_trash_guard();

CREATE INDEX IF NOT EXISTS idx_projects_trash ON public.projects USING btree (company_id, trashed_at DESC)
    WHERE (trashed_at IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_projects_purge ON public.projects USING btree (purge_after)
    WHERE (trashed_at IS NOT NULL AND purged_at IS NULL);

-- 고객 읽기 — 휴지통 · 지운 프로젝트는 빼고
DROP POLICY IF EXISTS projects_customer_read ON public.projects;
CREATE POLICY projects_customer_read ON public.projects
    FOR SELECT
    TO authenticated
    USING (customer_id IN (SELECT public.my_customer_ids()) AND trashed_at IS NULL);

-- 2) 플래너 설계 -----------------------------------------------------------------------
ALTER TABLE public.planner_drafts ADD COLUMN IF NOT EXISTS purge_after timestamp with time zone;
ALTER TABLE public.planner_drafts ADD COLUMN IF NOT EXISTS purged_at timestamp with time zone;
ALTER TABLE public.planner_drafts ADD COLUMN IF NOT EXISTS trashed_by uuid;
ALTER TABLE public.planner_drafts ADD COLUMN IF NOT EXISTS trashed_project_id uuid;

ALTER TABLE public.planner_drafts DROP CONSTRAINT IF EXISTS planner_drafts_trashed_by_fkey;
ALTER TABLE public.planner_drafts
    ADD CONSTRAINT planner_drafts_trashed_by_fkey FOREIGN KEY (trashed_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.planner_drafts DROP CONSTRAINT IF EXISTS planner_drafts_trashed_project_fkey;
ALTER TABLE public.planner_drafts
    ADD CONSTRAINT planner_drafts_trashed_project_fkey FOREIGN KEY (trashed_project_id) REFERENCES public.projects(id) ON DELETE SET NULL;

-- 이 번호 전에 버린 설계 — 적용한 때부터 30일 (옛 지킴이는 이 칸을 보지 않는다)
UPDATE public.planner_drafts SET purge_after = now() + interval '30 days'
 WHERE discarded_at IS NOT NULL AND purge_after IS NULL;

ALTER TABLE public.planner_drafts DROP CONSTRAINT IF EXISTS planner_drafts_trash_check;
ALTER TABLE public.planner_drafts
    ADD CONSTRAINT planner_drafts_trash_check CHECK (
        ((discarded_at IS NULL) = (purge_after IS NULL))
        AND (purged_at IS NULL OR discarded_at IS NOT NULL)
        AND (discarded_at IS NOT NULL OR (trashed_by IS NULL AND trashed_project_id IS NULL))
    );

COMMENT ON COLUMN public.planner_drafts.purge_after IS '휴지통(버림)에서 지울 날 = discarded_at + 30일. DB 가 정한다 (0096)';
COMMENT ON COLUMN public.planner_drafts.purged_at IS '30일이 지나 내용을 비운 때 — 줄은 학습 자료 · 제작 의뢰 때문에 남는다. 되살리지 못한다 (0096)';
COMMENT ON COLUMN public.planner_drafts.trashed_by IS '휴지통에 넣은 사람 (0096)';
COMMENT ON COLUMN public.planner_drafts.trashed_project_id IS '프로젝트와 같이 휴지통에 간 설계 — 그 프로젝트를 되살리면 같이 돌아온다 (0096)';

CREATE OR REPLACE FUNCTION public.planner_drafts_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF (NEW.company_id, NEW.id, NEW.created_at) IS DISTINCT FROM (OLD.company_id, OLD.id, OLD.created_at)
     OR (NEW.created_by IS NOT NULL AND NEW.created_by IS DISTINCT FROM OLD.created_by) THEN
    RAISE EXCEPTION 'planner_drafts: 설계 열쇠 · 만든 사람 · 만든 때는 바꿀 수 없습니다' USING ERRCODE = '22023';
  END IF;
  IF OLD.discarded_at IS NOT NULL THEN
    -- 지운(purged) 설계 — 사람이 지워져 사람 칸이 비는 것(ON DELETE SET NULL) · 프로젝트가 지워져 칸이 비는 것만
    IF OLD.purged_at IS NOT NULL THEN
      IF (NEW.name, NEW.item, NEW.model, NEW.rev, NEW.summary, NEW.app_state, NEW.discarded_at, NEW.purge_after, NEW.purged_at)
         IS DISTINCT FROM (OLD.name, OLD.item, OLD.model, OLD.rev, OLD.summary, OLD.app_state, OLD.discarded_at, OLD.purge_after, OLD.purged_at)
         OR (NEW.updated_by IS NOT NULL AND NEW.updated_by IS DISTINCT FROM OLD.updated_by)
         OR (NEW.trashed_by IS NOT NULL AND NEW.trashed_by IS DISTINCT FROM OLD.trashed_by)
         OR (NEW.trashed_project_id IS NOT NULL AND NEW.trashed_project_id IS DISTINCT FROM OLD.trashed_project_id) THEN
        RAISE EXCEPTION 'planner_drafts: 지운 설계는 되살리거나 바꿀 수 없습니다' USING ERRCODE = '22023';
      END IF;
      RETURN NEW;
    END IF;
    -- 되살리기 — 지울 날 전까지만, 내용은 그대로
    IF NEW.discarded_at IS NULL THEN
      IF now() >= OLD.purge_after THEN
        RAISE EXCEPTION 'planner_drafts: 보관 30일이 지나 되살릴 수 없습니다' USING ERRCODE = '22023';
      END IF;
      IF (NEW.name, NEW.item, NEW.model, NEW.rev, NEW.summary, NEW.app_state, NEW.purged_at)
         IS DISTINCT FROM (OLD.name, OLD.item, OLD.model, OLD.rev, OLD.summary, OLD.app_state, OLD.purged_at) THEN
        RAISE EXCEPTION 'planner_drafts: 되살릴 때 내용은 그대로입니다' USING ERRCODE = '22023';
      END IF;
      NEW.purge_after := NULL;
      NEW.trashed_by := NULL;
      NEW.trashed_project_id := NULL;
      NEW.updated_at := now();
      RETURN NEW;
    END IF;
    -- 지우기 — 지울 날 뒤에 한 번, 내용을 비운다 (고친 차례 · 버린 때 · 지울 날은 그대로)
    IF NEW.purged_at IS NOT NULL THEN
      IF now() < OLD.purge_after THEN
        RAISE EXCEPTION 'planner_drafts: 보관 30일이 지나야 지웁니다' USING ERRCODE = '22023';
      END IF;
      IF (NEW.rev, NEW.discarded_at, NEW.purge_after) IS DISTINCT FROM (OLD.rev, OLD.discarded_at, OLD.purge_after) THEN
        RAISE EXCEPTION 'planner_drafts: 지울 때 고친 차례 · 버린 때 · 지울 날은 그대로입니다' USING ERRCODE = '22023';
      END IF;
      RETURN NEW;
    END IF;
    -- 그 밖에는 그대로 (사람 칸이 비는 것 · 같이 간 프로젝트가 지워져 칸이 비는 것만)
    IF (NEW.name, NEW.item, NEW.model, NEW.rev, NEW.summary, NEW.app_state, NEW.discarded_at, NEW.purge_after)
       IS DISTINCT FROM (OLD.name, OLD.item, OLD.model, OLD.rev, OLD.summary, OLD.app_state, OLD.discarded_at, OLD.purge_after)
       OR (NEW.updated_by IS NOT NULL AND NEW.updated_by IS DISTINCT FROM OLD.updated_by)
       OR (NEW.trashed_by IS NOT NULL AND NEW.trashed_by IS DISTINCT FROM OLD.trashed_by)
       OR (NEW.trashed_project_id IS NOT NULL AND NEW.trashed_project_id IS DISTINCT FROM OLD.trashed_project_id) THEN
      RAISE EXCEPTION 'planner_drafts: 버린 설계는 바뀌지 않습니다 — 되살린 뒤 고쳐 주세요' USING ERRCODE = '22023';
    END IF;
    RETURN NEW;
  END IF;
  -- 살아 있는 설계
  IF NEW.purged_at IS NOT NULL THEN
    RAISE EXCEPTION 'planner_drafts: 휴지통을 거치지 않고 지울 수 없습니다' USING ERRCODE = '22023';
  END IF;
  IF NEW.discarded_at IS NOT NULL THEN
    -- 버리기(휴지통) — 지울 날은 DB 가 정한다
    NEW.purge_after := NEW.discarded_at + interval '30 days';
  ELSE
    NEW.purge_after := NULL;
    NEW.trashed_by := NULL;
    NEW.trashed_project_id := NULL;
  END IF;
  IF NEW.model IS DISTINCT FROM OLD.model AND NEW.rev <> OLD.rev + 1 THEN
    RAISE EXCEPTION 'planner_drafts: 내용이 바뀌면 고친 차례(rev)는 하나 오른다 (% -> %)', OLD.rev, NEW.rev USING ERRCODE = '22023';
  END IF;
  IF NEW.model IS NOT DISTINCT FROM OLD.model AND NEW.rev <> OLD.rev THEN
    RAISE EXCEPTION 'planner_drafts: 내용이 그대로면 고친 차례(rev)도 그대로다' USING ERRCODE = '22023';
  END IF;
  IF NEW IS DISTINCT FROM OLD THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.planner_drafts_guard() IS '플래너 설계 초안 지킴이 — 열쇠 · 만든 사람 · 만든 때 그대로, 내용이 바뀌면 rev + 1, 버리면(휴지통) 지울 날 30일 뒤 · 그 전에만 되살림 · 지울 날 뒤에 내용 비움, 고친 때를 찍는다 (0046 · 0096)';

CREATE INDEX IF NOT EXISTS idx_planner_drafts_trash ON public.planner_drafts USING btree (company_id, discarded_at DESC)
    WHERE (discarded_at IS NOT NULL AND purged_at IS NULL);
CREATE INDEX IF NOT EXISTS idx_planner_drafts_purge ON public.planner_drafts USING btree (purge_after)
    WHERE (discarded_at IS NOT NULL AND purged_at IS NULL);

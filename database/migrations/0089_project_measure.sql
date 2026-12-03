-- =============================================
-- 0089 프로젝트 실측 치수 · 철거 확정 (2026-12-03 대표님 「견적 정확도 높이기」 1단계)
--
--   대표님이 정한 것 (2026-12-03 질문 창):
--     · 「철거는 실측 때 확정」 — 실측에서 기존 가구 길이(상부 · 하부 · 키큰장 · 붙박이장)를 적고 확정한다.
--       확정 전이면 견적에 「미확정」으로 적고 금액에서 뺀다. 「없음」이면 철거 줄 · 철거 지시서가 없다.
--     · 「실측과 설계가 어긋나면 확인서 발행을 막는다」 — 허용 차이는 생산 설정(기본 10mm, 대표님 답).
--     · 이미 나간 확인서 · 수주는 그대로 — 새 동결본부터 이 값을 쓴다 (동결본 견적에 쓴 실측을 같이 고정한다).
--
-- 바꾸는 것:
--   project_measures — 프로젝트마다 한 줄 (지금의 실측 치수). 실측 일정(project_visits 0079)과 따로 둔다:
--     일정은 끝나면 바뀌지 않지만(지킴이), 치수는 실측 뒤에 적고 다시 잴 때 고친다.
--     walls       벽마다 [{ name, length, ceiling, depth }] (mm, 12개까지 — 값 검사는 서버)
--     demolition  철거 — null = 미확정 · { state: 'none' } · { state: 'yes', upper_mm, lower_mm, tall_mm, wardrobe_mm, note }
--     confirmed_at · confirmed_by  마지막으로 적어 확정한 때 · 사람 (저장할 때마다 서버가 적는다)
--   프로젝트와 같은 업체의 줄만 ((project_id, company_id) 복합 FK). 프로젝트가 지워지면 같이 지워진다.
--
-- 읽기 · 쓰기: 정책이 없다 — 서버(service_role)만 쓰고 읽는다 (0079 project_visits 와 같은 결). 화면은 워커를 거쳐 본다.
-- 이미 있는 표 · 줄은 바뀌지 않는다. 다시 돌려도 된다.
-- =============================================

CREATE TABLE IF NOT EXISTS public.project_measures (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    company_id uuid NOT NULL,
    project_id uuid NOT NULL,
    walls jsonb DEFAULT '[]'::jsonb NOT NULL,
    demolition jsonb,
    confirmed_at timestamp with time zone,
    confirmed_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT project_measures_pkey PRIMARY KEY (id),
    CONSTRAINT project_measures_project_key UNIQUE (project_id),
    CONSTRAINT project_measures_walls_check CHECK ((jsonb_typeof(walls) = 'array'::text) AND (jsonb_array_length(walls) <= 12)),
    CONSTRAINT project_measures_demolition_check CHECK ((demolition IS NULL) OR ((jsonb_typeof(demolition) = 'object'::text) AND ((demolition ->> 'state'::text) = ANY (ARRAY['none'::text, 'yes'::text])))),
    CONSTRAINT project_measures_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id),
    CONSTRAINT project_measures_project_fkey FOREIGN KEY (project_id, company_id) REFERENCES public.projects(id, company_id) ON DELETE CASCADE,
    CONSTRAINT project_measures_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES auth.users(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.project_measures IS '프로젝트 실측 치수 · 철거 확정 (0089 · 2026-12-03 견적 정확도 1단계). 프로젝트마다 한 줄 — 벽 길이 · 천장 · 깊이, 철거(null 미확정 · none · yes + 부위 길이). 견적 · 확인서 · 철거 지시서가 읽는다. 서버만 쓰고 읽는다';
COMMENT ON COLUMN public.project_measures.walls IS '벽마다 [{ name, length, ceiling, depth }] mm — 12개까지';
COMMENT ON COLUMN public.project_measures.demolition IS '철거 — null 미확정 · { state: none } · { state: yes, upper_mm, lower_mm, tall_mm, wardrobe_mm, note }';

CREATE INDEX IF NOT EXISTS idx_project_measures_company ON public.project_measures USING btree (company_id);

-- 지킴이 — 어느 프로젝트의 줄인지는 바꾸지 않는다 · 고친 때는 여기서 찍는다
CREATE OR REPLACE FUNCTION public.project_measures_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.id, NEW.company_id, NEW.project_id, NEW.created_at)
       IS DISTINCT FROM (OLD.id, OLD.company_id, OLD.project_id, OLD.created_at) THEN
      RAISE EXCEPTION 'project_measures: 어느 프로젝트의 실측인지는 바꿀 수 없습니다' USING ERRCODE = '22023';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

COMMENT ON FUNCTION public.project_measures_guard() IS '프로젝트 실측 지킴이 — 어느 프로젝트의 줄인지는 바꾸지 않는다, 고친 때를 찍는다';

REVOKE ALL ON FUNCTION public.project_measures_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_project_measures_guard ON public.project_measures;
CREATE TRIGGER trg_project_measures_guard BEFORE INSERT OR UPDATE ON public.project_measures FOR EACH ROW EXECUTE FUNCTION public.project_measures_guard();

ALTER TABLE public.project_measures ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.project_measures FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.project_measures TO service_role;

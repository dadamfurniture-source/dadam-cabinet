-- 0103 — 프로젝트 책갈피 개편이 쓰는 칸 넷 (프로젝트 색 · 직접 받은 상담 · 실측 사진 위 선 · 부가세 미포함 계약)
--
-- 2026-12-08 대표님 「프로젝트 메뉴를 책갈피 형식으로 완전 개편」 + 태블릿 시험 수정사항 (가)
--   1) projects.color            프로젝트마다 색 띠 — 0 ~ 11 (앱의 --pj-c0 ~ 11). 서버가 진행 중인 것과 안 겹치게 고르고
--                                대표 · 실장이 바꾼다. 있는 프로젝트는 업체마다 만든 차례로 채운다
--   2) consultations.intake      전화 · 방문 · 소개로 팩토리가 직접 적은 상담 (phone · visit · referral). 홈페이지 신청은 비어 있다
--      consultations.created_by  그 상담을 적은 구성원
--   3) project_measures.marks    실측 사진 위에 그은 선 — 사진마다 [{ path, lines: [{ group, kind, mm, a, b }] }].
--                                벽 치수(walls) · 철거(demolition)는 서버가 이 선에서 뽑아 지금 칸에 그대로 적는다
--   4) orders.vat_included       부가세 미포함 계약 = false (계약 금액이 견적 합계 ÷ 1.1 — 부가세를 받지 않는 계약). 있는 수주는 모두 포함
-- 칸만 만든다 — 쓰는 코드는 칸이 없어도 돈다 (workflow-api 의 isMissingRelation 다시 읽기).
-- 다시 돌려도 같다 (열은 IF NOT EXISTS · 제약 · 정책은 지우고 다시 · 색은 빈 줄만 채운다).
-- 확인표: database/probes/0103-project-bookmark-columns.json

-- 1) 프로젝트 색 -------------------------------------------------------------------
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS color smallint;
ALTER TABLE public.projects DROP CONSTRAINT IF EXISTS projects_color_check;
ALTER TABLE public.projects
    ADD CONSTRAINT projects_color_check CHECK (color IS NULL OR (color >= 0 AND color <= 11));

COMMENT ON COLUMN public.projects.color IS '프로젝트 색 0 ~ 11 (앱 --pj-c0 ~ 11) — 서버가 진행 중인 것과 안 겹치게 고르고 대표 · 실장이 바꾼다. null = 아직 안 정함 (2026-12-08 책갈피 개편)';

-- 있는 프로젝트 — 업체마다 만든 차례로 0 ~ 11 을 돌려 가며 채운다 (빈 줄만).
-- 「고친 때」(updated_at)가 오늘로 바뀌지 않게 그 트리거만 이 문장 동안 끈다 — 같은 트랜잭션 안이라 실패하면 끈 것도 되돌아간다.
ALTER TABLE public.projects DISABLE TRIGGER trg_projects_touch;
UPDATE public.projects p
   SET color = r.c
  FROM (
        SELECT id, ((row_number() OVER (PARTITION BY company_id ORDER BY created_at, id) - 1) % 12)::smallint AS c
          FROM public.projects
       ) r
 WHERE r.id = p.id AND p.color IS NULL;
ALTER TABLE public.projects ENABLE TRIGGER trg_projects_touch;

-- 2) 직접 받은 상담 -----------------------------------------------------------------
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS intake text;
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS created_by uuid;
ALTER TABLE public.consultations DROP CONSTRAINT IF EXISTS consultations_intake_check;
ALTER TABLE public.consultations
    ADD CONSTRAINT consultations_intake_check CHECK (intake IS NULL OR intake = ANY (ARRAY['phone'::text, 'visit'::text, 'referral'::text]));
ALTER TABLE public.consultations DROP CONSTRAINT IF EXISTS consultations_created_by_fkey;
ALTER TABLE public.consultations
    ADD CONSTRAINT consultations_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.consultations.intake IS '팩토리가 직접 적은 상담의 받은 경로 — phone 전화 · visit 방문 · referral 소개. 홈페이지 신청은 null (2026-12-08)';
COMMENT ON COLUMN public.consultations.created_by IS '직접 적은 상담을 적은 구성원 — 홈페이지 신청은 null (2026-12-08)';

-- 넣기 정책: 받은 경로 · 적은 사람은 서버만 (0019 정책에 두 조건만 더함) — 홈페이지에서 넣는 상담이 직접 받은 상담인 척하지 못한다
DROP POLICY IF EXISTS "Users can insert consultations" ON public.consultations;
CREATE POLICY "Users can insert consultations" ON public.consultations
    FOR INSERT
    TO PUBLIC
    WITH CHECK ((((user_id IS NULL) OR (user_id = auth.uid())) AND public.consultation_generation_ok(generation_id) AND (notified_at IS NULL))
        AND company_id = (SELECT public.platform_company_id()) AND customer_id IS NULL AND project_id IS NULL
        AND origin_consultation_id IS NULL
        AND intake IS NULL AND created_by IS NULL);

-- 3) 실측 사진 위 선 ----------------------------------------------------------------
ALTER TABLE public.project_measures ADD COLUMN IF NOT EXISTS marks jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE public.project_measures DROP CONSTRAINT IF EXISTS project_measures_marks_check;
ALTER TABLE public.project_measures
    ADD CONSTRAINT project_measures_marks_check CHECK ((jsonb_typeof(marks) = 'array'::text) AND (jsonb_array_length(marks) <= 30) AND (octet_length(marks::text) <= 200000));

COMMENT ON COLUMN public.project_measures.marks IS '실측 사진 위 선 — 사진마다 [{ path, lines: [{ group, kind, mm, a: [x, y], b: [x, y] }] }], 30장 · 200KB 까지. 벽 · 철거 칸은 서버가 여기서 뽑아 적는다 (2026-12-08)';

-- 4) 부가세 미포함 계약 --------------------------------------------------------------
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS vat_included boolean DEFAULT true NOT NULL;

COMMENT ON COLUMN public.orders.vat_included IS '계약 금액에 부가세가 들었나 — false = 부가세를 받지 않는 계약 (금액 = 견적 합계 ÷ 1.1, 매출 계산에서 다시 나누지 않는다). 기본 true (2026-12-08)';

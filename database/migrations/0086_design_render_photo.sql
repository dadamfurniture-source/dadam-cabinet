-- =============================================
-- 0086 그림 종류 photo — 고객 확인서 「연출 사진」
--
--   2026-12-02 대표님 「고객확인서에는 플래너에서 사진으로 만들기 통해서 만들어진 사진도 같이 올라가나?」 →
--   「확인서에 연출사진 칸을 두고 넣어줘. 플래너에서 고른 사진만 넣어줘.」
--   간편 플래너가 「앱으로 보내기」 때 사진 창에서 고른 AI 연출 사진을 그림(renders)으로 같이 보낸다 — 버킷 renders 에 JPEG · PNG,
--   design_renders 에 kind photo 한 줄. 고객 확인서를 발행할 때 그 판의 사진을 고정해 「연출 사진」 칸에 싣는다.
--
-- 바꾸는 것:
--   design_renders.kind 에 photo — 일곱
--     front 3D 앞모습 · iso 입체도 · plan 상판 탑뷰 · module · layout 배치 평면 · inside 속 구조 정면도 · photo 연출 사진
--
-- 바꾸지 않는 것
--   렌더 표의 권한 · 정책 · 다른 칸 · 버킷 (renders 버킷은 종류 제한이 없다).
--
-- 0072 를 먼저 적용해야 한다. 다시 돌려도 된다.
-- =============================================

ALTER TABLE public.design_renders DROP CONSTRAINT IF EXISTS design_renders_kind_check;
ALTER TABLE public.design_renders
    ADD CONSTRAINT design_renders_kind_check CHECK (kind = ANY (ARRAY['front'::text, 'iso'::text, 'plan'::text, 'module'::text, 'layout'::text, 'inside'::text, 'photo'::text]));

COMMENT ON COLUMN public.design_renders.kind IS 'front 3D 앞모습 · iso 입체도 · plan 상판 탑뷰 · module · layout 배치 평면 · inside 속 구조 정면도 · photo 연출 사진 (플래너에서 고른 AI 연출 — 고객 확인서)';

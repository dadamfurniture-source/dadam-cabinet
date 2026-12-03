-- =============================================
-- 0091 철물 · 부속 카탈로그 → 견적 부자재 단가 (2026-12-03 대표님 「견적 정확도 높이기」 3단계)
--
--   대표님이 정한 것 (2026-12-03 질문 창): 「부자재 값은 철물 · 부속 카탈로그에서」
--     — 매입가를 쓰고, 없으면 참고가, 둘 다 없으면 「단가 없음」으로 알린다 (견적 합계에서 뺀다).
--
-- 바꾸는 것 (part_items — 0071):
--   engine_kind    이 상품이 엔진 BOM 의 어느 철물 분류인지 (엔진 HardwareExtractor 의 분류 이름 그대로).
--                  경첩 · 레일 · 다리발 · 브라켓 · 옷봉 · 손잡이 · 양념망 · 리프트업 · 가스쇼바 · 걸레받이카바 · 슬라이딩 · 벤치 받침.
--                  null = 견적과 잇지 않은 상품 (싱크볼 · 수전 · 쿡탑 · 후드는 설계에서 상품을 직접 고르므로 여기 적지 않는다).
--   quote_default  「견적에 사용」 — 그 팩토리에서 그 분류의 값으로 쓰는 상품. 팩토리 · 분류마다 하나 (부분 유니크 색인).
--                  켜려면 분류가 적혀 있어야 한다. 서버가 켤 때 같은 분류의 다른 상품을 먼저 끈다.
--
-- 읽기 · 쓰기: 0071 그대로 (정책 없음 — 서버만). 새 칸은 쓰는 길 PATCH /parts/items/:id 로만 고친다.
-- 엣지(엣지 롤 · m 당)는 카탈로그 상품이 아니라 자재라 여기 넣지 않는다 — 재고 · 생산 설정 단가 그대로.
-- 이미 있는 줄은 바뀌지 않는다 (둘 다 비어 있음 · 꺼짐으로 시작). 다시 돌려도 된다.
-- =============================================

ALTER TABLE public.part_items ADD COLUMN IF NOT EXISTS engine_kind text;
ALTER TABLE public.part_items ADD COLUMN IF NOT EXISTS quote_default boolean DEFAULT false NOT NULL;

ALTER TABLE public.part_items DROP CONSTRAINT IF EXISTS part_items_engine_kind_check;
ALTER TABLE public.part_items ADD CONSTRAINT part_items_engine_kind_check CHECK ((engine_kind IS NULL) OR (engine_kind = ANY (ARRAY[
  '경첩'::text, '레일'::text, '다리발'::text, '브라켓'::text, '옷봉'::text, '손잡이'::text, '양념망'::text,
  '리프트업'::text, '가스쇼바'::text, '걸레받이카바'::text, '슬라이딩'::text, '벤치 받침'::text])));

ALTER TABLE public.part_items DROP CONSTRAINT IF EXISTS part_items_quote_default_check;
ALTER TABLE public.part_items ADD CONSTRAINT part_items_quote_default_check CHECK ((NOT quote_default) OR (engine_kind IS NOT NULL));

COMMENT ON COLUMN public.part_items.engine_kind IS '엔진 BOM 철물 분류 (경첩 · 레일 · 다리발 · 브라켓 · 옷봉 · 손잡이 · 양념망 · 리프트업 · 가스쇼바 · 걸레받이카바 · 슬라이딩 · 벤치 받침) — null 이면 견적과 잇지 않음 (0091)';
COMMENT ON COLUMN public.part_items.quote_default IS '「견적에 사용」 — 그 팩토리에서 그 철물 분류의 단가로 쓰는 상품 (매입가 → 참고가). 팩토리 · 분류마다 하나 (0091)';

-- 팩토리 · 분류마다 「견적에 사용」 하나
CREATE UNIQUE INDEX IF NOT EXISTS uq_part_items_quote_default ON public.part_items USING btree (company_id, engine_kind) WHERE quote_default;

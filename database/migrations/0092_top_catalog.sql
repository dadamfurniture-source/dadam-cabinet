-- =============================================
-- 0092 — 상판 색 · 재질 · 조사 참고가
--
--   2026-12-03 대표님: 「상판은 … PT, PB, MDF, 인조대리석, 엔지니어 스톤, 세라믹을 선택 할 수 있게 해주고,
--   각 색상정보 및 가격 서칭 조사해서 DB에 저장해서 색상 단계에서 색상만 표현해서 적용시킬수 있도록 해줘」
--   질문 창 답: PT 30T · 업체 발주 · 가격은 「견적 산출 시 사용」 · 조사 범위는 주요 브랜드 대표색.
--
-- 바꾸는 것
--   materials 에 상판 칸 다섯 (상판 줄 category 'countertop' 만 쓴다, 다른 줄은 비워 둔다)
--     top_material     그 색을 쓰는 상판 재질 — 엔진 TOP_MATERIALS 이름 여섯 가운데 하나, 공용이면 null
--     ref_price_per_m  조사 참고가 (원/m, 깊이 600 기준) — 견적 · 플래너 BOM 요약이 쓴다 (workflow-api price-resolve.js)
--                      인조대리석은 팩토리 생산 설정의 상판 단가가 먼저다. 값을 못 찾은 재질(PT · MDF · PB)은 null
--     price_basis      참고가를 어떻게 정했나 (글)
--     price_source     참고가를 읽은 곳 (주소)
--     price_year       참고가 해
--   상판 색 116 줄 (코드 TOP-{브랜드 2자}-{품번 또는 영문 이름}) — 이미 있는 코드는 건너뛴다
--     인조대리석  LX 하이막스 12 · 롯데 스타론 12
--     엔지니어드 스톤  LX 비아테라 12 · 현대L&C 칸스톤 12 · 롯데 래디언즈 11
--     세라믹  코센티노 덱톤 10 · 네오리스 11
--     PT  포마이카 HPL 12
--     MDF  한솔 스토리보드 12
--     PB  예림 LUX MFC 12
--   색 hex 는 모두 어림값이다 (공식 이름 · 설명으로 고른 바탕색 하나 — 베인 · 무늬는 담기지 않는다). 사진은 받지 않았다.
--
-- 바꾸지 않는 것
--   옛 상판 넷(TOP-SNW · MWH · GMB · CHC — 재질 null = 공용), 표 권한 · 정책(누구나 읽기 · 서비스만 쓰기), 다른 category 줄.
--
-- 다시 돌려도 된다.
-- =============================================

ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS top_material text;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS ref_price_per_m integer;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS price_basis text;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS price_source text;
ALTER TABLE public.materials ADD COLUMN IF NOT EXISTS price_year smallint;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'materials_top_material_check') THEN
    ALTER TABLE public.materials ADD CONSTRAINT materials_top_material_check
      CHECK (top_material IS NULL OR top_material = ANY (ARRAY['인조대리석', '엔지니어드 스톤', '세라믹', 'PT', 'MDF', 'PB']::text[]));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'materials_ref_price_check') THEN
    ALTER TABLE public.materials ADD CONSTRAINT materials_ref_price_check
      CHECK (ref_price_per_m IS NULL OR ref_price_per_m > 0);
  END IF;
END $$;

COMMENT ON COLUMN public.materials.top_material IS '상판 색을 쓰는 재질 (엔진 TOP_MATERIALS 이름) — null 이면 공용 (2026-12-03)';
COMMENT ON COLUMN public.materials.ref_price_per_m IS '상판 조사 참고가 원/m (깊이 600) — 견적 · 플래너 BOM 요약. 인조대리석은 생산 설정 단가가 먼저 (2026-12-03)';
COMMENT ON COLUMN public.materials.price_basis IS '참고가를 정한 방법 (글)';
COMMENT ON COLUMN public.materials.price_source IS '참고가를 읽은 곳 (주소)';
COMMENT ON COLUMN public.materials.price_year IS '참고가 해';

INSERT INTO public.materials
  (category, slot, is_active, active, code, top_material, color_name, color_name_en, color_hex, vendor, series, vendor_code, source_url,
   texture_prompt, ref_price_per_m, price_basis, price_source, price_year, grain, sort, sort_order)
SELECT
  'countertop', ARRAY['top']::text[], TRUE, TRUE, v.code, v.top_material, v.color_name, v.color_name_en, v.color_hex, v.vendor, v.series, v.vendor_code, v.source_url,
  v.texture_prompt, v.ref_price_per_m, v.price_basis, v.price_source, v.price_year, 'none', v.sort, v.sort
FROM (VALUES
  ('TOP-HM-S028', '인조대리석', '알파인 화이트', 'Alpine White', '#F4F4F1', 'LX 하이막스', '하이막스 솔리드', 'S028', 'https://www.lxzin.com/zin/product/1696',
   'Alpine White 인조대리석 kitchen countertop, LX 하이막스 하이막스 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 101),
  ('TOP-HM-S034', '인조대리석', '다이아몬드 화이트', 'Diamond White', '#FBFBF9', 'LX 하이막스', '하이막스 솔리드', 'S034', 'https://www.lxzin.com/zin/product/10739',
   'Diamond White 인조대리석 kitchen countertop, LX 하이막스 하이막스 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 102),
  ('TOP-HM-S029', '인조대리석', '아이보리 화이트', 'Ivory White', '#EDE6D3', 'LX 하이막스', '하이막스 솔리드', 'S029', 'https://www.lxzin.com/zin/product/11437',
   'Ivory White 인조대리석 kitchen countertop, LX 하이막스 하이막스 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 103),
  ('TOP-HM-S005', '인조대리석', '그레이', 'Grey', '#B9BABA', 'LX 하이막스', '하이막스 솔리드', 'S005', 'https://www.lxzin.com/zin/product/1690',
   'Grey 인조대리석 kitchen countertop, LX 하이막스 하이막스 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 104),
  ('TOP-HM-S103', '인조대리석', '콘크리트 그레이', 'Concrete Grey', '#86857F', 'LX 하이막스', '하이막스 솔리드', 'S103', 'https://www.lxzin.com/zin/product/1700',
   'Concrete Grey 인조대리석 kitchen countertop, LX 하이막스 하이막스 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 105),
  ('TOP-HM-S022', '인조대리석', '블랙', '블랙', '#1C1C1C', 'LX 하이막스', '하이막스 솔리드', 'S022', 'https://www.lxzin.com/zin/product/10744',
   '블랙 인조대리석 kitchen countertop, LX 하이막스 하이막스 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 106),
  ('TOP-HM-M617', '인조대리석', '오로라 블랑', '오로라 블랑', '#F3F1EC', 'LX 하이막스', '하이막스 오로라&칼라카타', 'M617', 'https://www.lxzin.com/zin/product/12321',
   '오로라 블랑 인조대리석 kitchen countertop, LX 하이막스 하이막스 오로라&칼라카타', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 107),
  ('TOP-HM-M606', '인조대리석', '오로라 비앙코', '오로라 비앙코', '#F1F0EC', 'LX 하이막스', '하이막스 오로라&칼라카타', 'M606', 'https://www.lxzin.com/zin/product/12124',
   '오로라 비앙코 인조대리석 kitchen countertop, LX 하이막스 하이막스 오로라&칼라카타', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 108),
  ('TOP-HM-M608', '인조대리석', '오로라 그레이', 'Aurora Grey', '#C7C7C4', 'LX 하이막스', '하이막스 오로라&칼라카타', 'M608', 'https://www.lxzin.com/zin/product/12126',
   'Aurora Grey 인조대리석 kitchen countertop, LX 하이막스 하이막스 오로라&칼라카타', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 109),
  ('TOP-HM-M607', '인조대리석', '오로라 크림', '오로라 크림', '#EDE3D0', 'LX 하이막스', '하이막스 오로라&칼라카타', 'M607', 'https://www.lxzin.com/zin/product/12125',
   '오로라 크림 인조대리석 kitchen countertop, LX 하이막스 하이막스 오로라&칼라카타', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 110),
  ('TOP-HM-M801', '인조대리석', '칼라카타 루나', '칼라카타 루나', '#F2F0EB', 'LX 하이막스', '하이막스 오로라&칼라카타', 'M801', 'https://www.lxzin.com/zin/product/100172',
   '칼라카타 루나 인조대리석 kitchen countertop, LX 하이막스 하이막스 오로라&칼라카타', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 111),
  ('TOP-HM-G101', '인조대리석', '크리스탈 베이지', '크리스탈 베이지', '#DCCFB8', 'LX 하이막스', '하이막스 그라나이트', 'G101', 'https://www.lxzin.com/zin/product/1675',
   '크리스탈 베이지 인조대리석 kitchen countertop, LX 하이막스 하이막스 그라나이트', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 112),
  ('TOP-ST-AS610', '인조대리석', '아스펜스노우', 'Aspen Snow', '#F1F0EC', '롯데 스타론', '아스펜', 'AS610', 'https://www.staron.com/staron/kr/color/list',
   'Aspen Snow 인조대리석 kitchen countertop, 롯데 스타론 아스펜', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 113),
  ('TOP-ST-AU611', '인조대리석', '아스펜어반화이트', 'Aspen Urbanwhite', '#EEEDE8', '롯데 스타론', '아스펜', 'AU611', 'https://www.staron.com/staron/kr/color/list',
   'Aspen Urbanwhite 인조대리석 kitchen countertop, 롯데 스타론 아스펜', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 114),
  ('TOP-ST-AG620', '인조대리석', '아스펜그레이', 'Aspen Grey', '#A9AAA8', '롯데 스타론', '아스펜', 'AG620', 'https://www.staron.com/staron/kr/color/list',
   'Aspen Grey 인조대리석 kitchen countertop, 롯데 스타론 아스펜', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 115),
  ('TOP-ST-AC629', '인조대리석', '아스펜콘크리트', 'Aspen Concrete', '#9A9894', '롯데 스타론', '아스펜', 'AC629', 'https://www.staron.com/staron/kr/color/list',
   'Aspen Concrete 인조대리석 kitchen countertop, 롯데 스타론 아스펜', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 116),
  ('TOP-ST-SP016', '인조대리석', '퓨어화이트', 'Pure white', '#FBFBFB', '롯데 스타론', '솔리드', 'SP016', 'https://www.staron.com/staron/kr/color/list',
   'Pure white 인조대리석 kitchen countertop, 롯데 스타론 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 117),
  ('TOP-ST-SD001', '인조대리석', '다즐링화이트', 'Dazzling White', '#F7F7F5', '롯데 스타론', '솔리드', 'SD001', 'https://www.staron.com/staron/kr/color/list',
   'Dazzling White 인조대리석 kitchen countertop, 롯데 스타론 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 118),
  ('TOP-ST-SI040', '인조대리석', '아이보리', 'Ivory', '#EEE7D6', '롯데 스타론', '솔리드', 'SI040', 'https://www.staron.com/staron/kr/color/list',
   'Ivory 인조대리석 kitchen countertop, 롯데 스타론 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 119),
  ('TOP-ST-SF020', '인조대리석', '포그', 'Fog', '#D8D8D4', '롯데 스타론', '솔리드', 'SF020', 'https://www.staron.com/staron/kr/color/list',
   'Fog 인조대리석 kitchen countertop, 롯데 스타론 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 120),
  ('TOP-ST-GP790', '인조대리석', '피아노블랙', 'Piano Black', '#141414', '롯데 스타론', '솔리드', 'GP790', 'https://www.staron.com/staron/kr/color/list',
   'Piano Black 인조대리석 kitchen countertop, 롯데 스타론 솔리드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 121),
  ('TOP-ST-SF100', '인조대리석', '다우니화이트', 'Downy White', '#F2F1EC', '롯데 스타론', '슈프림', 'SF100', 'https://www.staron.com/staron/kr/color/list',
   'Downy White 인조대리석 kitchen countertop, 롯데 스타론 슈프림', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 122),
  ('TOP-ST-VL312', '인조대리석', '프리미에르 라르고', 'Premiere Largo', '#F0EEEA', '롯데 스타론', '프리미에르', 'VL312', 'https://www.staron.com/staron/kr/color/list',
   'Premiere Largo 인조대리석 kitchen countertop, 롯데 스타론 프리미에르', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 123),
  ('TOP-ST-SM421', '인조대리석', '샌디드크림', 'Sanded Cream', '#E6DCC8', '롯데 스타론', '샌디드', 'SM421', 'https://www.staron.com/staron/kr/color/list',
   'Sanded Cream 인조대리석 kitchen countertop, 롯데 스타론 샌디드', 449198, '시장 시공 포함가 385,027 ~ 513,369원/m 의 가운데', 'https://interiorcost.kr/guide/%EC%8B%B1%ED%81%AC%EB%8C%80-%EC%83%81%ED%8C%90-%EA%B5%90%EC%B2%B4-%EB%B9%84%EC%9A%A9/', 2026, 124),
  ('TOP-VT-PU610', '엔지니어드 스톤', '울트라 화이트', '울트라 화이트', '#F8F8F6', 'LX 비아테라', '비아테라 퓨어', 'PU610', 'https://www.lxzin.com/zin/product/8256',
   '울트라 화이트 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 퓨어', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 125),
  ('TOP-VT-LU101', '엔지니어드 스톤', '레이스 스완', '레이스 스완', '#EFEDE8', 'LX 비아테라', '비아테라 럭셔리', 'LU101', 'https://www.lxzin.com/zin/product/13099',
   '레이스 스완 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 럭셔리', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 126),
  ('TOP-VT-LU103', '엔지니어드 스톤', '스털링 실버', '스털링 실버', '#D9D9D7', 'LX 비아테라', '비아테라 럭셔리', 'LU103', 'https://www.lxzin.com/zin/product/13101',
   '스털링 실버 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 럭셔리', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 127),
  ('TOP-VT-FL502', '엔지니어드 스톤', '스완 레이크', '스완 레이크', '#EDEBE6', 'LX 비아테라', '비아테라 플로라', 'FL502', 'https://www.lxzin.com/zin/product/11152',
   '스완 레이크 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 플로라', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 128),
  ('TOP-VT-FL103', '엔지니어드 스톤', '클라우드 버스트', '클라우드 버스트', '#E9E8E4', 'LX 비아테라', '비아테라 플로라', 'FL103', 'https://www.lxzin.com/zin/product/12233',
   '클라우드 버스트 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 플로라', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 129),
  ('TOP-VT-FL308', '엔지니어드 스톤', '위스피 클라우드', '위스피 클라우드', '#EEEDE9', 'LX 비아테라', '비아테라 플로라', 'FL308', 'https://www.lxzin.com/zin/product/100159',
   '위스피 클라우드 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 플로라', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 130),
  ('TOP-VT-FL510', '엔지니어드 스톤', '네오 그레이트 솔트 레이크', '네오 그레이트 솔트 레이크', '#E7E4DE', 'LX 비아테라', '비아테라 플로라', 'FL510', 'https://www.lxzin.com/zin/product/12304',
   '네오 그레이트 솔트 레이크 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 플로라', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 131),
  ('TOP-VT-CC801', '엔지니어드 스톤', '루나 콘크리트', '루나 콘크리트', '#BDBBB6', 'LX 비아테라', '비아테라 럭셔리', 'CC801', 'https://www.lxzin.com/zin/product/103283',
   '루나 콘크리트 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 럭셔리', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 132),
  ('TOP-VT-CC802', '엔지니어드 스톤', '어스 콘크리트', '어스 콘크리트', '#8E8A83', 'LX 비아테라', '비아테라 럭셔리', 'CC802', 'https://www.lxzin.com/zin/product/103284',
   '어스 콘크리트 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 럭셔리', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 133),
  ('TOP-VT-MO019', '엔지니어드 스톤', '사하라 베이지', '사하라 베이지', '#DCCDB4', 'LX 비아테라', '비아테라 모노', 'MO019', 'https://www.lxzin.com/zin/product/8238',
   '사하라 베이지 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 모노', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 134),
  ('TOP-VT-MO205', '엔지니어드 스톤', '에르노 그레이', '에르노 그레이', '#8F9090', 'LX 비아테라', '비아테라 모노', 'MO205', 'https://www.lxzin.com/zin/product/102294',
   '에르노 그레이 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 모노', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 135),
  ('TOP-VT-RO523', '엔지니어드 스톤', '로열 마르퀴나', '로열 마르퀴나', '#1E1E1F', 'LX 비아테라', '비아테라 로열', 'RO523', 'https://www.lxzin.com/zin/product/12312',
   '로열 마르퀴나 엔지니어드 스톤 kitchen countertop, LX 비아테라 비아테라 로열', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 136),
  ('TOP-KS-RU679', '엔지니어드 스톤', '스노우 필드', '스노우 필드', '#F2F2EF', '현대L&C 칸스톤', 'Subtle', 'RU679', 'https://www.khanstone.co.kr/collection/collections.php?num=118',
   '스노우 필드 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Subtle', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 137),
  ('TOP-KS-CC603', '엔지니어드 스톤', '스타투아리오 골드', '스타투아리오 골드', '#F4F2EC', '현대L&C 칸스톤', 'Stream', 'CC603', 'https://www.khanstone.co.kr/collection/collections.php?num=135',
   '스타투아리오 골드 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Stream', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 138),
  ('TOP-KS-CC604', '엔지니어드 스톤', '화이트 마카우바스', '화이트 마카우바스', '#E8E7E4', '현대L&C 칸스톤', 'Stream', 'CC604', 'https://www.khanstone.co.kr/collection/collections.php?num=136',
   '화이트 마카우바스 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Stream', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 139),
  ('TOP-KS-SK506', '엔지니어드 스톤', '에덴', '에덴', '#ECE9E2', '현대L&C 칸스톤', 'Irregular', 'SK506', 'https://www.khanstone.co.kr/collection/collections.php?num=123',
   '에덴 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Irregular', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 140),
  ('TOP-KS-K5408', '엔지니어드 스톤', '보아비스타', '보아비스타', '#E9E1D1', '현대L&C 칸스톤', 'Irregular', 'K5408', 'https://www.khanstone.co.kr/collection/collections.php?num=129',
   '보아비스타 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Irregular', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 141),
  ('TOP-KS-K4510', '엔지니어드 스톤', '크레모사', '크레모사', '#E6DCC8', '현대L&C 칸스톤', 'Irregular', 'K4510', 'https://www.khanstone.co.kr/collection/collections.php?num=131',
   '크레모사 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Irregular', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 142),
  ('TOP-KS-K5406', '엔지니어드 스톤', '마터호른', '마터호른', '#BEBBB5', '현대L&C 칸스톤', 'Irregular', 'K5406', 'https://www.khanstone.co.kr/collection/collections.php?num=122',
   '마터호른 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Irregular', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 143),
  ('TOP-KS-K4512', '엔지니어드 스톤', '에덴 그레이', '에덴 그레이', '#A8A6A2', '현대L&C 칸스톤', 'Irregular', 'K4512', 'https://www.khanstone.co.kr/collection/collections.php?num=133',
   '에덴 그레이 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Irregular', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 144),
  ('TOP-KS-WI763', '엔지니어드 스톤', '루나 화이트', '루나 화이트', '#D6D4CF', '현대L&C 칸스톤', 'Subtle', 'WI763', 'https://www.khanstone.co.kr/collection/collections.php?num=99',
   '루나 화이트 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Subtle', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 145),
  ('TOP-KS-WI790', '엔지니어드 스톤', '애쉬 콘크리트', '애쉬 콘크리트', '#7F7D79', '현대L&C 칸스톤', 'Subtle', 'WI790', 'https://www.khanstone.co.kr/collection/collections.php?num=116',
   '애쉬 콘크리트 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Subtle', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 146),
  ('TOP-KS-WI759', '엔지니어드 스톤', '그레이 차콜', '그레이 차콜', '#4E4D4B', '현대L&C 칸스톤', 'Subtle', 'WI759', 'https://www.khanstone.co.kr/collection/collections.php?num=132',
   '그레이 차콜 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Subtle', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 147),
  ('TOP-KS-RU656', '엔지니어드 스톤', '블랙 스노우', '블랙 스노우', '#1F1F20', '현대L&C 칸스톤', 'Subtle', 'RU656', 'https://www.khanstone.co.kr/collection/collections.php?num=95',
   '블랙 스노우 엔지니어드 스톤 kitchen countertop, 현대L&C 칸스톤 Subtle', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 148),
  ('TOP-RZ-CP174', '엔지니어드 스톤', '깔라카타 프리마', 'Calacatta Prima', '#F3F1EC', '롯데 래디언즈', '시러스 프레스티지', 'CP174', 'https://www.staron.com/radianz/kr/color/list',
   'Calacatta Prima 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 시러스 프레스티지', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 149),
  ('TOP-RZ-SB156', '엔지니어드 스톤', '스노든 블랑코', 'Snowdon Blanco', '#F1F0EC', '롯데 래디언즈', '시러스 프레스티지', 'SB156', 'https://www.staron.com/radianz/kr/color/list',
   'Snowdon Blanco 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 시러스 프레스티지', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 150),
  ('TOP-RZ-EW120', '엔지니어드 스톤', '에베레스트 화이트', 'Everest White', '#EFE9DC', '롯데 래디언즈', '클래식', 'EW120', 'https://www.staron.com/radianz/kr/color/list',
   'Everest White 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 클래식', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 151),
  ('TOP-RZ-AW130', '엔지니어드 스톤', '얼루션 화이트', 'Aleutian White', '#EEEBE4', '롯데 래디언즈', '클래식', 'AW130', 'https://www.staron.com/radianz/kr/color/list',
   'Aleutian White 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 클래식', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 152),
  ('TOP-RZ-SC211', '엔지니어드 스톤', '시에나크림', 'Siena Cream', '#DCCDB5', '롯데 래디언즈', '시러스 프레스티지', 'SC211', 'https://www.staron.com/radianz/kr/color/list',
   'Siena Cream 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 시러스 프레스티지', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 153),
  ('TOP-RZ-MG711', '엔지니어드 스톤', '밀라노그레이', 'Milano Gray', '#C4C3C0', '롯데 래디언즈', '시러스 프레스티지', 'MG711', 'https://www.staron.com/radianz/kr/color/list',
   'Milano Gray 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 시러스 프레스티지', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 154),
  ('TOP-RZ-LG731', '엔지니어드 스톤', '레체그레이', 'Lecce Gray', '#B5AFA6', '롯데 래디언즈', '시러스 프레스티지', 'LG731', 'https://www.staron.com/radianz/kr/color/list',
   'Lecce Gray 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 시러스 프레스티지', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 155),
  ('TOP-RZ-CT821', '엔지니어드 스톤', '크리스탈로', 'Cristallo', '#A5A4A1', '롯데 래디언즈', '시러스 프레스티지', 'CT821', 'https://www.staron.com/radianz/kr/color/list',
   'Cristallo 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 시러스 프레스티지', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 156),
  ('TOP-RZ-NG844', '엔지니어드 스톤', '나폴리그리지오', 'Napoli Grigio', '#5A5A59', '롯데 래디언즈', '시러스 프레스티지', 'NG844', 'https://www.staron.com/radianz/kr/color/list',
   'Napoli Grigio 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 시러스 프레스티지', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 157),
  ('TOP-RZ-CH949', '엔지니어드 스톤', '차콜', 'Charcoal', '#3B3B3A', '롯데 래디언즈', '시러스 컬렉션', 'CH949', 'https://www.staron.com/radianz/kr/color/list',
   'Charcoal 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 시러스 컬렉션', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 158),
  ('TOP-RZ-GB992', '엔지니어드 스톤', '젠틀블랙', 'Gentle Black', '#222222', '롯데 래디언즈', '시러스 프레스티지', 'GB992', 'https://www.staron.com/radianz/kr/color/list',
   'Gentle Black 엔지니어드 스톤 kitchen countertop, 롯데 래디언즈 시러스 프레스티지', 500000, '시장 시세 300,000 ~ 700,000원/m 의 가운데 (시공 포함 여부 모름)', 'https://tilnote.io/en/pages/69bddcd6ef90afc80c00bfa1', 2026, 159),
  ('TOP-DK-ENTZO', '세라믹', '엔초', 'Entzo', '#EEEBE5', '코센티노 덱톤', 'Natural', NULL, 'https://www.cosentino.com/usa/colors/dekton/',
   'Entzo 세라믹 kitchen countertop, 코센티노 덱톤 Natural', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 160),
  ('TOP-DK-AURA-15', '세라믹', '아우라15', 'Aura 15', '#ECEBE8', '코센티노 덱톤', 'Natural', NULL, 'https://www.cosentino.com/usa/colors/dekton/',
   'Aura 15 세라믹 kitchen countertop, 코센티노 덱톤 Natural', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 161),
  ('TOP-DK-KRETA', '세라믹', '크레타', 'Kreta', '#C8C5BF', '코센티노 덱톤', 'Solid', NULL, 'https://www.cosentino.com/usa/colors/dekton/',
   'Kreta 세라믹 kitchen countertop, 코센티노 덱톤 Solid', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 162),
  ('TOP-DK-KEON', '세라믹', '케온', 'Keon', '#B8B6B1', '코센티노 덱톤', 'Tech', NULL, 'https://www.cosentino.com/usa/colors/dekton/',
   'Keon 세라믹 kitchen countertop, 코센티노 덱톤 Tech', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 163),
  ('TOP-DK-DANAE', '세라믹', '다나에', 'Danae', '#BDB4A8', '코센티노 덱톤', 'Solid', NULL, 'https://www.cosentino.com/usa/colors/dekton/',
   'Danae 세라믹 kitchen countertop, 코센티노 덱톤 Solid', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 164),
  ('TOP-DK-KIRA', '세라믹', '키라', 'Kira', '#9E978E', '코센티노 덱톤', 'Natural', NULL, 'https://www.cosentino.com/usa/?p=32453',
   'Kira 세라믹 kitchen countertop, 코센티노 덱톤 Natural', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 165),
  ('TOP-DK-FOSSIL', '세라믹', '파실 (Fossil 로 추정)', 'Fossil', '#A69A8B', '코센티노 덱톤', NULL, NULL, 'https://www.cosentino.com/usa/?p=32453',
   'Fossil 세라믹 kitchen countertop, 코센티노 덱톤', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 166),
  ('TOP-DK-TRILIUM', '세라믹', '트리리움', 'Trilium', '#4B4642', '코센티노 덱톤', 'Industrial', NULL, 'https://www.cosentino.com/usa/colors/dekton/',
   'Trilium 세라믹 kitchen countertop, 코센티노 덱톤 Industrial', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 167),
  ('TOP-DK-KELYA', '세라믹', '켈야', 'Kelya', '#2B2A29', '코센티노 덱톤', NULL, NULL, 'https://www.cosentino.com/usa/colors/dekton/',
   'Kelya 세라믹 kitchen countertop, 코센티노 덱톤', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 168),
  ('TOP-DK-SIRIUS', '세라믹', '시리우스', 'Sirius', '#1B1B1C', '코센티노 덱톤', 'Solid', NULL, 'https://www.cosentino.com/usa/colors/dekton/',
   'Sirius 세라믹 kitchen countertop, 코센티노 덱톤 Solid', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 169),
  ('TOP-NL-ARCTIC-WHITE', '세라믹', '아크틱 화이트', 'Arctic White', '#F4F4F2', '네오리스', 'Colorfeel', NULL, 'https://www.neolith.com/en/collections/colorfeel/arctic-white/',
   'Arctic White 세라믹 kitchen countertop, 네오리스 Colorfeel', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 170),
  ('TOP-NL-JUST-WHITE', '세라믹', '저스트 화이트', 'Just White', '#F1F0EC', '네오리스', 'Colorfeel', NULL, 'https://www.neolith.com/en/collections/colorfeel/just-white/',
   'Just White 세라믹 kitchen countertop, 네오리스 Colorfeel', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 171),
  ('TOP-NL-C01', '세라믹', '칼라카타', 'Calacatta', '#EEECE8', '네오리스', 'Classtone', 'C01', 'https://www.neolith.com/en/collections/classtone/calacatta-c01-c01r/',
   'Calacatta 세라믹 kitchen countertop, 네오리스 Classtone', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 172),
  ('TOP-NL-CG01', '세라믹', '칼라카타 골드', 'Calacatta Gold', '#EFEBE3', '네오리스', 'Classtone', 'CG01', 'https://www.neolith.com/en/collections/classtone/calacatta-gold-cg01-cg01r/',
   'Calacatta Gold 세라믹 kitchen countertop, 네오리스 Classtone', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 173),
  ('TOP-NL-PIETRA-DI-OSSO', '세라믹', '피에트라 디 오소', 'Pietra di Osso', '#D9D2C5', '네오리스', 'Fusion', NULL, 'https://www.neolith.com/en/collections/fusion/pietra-di-osso/',
   'Pietra di Osso 세라믹 kitchen countertop, 네오리스 Fusion', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 174),
  ('TOP-NL-IRON-FROST', '세라믹', '아이언 프로스트', 'Iron Frost', '#CFCDC8', '네오리스', 'Iron', NULL, 'https://www.neolith.com/en/collections/iron/iron-frost/',
   'Iron Frost 세라믹 kitchen countertop, 네오리스 Iron', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 175),
  ('TOP-NL-IRON-GREY', '세라믹', '아이언 그레이', 'Iron Grey', '#4A4A4A', '네오리스', 'Iron', NULL, 'https://www.neolith.com/en/collections/iron/iron-grey/',
   'Iron Grey 세라믹 kitchen countertop, 네오리스 Iron', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 176),
  ('TOP-NL-PIETRA-GREY', '세라믹', '피에트라 그레이', 'Pietra Grey', '#4A403A', '네오리스', 'Fusion', NULL, 'https://www.neolith.com/en/collections/fusion/pietra-grey/',
   'Pietra Grey 세라믹 kitchen countertop, 네오리스 Fusion', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 177),
  ('TOP-NL-TOSCANO', '세라믹', '토스카노', 'Toscano', '#8A7560', '네오리스', 'Fusion', NULL, 'https://www.neolith.com/en/collections/fusion/toscano/',
   'Toscano 세라믹 kitchen countertop, 네오리스 Fusion', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 178),
  ('TOP-NL-PASADENA', '세라믹', '파사데나', 'Pasadena', '#C79A66', '네오리스', 'Timber', NULL, 'https://www.neolith.com/en/collections/timber/pasadena/',
   'Pasadena 세라믹 kitchen countertop, 네오리스 Timber', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 179),
  ('TOP-NL-NERO', '세라믹', '네로', 'Nero', '#1C1C1C', '네오리스', 'Colorfeel', NULL, 'https://www.neolith.com/en/collections/colorfeel/nero/',
   'Nero 세라믹 kitchen countertop, 네오리스 Colorfeel', 300000, '현대세라믹 12T 깊이 650 미만 시공 포함 업체 공급가 (VAT 별도 · 타공 포함)', 'https://ulmadna.com/blog/kitchen-countertop-kanstone-ceramic', 2026, 180),
  ('TOP-FM-00949', 'PT', 'White', 'White', '#F5F5F1', '포마이카', 'HPL Solid Colors', '00949', 'https://www.formica.com/en-sg/products/FMASHPLS1/0949',
   'White HPL post-formed kitchen countertop, 포마이카 HPL Solid Colors', NULL, NULL, NULL, NULL, 181),
  ('TOP-FM-00929', 'PT', 'Oyster Grey', 'Oyster Grey', '#C9C5BD', '포마이카', 'HPL Solid Colors', '00929', 'https://www.formica.com/en-sg/products/FMASHPLS1/0929',
   'Oyster Grey HPL post-formed kitchen countertop, 포마이카 HPL Solid Colors', NULL, NULL, NULL, NULL, 182),
  ('TOP-FM-00961', 'PT', 'Fog', 'Fog', '#B6B7B3', '포마이카', 'HPL Solid Colors', '00961', 'https://www.formica.com/en-sg/products/FMASHPLS1/0961',
   'Fog HPL post-formed kitchen countertop, 포마이카 HPL Solid Colors', NULL, NULL, NULL, NULL, 183),
  ('TOP-FM-00837', 'PT', 'Graphite', 'Graphite', '#4A4B4D', '포마이카', 'HPL Solid Colors', '00837', 'https://www.formica.com/en-sg/products/FMASHPLS1/0837',
   'Graphite HPL post-formed kitchen countertop, 포마이카 HPL Solid Colors', NULL, NULL, NULL, NULL, 184),
  ('TOP-FM-00909', 'PT', 'Black', 'Black', '#1E1E1E', '포마이카', 'HPL Solid Colors', '00909', 'https://www.formica.com/en-sg/products/FMASHPLS1/0909',
   'Black HPL post-formed kitchen countertop, 포마이카 HPL Solid Colors', NULL, NULL, NULL, NULL, 185),
  ('TOP-FM-09306', 'PT', 'White Bardiglio', 'White Bardiglio', '#E4E3DF', '포마이카', 'HPL Patterns (stone)', '09306', 'https://www.formica.com/en-sg/products/FMASHPLPA2/9306',
   'White Bardiglio HPL post-formed kitchen countertop, 포마이카 HPL Patterns (stone)', NULL, NULL, NULL, NULL, 186),
  ('TOP-FM-05018', 'PT', 'Calacatta Cava', 'Calacatta Cava', '#ECE8E1', '포마이카', 'HPL Patterns (stone)', '05018', 'https://www.formica.com/en-sg/products/FMASHPLPA2/5018',
   'Calacatta Cava HPL post-formed kitchen countertop, 포마이카 HPL Patterns (stone)', NULL, NULL, NULL, NULL, 187),
  ('TOP-FM-00991', 'PT', 'Off White Stone', 'Off White Stone', '#E2DDD3', '포마이카', 'HPL Patterns (stone)', '00991', 'https://www.formica.com/en-sg/products/FMASHPLPA2/0991',
   'Off White Stone HPL post-formed kitchen countertop, 포마이카 HPL Patterns (stone)', NULL, NULL, NULL, NULL, 188),
  ('TOP-FM-08830', 'PT', 'Elemental Concrete', 'Elemental Concrete', '#A9A7A2', '포마이카', 'HPL Patterns (stone)', '08830', 'https://www.formica.com/en-sg/products/FMASHPLPA2/8830',
   'Elemental Concrete HPL post-formed kitchen countertop, 포마이카 HPL Patterns (stone)', NULL, NULL, NULL, NULL, 189),
  ('TOP-FM-07403', 'PT', 'Nero Marquina', 'Nero Marquina', '#202020', '포마이카', 'HPL Patterns (stone)', '07403', 'https://www.formica.com/en-sg/products/FMASHPLPA2/7403',
   'Nero Marquina HPL post-formed kitchen countertop, 포마이카 HPL Patterns (stone)', NULL, NULL, NULL, NULL, 190),
  ('TOP-FM-01079', 'PT', 'Natural Oak', 'Natural Oak', '#C9A57A', '포마이카', 'HPL Woodgrains', '01079', 'https://www.formica.com/en-sg/products/FMASHPLW1/1079',
   'Natural Oak HPL post-formed kitchen countertop, 포마이카 HPL Woodgrains', NULL, NULL, NULL, NULL, 191),
  ('TOP-FM-00868', 'PT', 'Beige Oak', 'Beige Oak', '#C8B396', '포마이카', 'HPL Woodgrains', '00868', 'https://www.formica.com/en-sg/products/FMASHPLW1/0868',
   'Beige Oak HPL post-formed kitchen countertop, 포마이카 HPL Woodgrains', NULL, NULL, NULL, NULL, 192),
  ('TOP-HS-DOVE-WHITE-SM', 'MDF', '도브화이트 SM', 'Dove White SM', '#EEECE6', '한솔 스토리보드', 'STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010341&depth1MenuId=&depth3MenuId=MENU0000000000010256&depth2MenuId=MENU0000000000010057',
   'Dove White SM MDF kitchen countertop, 한솔 스토리보드 STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, NULL, NULL, NULL, 193),
  ('TOP-HS-CREAM-WHITE-SM', 'MDF', '크림화이트 SM', 'Cream White SM', '#F0EADB', '한솔 스토리보드', 'STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010092&depth1MenuId=&depth3MenuId=MENU0000000000010256&depth2MenuId=MENU0000000000010057',
   'Cream White SM MDF kitchen countertop, 한솔 스토리보드 STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, NULL, NULL, NULL, 194),
  ('TOP-HS-ANDO-CREAM-SM', 'MDF', '안도크림 SM', 'Ando Cream SM', '#E3DACA', '한솔 스토리보드', 'STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010663&depth1MenuId=&depth3MenuId=MENU0000000000010256&depth2MenuId=MENU0000000000010057',
   'Ando Cream SM MDF kitchen countertop, 한솔 스토리보드 STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, NULL, NULL, NULL, 195),
  ('TOP-HS-SAND-GREY-SM', 'MDF', '샌드그레이 SM', 'Sand Grey SM', '#BDB5A8', '한솔 스토리보드', 'STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010088&depth1MenuId=&depth3MenuId=MENU0000000000010256&depth2MenuId=MENU0000000000010057',
   'Sand Grey SM MDF kitchen countertop, 한솔 스토리보드 STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, NULL, NULL, NULL, 196),
  ('TOP-HS-FOG-GREY-SM', 'MDF', '포그그레이 SM', 'Fog Grey SM', '#B9B9B5', '한솔 스토리보드', 'STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010340&depth1MenuId=&depth3MenuId=MENU0000000000010256&depth2MenuId=MENU0000000000010057',
   'Fog Grey SM MDF kitchen countertop, 한솔 스토리보드 STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, NULL, NULL, NULL, 197),
  ('TOP-HS-PATAGONIA-CREAM', 'MDF', '파타고니아크림', 'Patagonia Cream', '#E2DACB', '한솔 스토리보드', 'STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010601&depth1MenuId=&depth3MenuId=MENU0000000000010256&depth2MenuId=MENU0000000000010057',
   'Patagonia Cream MDF kitchen countertop, 한솔 스토리보드 STORYBOARD (메뉴 10256, SPECIAL 추정)', NULL, NULL, NULL, NULL, 198),
  ('TOP-HS-CONCRETE-WHITE', 'MDF', '콘크리트화이트', 'Concrete White', '#D6D4CF', '한솔 스토리보드', 'STORYBOARD SIGNATURE', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010656&depth1MenuId=&depth3MenuId=MENU0000000000010255&depth2MenuId=MENU0000000000010057',
   'Concrete White MDF kitchen countertop, 한솔 스토리보드 STORYBOARD SIGNATURE', NULL, NULL, NULL, NULL, 199),
  ('TOP-HS-CONCRETE-SAND', 'MDF', '콘크리트샌드', 'Concrete Sand', '#B9B0A2', '한솔 스토리보드', 'STORYBOARD SIGNATURE', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010650&depth1MenuId=&depth3MenuId=MENU0000000000010255&depth2MenuId=MENU0000000000010057',
   'Concrete Sand MDF kitchen countertop, 한솔 스토리보드 STORYBOARD SIGNATURE', NULL, NULL, NULL, NULL, 200),
  ('TOP-HS-VIBE-SILVER', 'MDF', '바이브실버', 'Vibe Silver', '#A7A8A8', '한솔 스토리보드', 'STORYBOARD SIGNATURE', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010647&depth1MenuId=&depth3MenuId=MENU0000000000010255&depth2MenuId=MENU0000000000010057',
   'Vibe Silver MDF kitchen countertop, 한솔 스토리보드 STORYBOARD SIGNATURE', NULL, NULL, NULL, NULL, 201),
  ('TOP-HS-TENNESSEE-OAK', 'MDF', '테네시오크', 'Tennessee Oak', '#B08A5E', '한솔 스토리보드', 'STORYBOARD SIGNATURE', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010644&depth1MenuId=&depth3MenuId=MENU0000000000010255&depth2MenuId=MENU0000000000010057',
   'Tennessee Oak MDF kitchen countertop, 한솔 스토리보드 STORYBOARD SIGNATURE', NULL, NULL, NULL, NULL, 202),
  ('TOP-HS-TENNESSEE-DARK-WA', 'MDF', '테네시다크월넛', 'Tennessee Dark Walnut', '#4E3A2C', '한솔 스토리보드', 'STORYBOARD SIGNATURE', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010639&depth1MenuId=&depth3MenuId=MENU0000000000010255&depth2MenuId=MENU0000000000010057',
   'Tennessee Dark Walnut MDF kitchen countertop, 한솔 스토리보드 STORYBOARD SIGNATURE', NULL, NULL, NULL, NULL, 203),
  ('TOP-HS-CALF-BLACK', 'MDF', '칼프블랙', 'Calf Black', '#262524', '한솔 스토리보드', 'STORYBOARD SIGNATURE', NULL, 'https://www.hansolhomedeco.co.kr/extension/deco/product/index.do?proMode=view&pageIndex=1&prdId=PRD00000000000010630&depth1MenuId=&depth3MenuId=MENU0000000000010255&depth2MenuId=MENU0000000000010057',
   'Calf Black MDF kitchen countertop, 한솔 스토리보드 STORYBOARD SIGNATURE', NULL, NULL, NULL, NULL, 204),
  ('TOP-YR-S100', 'PB', '베이직 S100', 'Basic S100', '#FFFEF8', '예림 LUX MFC', 'MFC 베이직', 'S100', 'https://www.yerim.net/kor/products/products-view.html?uid=2226',
   'Basic S100 PB kitchen countertop, 예림 LUX MFC MFC 베이직', NULL, NULL, NULL, NULL, 205),
  ('TOP-YR-S213', 'PB', '베이직 S213', 'Basic S213', '#F9F8F0', '예림 LUX MFC', 'MFC 베이직', 'S213', 'https://www.yerim.net/kor/products/products-view.html?uid=2222',
   'Basic S213 PB kitchen countertop, 예림 LUX MFC MFC 베이직', NULL, NULL, NULL, NULL, 206),
  ('TOP-YR-F200', 'PB', '소프트 화이트 (방염)', 'Soft White (FR)', '#FCFEFF', '예림 LUX MFC', 'MFC 방염', 'F200', 'https://www.yerim.net/kor/products/products-view.html?uid=2211',
   'Soft White (FR) PB kitchen countertop, 예림 LUX MFC MFC 방염', NULL, NULL, NULL, NULL, 207),
  ('TOP-YR-S200', 'PB', '베이직 S200', 'Basic S200', '#EBE5E3', '예림 LUX MFC', 'MFC 베이직', 'S200', 'https://www.yerim.net/kor/products/products-view.html?uid=2225',
   'Basic S200 PB kitchen countertop, 예림 LUX MFC MFC 베이직', NULL, NULL, NULL, NULL, 208),
  ('TOP-YR-S815', 'PB', '베이직 S815', 'Basic S815', '#D7D0C4', '예림 LUX MFC', 'MFC 베이직', 'S815', 'https://www.yerim.net/kor/products/products-view.html?uid=2212',
   'Basic S815 PB kitchen countertop, 예림 LUX MFC MFC 베이직', NULL, NULL, NULL, NULL, 209),
  ('TOP-YR-S204', 'PB', '베이직 S204', 'Basic S204', '#D3CAC3', '예림 LUX MFC', 'MFC 베이직', 'S204', 'https://www.yerim.net/kor/products/products-view.html?uid=2224',
   'Basic S204 PB kitchen countertop, 예림 LUX MFC MFC 베이직', NULL, NULL, NULL, NULL, 210),
  ('TOP-YR-S250', 'PB', '베이직 S250', 'Basic S250', '#B4A997', '예림 LUX MFC', 'MFC 베이직', 'S250', 'https://www.yerim.net/kor/products/products-view.html?uid=2213',
   'Basic S250 PB kitchen countertop, 예림 LUX MFC MFC 베이직', NULL, NULL, NULL, NULL, 211),
  ('TOP-YR-S208', 'PB', '베이직 S208', 'Basic S208', '#5B5555', '예림 LUX MFC', 'MFC 베이직', 'S208', 'https://www.yerim.net/kor/products/products-view.html?uid=2223',
   'Basic S208 PB kitchen countertop, 예림 LUX MFC MFC 베이직', NULL, NULL, NULL, NULL, 212),
  ('TOP-YR-W01', 'PB', '아메리칸 화이트 월넛', 'American White Walnut', '#E0DCCB', '예림 LUX MFC', 'MFC 우드', 'W01', 'https://www.yerim.net/kor/products/products-view.html?uid=1925',
   'American White Walnut PB kitchen countertop, 예림 LUX MFC MFC 우드', NULL, NULL, NULL, NULL, 213),
  ('TOP-YR-W02', 'PB', '아메리칸 네추럴 월넛', 'American Natural Walnut', '#BFA884', '예림 LUX MFC', 'MFC 우드', 'W02', 'https://www.yerim.net/kor/products/products-view.html?uid=1924',
   'American Natural Walnut PB kitchen countertop, 예림 LUX MFC MFC 우드', NULL, NULL, NULL, NULL, 214),
  ('TOP-YR-F303', 'PB', '윈체스터 월넛 (방염)', 'Winchester Walnut (FR)', '#735845', '예림 LUX MFC', 'MFC 방염', 'F303', 'https://www.yerim.net/kor/products/products-view.html?uid=2210',
   'Winchester Walnut (FR) PB kitchen countertop, 예림 LUX MFC MFC 방염', NULL, NULL, NULL, NULL, 215),
  ('TOP-YR-W03', 'PB', '아메리칸 스모키드 월넛', 'American Smoked Walnut', '#413126', '예림 LUX MFC', 'MFC 우드', 'W03', 'https://www.yerim.net/kor/products/products-view.html?uid=1923',
   'American Smoked Walnut PB kitchen countertop, 예림 LUX MFC MFC 우드', NULL, NULL, NULL, NULL, 216)
) AS v(code, top_material, color_name, color_name_en, color_hex, vendor, series, vendor_code, source_url,
       texture_prompt, ref_price_per_m, price_basis, price_source, price_year, sort)
WHERE NOT EXISTS (SELECT 1 FROM public.materials m WHERE m.code = v.code);

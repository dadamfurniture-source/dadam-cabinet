-- =============================================
-- 0105 시공사례 — AI 연출 사진 10장 더 (mix-22 ~ mix-31, 2026-12-09 대표님 「추천대로 10장」 → 「모두 올려」)
--
-- 0076 이 넣은 36장과 같은 꼴이다. 앱 시공사례 탭(segan/collection.js STATIC 앞 10장)과 같은 사진 · 차례 · 품목 · 색상.
-- 행이 있어야 ♡ · 좋아요 수 · 마이페이지 「좋아요」가 돈다 (적용 전에는 앱이 STATIC 에서 그리고 ♡ 만 없다).
--
-- 넣는 값 (0076 머리말과 같다)
--   source 'ai_render' · hq_picked_at now()  — 탭이 읽는 조건(직접 올린 사진 또는 본사가 고른 연출컷, 0075)
--   image_url       사이트의 그 파일 주소 — 앱은 가벼운 사본(app/portfolio/display/)을 칸에 쓴다
--   category        목록 파일(app/portfolio/luxe-manifest.json)의 구분
--   place_label     품목 이름 · door_color 예림 도어 자재 이름 「이름 · 이름」
--   created_at      2026-12-09 00:00 UTC 에서 1분씩 앞으로 — 0076 의 36장(2026-11-20)보다 위, 앱 차례 그대로
--   consent_training false — AI 로 만든 사진이다. 학습 자료로 쓰지 않는다
--
-- 그대로 두는 것: 칸 · 정책 · 권한 · 함수 · 트리거. 행만 넣는다.
-- 다시 돌려도 된다 — 같은 image_url 이 이미 있으면 넣지 않는다.
-- 되돌리기: DELETE FROM public.collection_posts WHERE image_url IN (아래 10개 주소) AND generation_id IS NULL;
-- =============================================

INSERT INTO public.collection_posts
    (image_url, category, place_label, door_color, source, hq_picked_at, consent_training, created_at, updated_at)
SELECT v.image_url, v.category, v.place_label, v.door_color, 'ai_render', now(), false,
       timestamptz '2026-12-09 00:00:00+00' - make_interval(mins => v.ord),
       now()
  FROM (VALUES
    ( 0, 'https://dadamfurniture.com/app/portfolio/mix-22.jpg', 'storage', '거실 TV장', '아크 얼그레이 · 던 오크'),
    ( 1, 'https://dadamfurniture.com/app/portfolio/mix-23.jpg', 'builtin', '침실 헤드보드장', '매트 코튼블루 · 세이 메이플'),
    ( 2, 'https://dadamfurniture.com/app/portfolio/mix-25.jpg', 'kitchen', '팬트리장', '아크 퓨어코튼 · 몽블랑 체스넛'),
    ( 3, 'https://dadamfurniture.com/app/portfolio/mix-24.jpg', 'other', '공부방 책상장', '매트 허니드롭 · 프리스틴오크'),
    ( 4, 'https://dadamfurniture.com/app/portfolio/mix-26.jpg', 'builtin', '드레스룸', '사피아노 그레이'),
    ( 5, 'https://dadamfurniture.com/app/portfolio/mix-28.jpg', 'kitchen', '일자형 주방', '세라믹 문 움브라 · 밤부'),
    ( 6, 'https://dadamfurniture.com/app/portfolio/mix-29.jpg', 'storage', '홈바장', '글로시 스모키올리브 · 브릭월넛'),
    ( 7, 'https://dadamfurniture.com/app/portfolio/mix-30.jpg', 'other', '거실 벽면 책장', '사하라 누아르 · 코임브라'),
    ( 8, 'https://dadamfurniture.com/app/portfolio/mix-27.jpg', 'builtin', '현관 신발장', '웨이비 퓨어코튼 · 오크마일드'),
    ( 9, 'https://dadamfurniture.com/app/portfolio/mix-31.jpg', 'interior', '파우더룸 화장대', '레더 크림 · 메탈 바이브레이션 실버')
  ) AS v(ord, image_url, category, place_label, door_color)
 WHERE NOT EXISTS (SELECT 1 FROM public.collection_posts p WHERE p.image_url = v.image_url)
 ORDER BY v.ord;

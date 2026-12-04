-- 0098 — 연출컷 품목 화면 이름 셋 바꾸기 (시공사례 게시물의 품목 이름)
--
-- 2026-12-04 대표님 「공간 · 품목 이름 정할 것」 답: 공간과 품목을 나눈다, 앱 전체.
--   서재(study) → 책장 · 사무실(office) → 책상장 · 침실(bedroom) → 헤드보드장
--   (「서재」 · 「사무실」 · 「침실」은 공간 이름으로 둔다)
-- AI 연출컷에서 온 시공사례 게시물(collection_posts.source = 'ai_render')은 0049 가 품목 이름을
-- place_label 에 채웠다 — 옛 이름 그대로인 줄만 새 이름으로 바꾼다. 손으로 고친 이름 · 직접 올린 사진은 그대로.
-- 아래 표는 품목 열 가지 전부의 화면 이름이다 (generate-api src/collection-post.js COLLECTION_PLACE_LABEL 과 같다 — 시험이 견준다).
-- 다시 돌려도 같다 (옛 이름인 줄만 바뀐다).

UPDATE public.collection_posts p
   SET place_label = v.place_label
  FROM (
    SELECT p2.id,
           CASE g.category
             WHEN 'sink' THEN '싱크대'
             WHEN 'island' THEN '아일랜드'
             WHEN 'wardrobe' THEN '붙박이장'
             WHEN 'storage' THEN '수납장'
             WHEN 'fridge' THEN '냉장고장'
             WHEN 'vanity' THEN '화장대'
             WHEN 'shoe' THEN '신발장'
             WHEN 'office' THEN '책상장'
             WHEN 'study' THEN '책장'
             WHEN 'bedroom' THEN '헤드보드장'
           END AS place_label,
           CASE g.category
             WHEN 'office' THEN '사무실'
             WHEN 'study' THEN '서재'
             WHEN 'bedroom' THEN '침실'
           END AS old_label
      FROM public.collection_posts p2
      JOIN public.generations g ON g.id = p2.generation_id
     WHERE p2.source = 'ai_render'
       AND g.category IN ('office', 'study', 'bedroom')
  ) v
 WHERE p.id = v.id
   AND p.place_label = v.old_label;

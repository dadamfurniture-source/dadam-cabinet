-- =============================================
-- 0090 — 실측에서 적는 엘리베이터
--
--   2026-12-03 대표님: 「현장 엘리베이터는 실측 단계에서 설정할 수 있도록 해줘」.
--   지금까지 엘리베이터는 플래너 「앱으로 보내기」 창에서 설계마다(design_site_info.has_elevator) 적었다 (2026-11-05).
--   실측은 설계 전 단계라 설계가 없다 → 프로젝트의 실측(project_visits, DB 0079) 줄에 적는다.
--   상판 발주서 · 시공 지시서 · 작업자 현장 정보는 설계의 프로젝트에서 가장 최근 실측 값을 먼저 읽고,
--   없으면 예전처럼 설계 값을 읽는다 (workflow-api site-info.js · work/jobs.js).
--
-- 바꾸는 것
--   project_visits.has_elevator  있음 true · 없음 false · 미확인 null
--     끝낸 실측에서도 고칠 수 있다 — 지킴이(0079)가 끝난 방문에서 막는 칸(상태 · 날짜 · 갈 사람 · 메모 · 때 · 사람)에 들지 않는다.
--     현장 사실이라 실측 뒤에 바로잡을 수 있어야 한다.
--
-- 바꾸지 않는 것
--   표 권한 · 정책 (service_role 만 — 0079), 지킴이 본문, design_site_info (예전 값은 그대로 읽힌다).
--
-- 다시 돌려도 된다.
-- =============================================

ALTER TABLE public.project_visits ADD COLUMN IF NOT EXISTS has_elevator boolean;

COMMENT ON COLUMN public.project_visits.has_elevator IS '실측에서 적은 엘리베이터 — 있음 true · 없음 false · 미확인 null (상판 반입 · 사다리차 판단). 끝낸 실측에서도 고친다 (2026-12-03)';

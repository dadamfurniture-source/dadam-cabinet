-- =============================================
-- 0087 회원 — 사진 AI 학습 · 품질 검증 동의 (2026-12-02 대표님 「처음 가입할 때 동의에 포함되도록 해줘」)
--
--   지금까지 사진 학습 동의는 연출컷마다 따로 켰다 (generations.consent_training — 「AI 학습 허용」 단추).
--   가입 동의 창(segan/consent.js)에 [선택] 한 칸을 더해, 동의한 회원이 만드는 연출컷은 처음부터 켜진 채로 만든다.
--   「품질 검증」은 본사가 새 그림 방식을 내놓기 전에 고객 사진으로 돌려 보고 눈으로 확인하는 일이다 (퓨전 관문 — DB 0085).
--
-- 바꾸는 것: profiles 에 두 칸
--   photo_learn_agreed_at     동의한 시각 (선택 동의 — 비우면 동의 없음)
--   photo_learn_withdrawn_at  마지막으로 끈 시각
--   혜택 · 새 소식(marketing_agreed_at · marketing_withdrawn_at)과 같은 모양이다. 켜고 끄는 것은 회원 본인
--   (profiles 는 본인 줄만 고친다 — 정책 · 권한은 그대로, 칸만 더한다).
--   연출컷에 싣는 것은 서버(generate-api)가 한다: 만들 때 이 칸이 있으면 consent_training = true. 연출컷마다 끄는 단추는 그대로.
--   상담 신청의 시공 사진 학습 동의(consultations.photo_learn_agreed_at, 0044)와는 따로다 — 그쪽은 수주의 완료 사진이다.
--
-- 다시 돌려도 된다.
-- =============================================

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS photo_learn_agreed_at timestamp with time zone;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS photo_learn_withdrawn_at timestamp with time zone;

COMMENT ON COLUMN public.profiles.photo_learn_agreed_at IS '사진 AI 학습 · 품질 검증 동의 시각 (선택, NULL = 동의 안 함) — 동의한 회원의 새 연출컷은 consent_training 이 켜진 채로 만든다 (0087 · 2026-12-02)';
COMMENT ON COLUMN public.profiles.photo_learn_withdrawn_at IS '사진 AI 학습 · 품질 검증 동의를 마지막으로 철회한 시각 (0087)';

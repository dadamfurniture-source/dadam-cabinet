-- =============================================
-- 0094 — 앱 안 알림함의 읽음
--
--   2026-12-03 대표님: 전체 워크플로우 잇기 1차 「앱 안 알림함 · 「알림 꺼짐」 경고」.
--   알림은 기기(푸시)로만 갔다. 켠 기기가 없으면 줄이 skipped(no_subscription)로 끝나 아무도 몰랐다
--   (12-03 제작 의뢰가 다담 공장 앞에서 멈춘 일). 이제 앱 위 막대의 종이 내 알림 줄을 보여 준다
--   (workflow-api push/inbox.js — GET /me/notifications · POST /me/notifications/read).
--
-- 바꾸는 것
--   notification_outbox.read_at   알림함에서 읽은 때 (없으면 안 읽음). 서버만 적는다.
--   읽음 칸이 있으면 정리(push/sender.js runPushCleanup)가 읽은 줄은 30일, 안 읽은 줄은 90일 뒤에 지운다
--   (예전에는 끝난 줄을 모두 30일).
--   알림함 목록을 사람 · 시각 순으로 읽는 색인.
--
-- 바꾸지 않는 것
--   표 권한 · 정책 (service_role 만 — 0016), 보내기 · 잡기(claim_notifications) · 정리 트리거, 다른 칸 · 제약.
--
-- 다시 돌려도 된다.
-- =============================================

ALTER TABLE public.notification_outbox ADD COLUMN IF NOT EXISTS read_at timestamp with time zone;

COMMENT ON COLUMN public.notification_outbox.read_at IS '앱 안 알림함에서 읽은 때 — 없으면 안 읽음. 서버(service_role)만 적는다 (2026-12-03, workflow-api push/inbox.js)';

CREATE INDEX IF NOT EXISTS idx_notification_outbox_inbox ON public.notification_outbox USING btree (user_id, created_at DESC);

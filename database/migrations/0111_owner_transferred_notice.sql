-- 0111 — 앱 알림 종류 owner_transferred (팩토리 대표를 넘겨받았다)
--
-- 2026-12-10 대표님 r9 「대표 넘기기 — 받는 분에게 알림」 (답 ① 바로 넘어가되 받는 분에게 알림)
--   account-api POST /partner/members/:user_id/owner 가 넘긴 뒤 받은 사람에게 한 줄 넣는다 (workers/account-api/src/push-outbox.js).
--   업체 칸 = 그 팩토리 — 알림함에 보이고, 그 팩토리 기기로 푸시가 간다 (workflow-api push/sender.js OWNER_KINDS).
--   업체 없이 넣는 종류(notification_outbox_company_check)는 바꾸지 않는다.
-- 다시 돌려도 같다 (제약을 지우고 다시 건다). 있는 행은 바꾸지 않는다.
-- 확인표: database/probes/0111-owner-transferred-notice.json (넣기 되는 것 · 막히는 것)

ALTER TABLE public.notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_kind_check;
ALTER TABLE public.notification_outbox
    ADD CONSTRAINT notification_outbox_kind_check CHECK (kind = ANY (ARRAY['order_request'::text, 'order_request_decided'::text, 'confirmation_decided'::text, 'partner_application'::text, 'billing_failed'::text, 'company_suspended'::text, 'consult_assigned'::text, 'work_invited'::text, 'work_registration'::text, 'work_assigned'::text, 'work_schedule'::text, 'ledger_pending'::text, 'ledger_returned'::text, 'assistant_brief'::text, 'ledger_notice'::text, 'as_request'::text, 'production_recommended'::text, 'production_offered'::text, 'production_answered'::text, 'production_cancelled'::text, 'work_link_request'::text, 'work_reply'::text, 'work_report'::text, 'system_check_failed'::text, 'stock_band_low'::text, 'trial_ending'::text, 'biz_cert_review'::text, 'biz_cert_decided'::text, 'as_factory'::text, 'install_change'::text, 'topup_charged'::text, 'topup_auto_stopped'::text, 'topup_expiring'::text, 'production_stage'::text, 'production_install'::text, 'measure_visit'::text, 'customer_update'::text, 'owner_transferred'::text]));

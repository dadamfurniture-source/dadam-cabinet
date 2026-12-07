-- 0101 — 고객 앱 알림 (notification_outbox.kind 'customer_update') · 상담 신청 때 시공 주소 (consultations.address)
--
-- 2026-12-07 대표님 5차 리허설 답
--   D5 「고객에게도 앱 알림」 — 확인서가 왔다 · 설치 날이 잡혔다(바뀌었다) · 완료 보고가 올라왔다 · A/S 를 받았다 · 끝냈다.
--      한 종류 customer_update 에 무엇인지(change)만 싣는다. 고객 기기는 업체에 묶이지 않는다(company_id 없음 — 서버 sender.js).
--   F28 「상담 신청 때 주소를 받자」 — 시공 주소 한 줄(200자). 업체에 넘기는 것은 동의 문구 판(consent_version)을 올린 뒤
--      (workflow-api distribution/company.js) — 이 파일은 칸만 만든다. 옛 상담은 비어 있다.
-- 다시 돌려도 같다 (제약을 지우고 다시 건다 · 열은 IF NOT EXISTS). 있는 행은 바꾸지 않는다.
-- 확인표: database/probes/0101-customer-update-address.json (넣기 되는 것 · 막히는 것)

-- 1) 알림 종류 -----------------------------------------------------------------------
ALTER TABLE public.notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_kind_check;
ALTER TABLE public.notification_outbox
    ADD CONSTRAINT notification_outbox_kind_check CHECK (kind = ANY (ARRAY['order_request'::text, 'order_request_decided'::text, 'confirmation_decided'::text, 'partner_application'::text, 'billing_failed'::text, 'company_suspended'::text, 'consult_assigned'::text, 'work_invited'::text, 'work_registration'::text, 'work_assigned'::text, 'work_schedule'::text, 'ledger_pending'::text, 'ledger_returned'::text, 'assistant_brief'::text, 'ledger_notice'::text, 'as_request'::text, 'production_recommended'::text, 'production_offered'::text, 'production_answered'::text, 'production_cancelled'::text, 'work_link_request'::text, 'work_reply'::text, 'work_report'::text, 'system_check_failed'::text, 'stock_band_low'::text, 'trial_ending'::text, 'biz_cert_review'::text, 'biz_cert_decided'::text, 'as_factory'::text, 'install_change'::text, 'topup_charged'::text, 'topup_auto_stopped'::text, 'topup_expiring'::text, 'production_stage'::text, 'production_install'::text, 'measure_visit'::text, 'customer_update'::text]));

-- 고객 알림은 업체 없이 넣는다 (0095 의 업체 없는 종류에 더한다)
ALTER TABLE public.notification_outbox DROP CONSTRAINT IF EXISTS notification_outbox_company_check;
ALTER TABLE public.notification_outbox
    ADD CONSTRAINT notification_outbox_company_check CHECK (company_id IS NOT NULL OR kind = ANY (ARRAY['partner_application'::text, 'work_invited'::text, 'work_registration'::text, 'work_assigned'::text, 'work_schedule'::text, 'biz_cert_decided'::text, 'topup_charged'::text, 'topup_auto_stopped'::text, 'topup_expiring'::text, 'customer_update'::text]));

-- 2) 상담 신청의 시공 주소 ----------------------------------------------------------------
ALTER TABLE public.consultations ADD COLUMN IF NOT EXISTS address text;
ALTER TABLE public.consultations DROP CONSTRAINT IF EXISTS consultations_address_check;
ALTER TABLE public.consultations
    ADD CONSTRAINT consultations_address_check CHECK (address IS NULL OR (char_length(address) BETWEEN 1 AND 200));

COMMENT ON COLUMN public.consultations.address IS '시공 주소 (상담 신청 때 고객이 적음, 200자) — 업체에 넘기는 것은 동의 문구 판을 올린 뒤 (2026-12-07 리허설 F28)';

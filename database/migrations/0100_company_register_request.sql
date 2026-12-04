-- 0100 — 회사 등록 요청 (partner_applications.kind 'register')
--
-- 2026-12-04 대표님 「에이전트 등급 본사 확인 안받아도 그냥 할 수 있도록 해주고, 회사 등록 요청하면 본사 평가 진행」
--   질문 페이지 답: ② 「회사 등록 요청」 단추를 따로 · 평가 받는 등급은 Expert · Agent.
--   Agent 는 이제 Manager · Expert 처럼 결제하면 바로 시작한다 (결제 서버가 신청을 묻지 않는다 — 표는 그대로).
--   활동 중인 Expert · Agent 팩토리 대표가 「회사 등록 요청」을 보내면 같은 표에 kind 'register' 한 줄 —
--   본사 연락 · 현장 미팅(meeting) → 평가 마침(approved, 쓴 것으로 used_at) | 보류(held).
--   plan = 요청할 때의 팩토리 등급 (expert | agent). 옛 신청(new · upgrade)은 plan agent 그대로.
-- 다시 돌려도 같다 (제약을 지우고 다시 건다). 있는 행은 바꾸지 않는다.

ALTER TABLE public.partner_applications DROP CONSTRAINT IF EXISTS partner_applications_kind_check;
ALTER TABLE public.partner_applications ADD CONSTRAINT partner_applications_kind_check
    CHECK (kind = ANY (ARRAY['new'::text, 'upgrade'::text, 'register'::text]));

ALTER TABLE public.partner_applications DROP CONSTRAINT IF EXISTS partner_applications_plan_check;
ALTER TABLE public.partner_applications ADD CONSTRAINT partner_applications_plan_check
    CHECK (plan = 'agent'::text OR (kind = 'register'::text AND plan = 'expert'::text));

-- 회사 등록 요청은 팩토리가 있어야 한다 — partner_applications_upgrade_company_check(kind = 'new' OR company_id IS NOT NULL)가 이미 지킨다.

COMMENT ON TABLE public.partner_applications IS '팩토리 신청 — new · upgrade(옛 Agent 신청) · register(회사 등록 요청 → 본사 평가). 쓰기는 service_role 만. 신청자 계정을 지우면 함께 지운다';
COMMENT ON COLUMN public.partner_applications.kind IS 'new 새 업체 · upgrade Agent 로 올리기(옛 신청) · register 회사 등록 요청(Expert · Agent 팩토리 → 본사 평가)';

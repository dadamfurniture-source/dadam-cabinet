-- =============================================
-- 0110 — 문서 본문(design_documents.render_payload)은 서버로만
--
-- 2026-12-09 코드 점검에서 찾은 것:
--   design_documents 는 authenticated 에 표 전체 읽기가 열려 있고(0000), 구성원 읽기 정책(0007
--   design_documents_member_read)은 직책을 가리지 않는다. 서버(workflow-api)는 직원(staff)에게 견적의
--   원가 · 마진율 · 쓴 설정 · 단가를 빼고 주는데(documents.js documentForViewer · snapshots.js quoteForViewer),
--   직원이 자기 토큰으로 REST 에 design_documents?select=render_payload 를 물으면
--   render_payload.quote.cost · margin_rate · settings_used · prices_used 가 그대로 나온다.
--
-- 고치는 것 (0015 가 orders · design_snapshots 에 한 것과 같은 방식 — 칸 권한):
--   authenticated 의 표 전체 읽기를 거두고, render_payload 를 뺀 칸만 다시 준다.
--   서버(service_role)는 그대로 읽는다. 읽기 정책(만든 사람 · 업체 구성원)은 건드리지 않는다.
--   totals 는 고객 금액(공급가 · 부가세 · 합계) · 장수뿐이라 그대로 읽힌다 (documents.js — 업체 구성원 누구나 본다).
--   이 표에 칸을 더하면 아래 GRANT SELECT (…) 에도 더해야 읽힌다.
--
-- 화면: 이 표를 직접(REST) 읽는 화면은 없다 — segan/ · js/ · admin/ · planner/ · *.html, 앱 플래너(dadam-planner-lite)
--   모두 workflow-api 로만 읽는다 (2026-12-09 확인). select=* 로 직접 읽던 곳이 있었다면 이 뒤로는 42501 이다.
--
-- 다시 돌려도 된다.
-- =============================================

REVOKE SELECT ON TABLE public.design_documents FROM authenticated;
GRANT SELECT (id, design_id, snapshot_id, doc_type, rev, doc_no, status, superseded_by, title, customer_name, customer_name_masked, totals, content_hash, share_token_hash, access_pin_hash, pin_fail_count, pin_locked_at, expires_at, first_viewed_at, view_count, decision, decided_at, signer_name, signer_ip_hash, signer_user_agent, created_by, created_at, updated_at) ON TABLE public.design_documents TO authenticated;

COMMENT ON COLUMN public.design_documents.render_payload IS '동결한 문서 본문 (견적 원가 · 마진율 · 쓴 설정 · 단가 포함) — authenticated 는 직접 읽지 못한다 (0110, 서버가 직책에 맞게 걸러 준다)';

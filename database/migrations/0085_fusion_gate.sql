-- =============================================
-- 0085 퓨전 관문 — 회차와 판정 (2026-12-02 대표님 승인 「세간AI 공간 연출컷 계획」 1단계)
--
--   대표님 계획 (보관함 「세간AI 공간 연출컷 계획」 7. 개발 순서 1):
--     · 「퓨전 품질 검증 (관문)」 — 화면 없이 현장 사진 20장 × 참고 사진 5장으로 돌려 구조가 안 틀어지는지 확인.
--       여기서 통과 못 하면 나머지는 의미 없음.
--   대표님이 정한 것 (2026-12-02):
--     · 통과 = 대표님 눈 판정으로 100건 가운데 90건 이상.
--     · 사진 = 대표님이 주시는 사진 + 「AI 학습 허용」을 켠 연출컷의 방 사진.
--
-- 바꾸는 것:
--   1) fusion_gate_runs — 관문 한 회차가 한 줄.
--        round    회차 번호 (0 = 그림 없이 구조 읽기의 흔들림만 잰다, 1 부터 = 그림을 그린다)
--        kind     spread(구조 읽기 흔들림) | fusion(그림)
--        params   그 회차에 얼려 둔 값 — 지시문 판 · 구조 모델 · 허용 오차 · 온도 · 색 바꿈 표본 수 (회차끼리 견줄 근거)
--        photos   그 회차의 사진 세트 — { sites:[{key,path,label,source}], refs:[{key,path,label,source}] }
--                 (버킷 generations 의 gate/<회차>/… 로 복사해 둔 자리. 고객이 원본을 지워도 회차끼리 같은 사진으로 견준다)
--        result   회차 요약 (0회차의 흔들림 표 등)
--        closed_at  끝낸 때 — 끝낸 회차는 판정을 더 받지 않는다
--   2) fusion_gate_items — 조합(현장 사진 × 참고 사진 × 갈래) 하나가 한 줄.
--        generation_id  그 조합으로 만든 연출컷 (generations — options.gate 표시가 붙은 행)
--        verdict  대표님 판정 ok(○) | bad(×) — 비어 있으면 아직 안 봄
--        reason   × 의 사유 — opening(창 · 문) · wall(벽 · 천장) · camera(찍은 각도) · finish(마감) · furniture(가구만 문제) · other
--        memo     한 줄 메모 (300자까지)
--        judged_by · judged_at  판정한 사람과 때
--      한 회차 안에서 같은 조합은 한 줄 ((run_id, site_key, ref_key, arm) 유일).
--
-- 읽기 · 쓰기: 두 표 모두 정책이 없다 — anon · authenticated 는 읽지도 쓰지도 못한다.
--   서버(service_role, generate-api 의 본사 전용 관문 라우트)만 쓰고 읽는다.
-- 이미 있는 줄 · 표는 바뀌지 않는다.
-- =============================================

-- 1) 회차 --------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.fusion_gate_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    round integer NOT NULL,
    kind text NOT NULL,
    label text,
    params jsonb DEFAULT '{}'::jsonb NOT NULL,
    photos jsonb DEFAULT '{"sites": [], "refs": []}'::jsonb NOT NULL,
    result jsonb,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    CONSTRAINT fusion_gate_runs_pkey PRIMARY KEY (id),
    CONSTRAINT fusion_gate_runs_round_check CHECK ((round >= 0) AND (round <= 999)),
    CONSTRAINT fusion_gate_runs_kind_check CHECK (kind = ANY (ARRAY['spread'::text, 'fusion'::text])),
    CONSTRAINT fusion_gate_runs_label_check CHECK ((label IS NULL) OR (char_length(label) <= 120)),
    CONSTRAINT fusion_gate_runs_params_check CHECK (jsonb_typeof(params) = 'object'::text),
    CONSTRAINT fusion_gate_runs_photos_check CHECK (jsonb_typeof(photos) = 'object'::text),
    CONSTRAINT fusion_gate_runs_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.fusion_gate_runs IS '퓨전 관문의 회차 (0085 · 2026-12-02 세간AI 공간 연출컷 계획 1단계). 회차마다 사진 세트와 얼린 값(지시문 판 · 모델 · 허용 오차)을 둔다. 서버만 쓰고 읽는다.';

CREATE INDEX IF NOT EXISTS idx_fusion_gate_runs_created ON public.fusion_gate_runs USING btree (created_at DESC);

-- 2) 조합과 판정 --------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.fusion_gate_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid NOT NULL,
    site_key text NOT NULL,
    ref_key text NOT NULL,
    arm text DEFAULT 'main'::text NOT NULL,
    generation_id uuid,
    verdict text,
    reason text,
    memo text,
    judged_by uuid,
    judged_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fusion_gate_items_pkey PRIMARY KEY (id),
    CONSTRAINT fusion_gate_items_combo_key UNIQUE (run_id, site_key, ref_key, arm),
    CONSTRAINT fusion_gate_items_keys_check CHECK ((site_key ~ '^[a-z0-9-]{1,24}$'::text) AND (ref_key ~ '^[a-z0-9-]{1,24}$'::text) AND (arm ~ '^[a-z0-9-]{1,24}$'::text)),
    CONSTRAINT fusion_gate_items_verdict_check CHECK ((verdict IS NULL) OR (verdict = ANY (ARRAY['ok'::text, 'bad'::text]))),
    CONSTRAINT fusion_gate_items_reason_check CHECK ((reason IS NULL) OR (reason = ANY (ARRAY['opening'::text, 'wall'::text, 'camera'::text, 'finish'::text, 'furniture'::text, 'other'::text]))),
    CONSTRAINT fusion_gate_items_reason_only_bad_check CHECK ((reason IS NULL) OR (verdict = 'bad'::text)),
    CONSTRAINT fusion_gate_items_memo_check CHECK ((memo IS NULL) OR (char_length(memo) <= 300)),
    CONSTRAINT fusion_gate_items_judged_check CHECK ((verdict IS NULL) = (judged_at IS NULL)),
    CONSTRAINT fusion_gate_items_run_fkey FOREIGN KEY (run_id) REFERENCES public.fusion_gate_runs(id) ON DELETE CASCADE,
    CONSTRAINT fusion_gate_items_generation_fkey FOREIGN KEY (generation_id) REFERENCES public.generations(id) ON DELETE SET NULL,
    CONSTRAINT fusion_gate_items_judged_by_fkey FOREIGN KEY (judged_by) REFERENCES auth.users(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.fusion_gate_items IS '퓨전 관문의 조합과 판정 (0085). 현장 사진 × 참고 사진 × 갈래 하나가 한 줄 — 만든 연출컷과 대표님 판정(ok · bad)과 사유. 서버만 쓰고 읽는다.';

CREATE INDEX IF NOT EXISTS idx_fusion_gate_items_run ON public.fusion_gate_items USING btree (run_id, site_key, ref_key);
CREATE INDEX IF NOT EXISTS idx_fusion_gate_items_generation ON public.fusion_gate_items USING btree (generation_id) WHERE (generation_id IS NOT NULL);

-- 3) 권한 — 서버만 ------------------------------------------------------------------------

ALTER TABLE public.fusion_gate_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fusion_gate_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.fusion_gate_runs FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.fusion_gate_items FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fusion_gate_runs TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fusion_gate_items TO service_role;

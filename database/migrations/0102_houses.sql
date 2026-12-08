-- =============================================
-- 0102 우리 집 · 공간 — 연출컷 탭 공간 맵 (2026-12-08 대표님 「이대로 진행」 · 안 B)
--
--   연출컷 탭이 「집 한 채 = 공간 맵」이 된다. 가운데 공간에서 현장 사진 · 참고 사진을 골라 변환하고,
--   바깥 공간을 누르면 가운데로 온다. 이 표는 고객 본인의 집만 담는다
--   (2026-12-08 답 「고객 집 먼저」 — 영업사원이 프로젝트 안에서 쓰는 집은 다음 차례).
--
--   houses — 계정마다 하나
--     user_id     고객 (auth.users — 계정을 지우면 같이 지워진다), 계정마다 하나 (UNIQUE)
--     name        집 이름 (기본 「우리 집」, 1 ~ 20자)
--
--   house_rooms — 집의 공간 (집마다 1 ~ 10개 — 2026-12-04 답 「1 ~ 10」. 10개 넘게는 아래 트리거가 막는다,
--                 「하나는 남긴다」는 화면이 지킨다 — 집을 지울 때 공간이 같이 지워져야 해서 DB 에서는 막지 않는다)
--     house_id    집 (지우면 같이)
--     kind        공간 종류 — segan/house-data.js SPACES 키와 같다 (시험이 같은지 본다)
--     name        고객이 고칠 수 있는 이름 (「작은방 2」 「아들 방」, 1 ~ 20자)
--     position    맵의 꼭지점 차례 (0 ~ 9)
--     pick_generation_id · pick_index  이 공간의 대표 그림 (본인 연출컷의 몇 번째 장). 연출컷을 지우면 비워진다
--
--   generations.house_room_id — 이 연출컷을 만든 공간. 서버(generate-api POST /api/generate)만 적는다
--     (본인 공간인지 서버가 확인). 공간을 지워도 연출컷은 「내 연출컷」에 남는다 (2026-12-04 답 ①) → SET NULL.
--
-- 읽기 · 쓰기:
--   authenticated — 본인 집 · 공간만 읽고 · 넣고 · 고치고 · 지운다 (화면이 Supabase 로 바로).
--                   대표 그림은 본인 연출컷만 고를 수 있다. generations.house_room_id 는 읽기만.
--   anon — 아무것도 못 한다 (로그인 전 맵은 그 기기에만 담는다 — 2026-12-08 답).
-- 확인표: database/probes/0102-houses.json (scripts/rls-probe.mjs)
-- 다시 돌려도 된다 (IF NOT EXISTS · DROP … IF EXISTS 다음 CREATE · OR REPLACE).
-- =============================================

CREATE TABLE IF NOT EXISTS public.houses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name text DEFAULT '우리 집'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT houses_pkey PRIMARY KEY (id),
    CONSTRAINT houses_user_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
    CONSTRAINT houses_user_key UNIQUE (user_id),
    CONSTRAINT houses_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 20)
);

CREATE TABLE IF NOT EXISTS public.house_rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    house_id uuid NOT NULL,
    kind text NOT NULL,
    name text NOT NULL,
    "position" smallint DEFAULT 0 NOT NULL,
    pick_generation_id uuid,
    pick_index smallint,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT house_rooms_pkey PRIMARY KEY (id),
    CONSTRAINT house_rooms_house_fkey FOREIGN KEY (house_id) REFERENCES public.houses(id) ON DELETE CASCADE,
    CONSTRAINT house_rooms_pick_fkey FOREIGN KEY (pick_generation_id) REFERENCES public.generations(id) ON DELETE SET NULL,
    CONSTRAINT house_rooms_kind_check CHECK (kind = ANY (ARRAY['kitchen'::text, 'living'::text, 'bedroom_main'::text, 'bedroom_small'::text, 'kids'::text, 'dressroom'::text, 'study'::text, 'office'::text, 'laundry'::text, 'entrance'::text, 'other'::text])),
    CONSTRAINT house_rooms_name_check CHECK (char_length(btrim(name)) BETWEEN 1 AND 20),
    CONSTRAINT house_rooms_position_check CHECK ("position" BETWEEN 0 AND 9),
    CONSTRAINT house_rooms_pick_index_check CHECK (pick_index IS NULL OR (pick_index BETWEEN 0 AND 3))
);

CREATE INDEX IF NOT EXISTS idx_house_rooms_house ON public.house_rooms USING btree (house_id, "position");
CREATE INDEX IF NOT EXISTS idx_house_rooms_pick ON public.house_rooms USING btree (pick_generation_id) WHERE (pick_generation_id IS NOT NULL);

ALTER TABLE public.generations ADD COLUMN IF NOT EXISTS house_room_id uuid;
ALTER TABLE public.generations DROP CONSTRAINT IF EXISTS generations_house_room_fkey;
ALTER TABLE public.generations ADD CONSTRAINT generations_house_room_fkey
    FOREIGN KEY (house_room_id) REFERENCES public.house_rooms(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_generations_house_room ON public.generations USING btree (house_room_id) WHERE (house_room_id IS NOT NULL);

-- 고칠 때 updated_at
CREATE OR REPLACE FUNCTION public.houses_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_houses_touch ON public.houses;
CREATE TRIGGER trg_houses_touch
    BEFORE UPDATE ON public.houses
    FOR EACH ROW EXECUTE FUNCTION public.houses_touch();

DROP TRIGGER IF EXISTS trg_house_rooms_touch ON public.house_rooms;
CREATE TRIGGER trg_house_rooms_touch
    BEFORE UPDATE ON public.house_rooms
    FOR EACH ROW EXECUTE FUNCTION public.houses_touch();

-- 집마다 공간 10개까지 (같은 집에 동시에 넣어도 넘지 않게 집 줄을 잠근다)
CREATE OR REPLACE FUNCTION public.house_rooms_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    PERFORM 1 FROM public.houses WHERE id = NEW.house_id FOR UPDATE;
    IF (SELECT count(*) FROM public.house_rooms WHERE house_id = NEW.house_id) >= 10 THEN
        RAISE EXCEPTION 'house_rooms_limit: 공간은 10개까지' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_house_rooms_limit ON public.house_rooms;
CREATE TRIGGER trg_house_rooms_limit
    BEFORE INSERT ON public.house_rooms
    FOR EACH ROW EXECUTE FUNCTION public.house_rooms_limit();

ALTER TABLE public.houses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.house_rooms ENABLE ROW LEVEL SECURITY;

-- houses — 본인 것만
DROP POLICY IF EXISTS houses_select ON public.houses;
CREATE POLICY houses_select ON public.houses
    FOR SELECT
    TO authenticated
    USING ((user_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS houses_insert ON public.houses;
CREATE POLICY houses_insert ON public.houses
    FOR INSERT
    TO authenticated
    WITH CHECK ((user_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS houses_update ON public.houses;
CREATE POLICY houses_update ON public.houses
    FOR UPDATE
    TO authenticated
    USING ((user_id = (SELECT auth.uid())))
    WITH CHECK ((user_id = (SELECT auth.uid())));

DROP POLICY IF EXISTS houses_delete ON public.houses;
CREATE POLICY houses_delete ON public.houses
    FOR DELETE
    TO authenticated
    USING ((user_id = (SELECT auth.uid())));

-- house_rooms — 본인 집의 공간만. 대표 그림은 본인 연출컷만
DROP POLICY IF EXISTS house_rooms_select ON public.house_rooms;
CREATE POLICY house_rooms_select ON public.house_rooms
    FOR SELECT
    TO authenticated
    USING ((EXISTS (SELECT 1 FROM public.houses h WHERE h.id = house_rooms.house_id AND h.user_id = (SELECT auth.uid()))));

DROP POLICY IF EXISTS house_rooms_insert ON public.house_rooms;
CREATE POLICY house_rooms_insert ON public.house_rooms
    FOR INSERT
    TO authenticated
    WITH CHECK ((EXISTS (SELECT 1 FROM public.houses h WHERE h.id = house_rooms.house_id AND h.user_id = (SELECT auth.uid())))
        AND (pick_generation_id IS NULL OR EXISTS (SELECT 1 FROM public.generations g WHERE g.id = house_rooms.pick_generation_id AND g.user_id = (SELECT auth.uid()))));

DROP POLICY IF EXISTS house_rooms_update ON public.house_rooms;
CREATE POLICY house_rooms_update ON public.house_rooms
    FOR UPDATE
    TO authenticated
    USING ((EXISTS (SELECT 1 FROM public.houses h WHERE h.id = house_rooms.house_id AND h.user_id = (SELECT auth.uid()))))
    WITH CHECK ((EXISTS (SELECT 1 FROM public.houses h WHERE h.id = house_rooms.house_id AND h.user_id = (SELECT auth.uid())))
        AND (pick_generation_id IS NULL OR EXISTS (SELECT 1 FROM public.generations g WHERE g.id = house_rooms.pick_generation_id AND g.user_id = (SELECT auth.uid()))));

DROP POLICY IF EXISTS house_rooms_delete ON public.house_rooms;
CREATE POLICY house_rooms_delete ON public.house_rooms
    FOR DELETE
    TO authenticated
    USING ((EXISTS (SELECT 1 FROM public.houses h WHERE h.id = house_rooms.house_id AND h.user_id = (SELECT auth.uid()))));

REVOKE ALL ON TABLE public.houses FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.houses TO authenticated;
GRANT INSERT (user_id, name) ON TABLE public.houses TO authenticated;
GRANT UPDATE (name) ON TABLE public.houses TO authenticated;
GRANT ALL ON TABLE public.houses TO service_role;

REVOKE ALL ON TABLE public.house_rooms FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.house_rooms TO authenticated;
GRANT INSERT (house_id, kind, name, "position") ON TABLE public.house_rooms TO authenticated;
GRANT UPDATE (name, "position", pick_generation_id, pick_index) ON TABLE public.house_rooms TO authenticated;
GRANT ALL ON TABLE public.house_rooms TO service_role;

GRANT SELECT (house_room_id) ON TABLE public.generations TO authenticated;

REVOKE ALL ON FUNCTION public.houses_touch() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.house_rooms_limit() FROM PUBLIC, anon, authenticated;

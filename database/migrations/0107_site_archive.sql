-- =============================================
-- 0107 현장 자료 — 지난 현장 사진 · 실측 치수 데이터베이스 (2026-12-09 대표님 「진행」)
--
--   대표님 (2026-12-09): 「삼성노트 현장 사진은 시공사례에 올리는 거 아니고, 데이터베이스로 사용할 거임」
--     · 둘 곳 = 앱 DB 비공개 (본사만 · 서버만 읽는다). 시공사례(collection_posts)와 따로다.
--     · 쓰임 = AI 학습 · 관문 검사 + 비슷한 현장 찾기 + 견적 · 실측 참고.
--     · 현장 이름은 단지 이름까지만 (동 · 호수 · 번지 · 사람 이름 · 전화번호는 넣지 않는다).
--     · 사진은 긴 변 2,048px JPEG 로 줄여 둔다 (+ 목록용 작은 그림). 손글씨 없는 현장 사진만.
--       손글씨 스케치에 있던 치수는 글(site_archive_measures)로만 둔다.
--
-- 바꾸는 것:
--   1) site_archive_sites — 현장(노트) 하나가 한 줄.
--        source · source_ref   어디서 왔나 (samsung_notes · 노트 번호 '002') — 같은 출처 같은 번호는 한 줄 (다시 올려도 겹치지 않게)
--        measured_on          실측한 날 (노트 만든 날)
--        site_name            단지 이름 (동 · 호수 뺌, 80자까지 — 비어 있을 수 있다)
--        spaces               노트에 든 공간 (아래 공간 열쇠)
--        memo                 노트 메모 (전화번호 · 계좌 · 사람 이름 뺌, 4,000자까지)
--   2) site_archive_photos — 현장 사진 한 장이 한 줄.
--        space                공간 열쇠 하나 (kitchen 주방 · fridge 냉장고장 · wardrobe 붙박이장 · shoe 신발장 · dressroom 드레스룸 ·
--                             storage 수납장 · vanity 화장대 · study 책상·책장 · bath 욕실 · utility 다용도실 · living 거실장 ·
--                             veranda 베란다 · commercial 상업 공간 · material 자재·제품 · other 기타)
--        path · thumb_path    버킷 site-archive 안의 자리 (p/<id>.jpg · t/<id>.jpg)
--        width · height · bytes  줄인 사진의 크기
--        description          무엇을 찍었나 (300자까지)
--      한 현장 안에서 같은 원본(source_ref '002_p01_03')은 한 줄.
--   3) site_archive_measures — 실측 치수 하나가 한 줄.
--        photo_id             그 치수를 적은 사진이 현장 사진으로 들어와 있으면 그 사진 (스케치면 비어 있다)
--        source_ref · seq     어느 사진 · 스케치의 몇 번째 치수인가 ('002_p01_01', 1) — 한 줄
--        raw                  노트에 적힌 그대로 ('W2223 (벽면 전체 폭)', 120자까지)
--        label                무엇을 쟀나 ('벽면 전체 폭', 80자까지)
--        axis                 W(폭) · H(높이) · D(깊이) · L(길이) — 노트에 글자가 붙어 있을 때만
--        mm · mm2             숫자 (mm). 「1200×550」 처럼 두 숫자면 mm2 에 둘째. 못 읽은 숫자면 비어 있다
--        uncertain            물음표가 붙었거나 「확인 필요」에 오른 치수
--        check_note           그 사진의 「확인 필요」 글 (300자까지)
--   4) 버킷 site-archive — 비공개 · JPEG 만 · 10MB 까지. storage 정책을 두지 않는다 (서버만 올리고 서명 주소로만 보여 준다).
--
-- 읽기 · 쓰기: 세 표 모두 정책이 없다 — anon · authenticated 는 읽지도 쓰지도 못한다.
--   서버(service_role — generate-api 의 본사 전용 「현장 자료」 라우트 · 올리기 도구)만 쓰고 읽는다.
-- 이미 있는 줄 · 표는 바뀌지 않는다.
-- =============================================

-- 1) 현장 ---------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.site_archive_sites (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    source text DEFAULT 'samsung_notes'::text NOT NULL,
    source_ref text NOT NULL,
    measured_on date,
    site_name text,
    spaces text[] DEFAULT '{}'::text[] NOT NULL,
    memo text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT site_archive_sites_pkey PRIMARY KEY (id),
    CONSTRAINT site_archive_sites_source_key UNIQUE (source, source_ref),
    CONSTRAINT site_archive_sites_source_check CHECK (source = ANY (ARRAY['samsung_notes'::text, 'upload'::text])),
    CONSTRAINT site_archive_sites_source_ref_check CHECK (source_ref ~ '^[A-Za-z0-9_-]{1,40}$'::text),
    CONSTRAINT site_archive_sites_site_name_check CHECK ((site_name IS NULL) OR (char_length(site_name) <= 80)),
    CONSTRAINT site_archive_sites_spaces_check CHECK (spaces <@ ARRAY['kitchen'::text, 'fridge'::text, 'wardrobe'::text, 'shoe'::text, 'dressroom'::text, 'storage'::text, 'vanity'::text, 'study'::text, 'bath'::text, 'utility'::text, 'living'::text, 'veranda'::text, 'commercial'::text, 'material'::text, 'other'::text]),
    CONSTRAINT site_archive_sites_memo_check CHECK ((memo IS NULL) OR (char_length(memo) <= 4000))
);

COMMENT ON TABLE public.site_archive_sites IS '현장 자료의 현장 (0107 · 2026-12-09 대표님 「데이터베이스로 사용」). 지난 현장(삼성노트 실측 노트) 하나가 한 줄 — 단지 이름까지만, 동 · 호수 · 연락처는 넣지 않는다. 서버만 쓰고 읽는다.';

CREATE INDEX IF NOT EXISTS idx_site_archive_sites_measured ON public.site_archive_sites USING btree (measured_on DESC);

-- 2) 사진 ---------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.site_archive_photos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    site_id uuid NOT NULL,
    source_ref text NOT NULL,
    space text NOT NULL,
    path text NOT NULL,
    thumb_path text,
    width integer,
    height integer,
    bytes integer,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT site_archive_photos_pkey PRIMARY KEY (id),
    CONSTRAINT site_archive_photos_ref_key UNIQUE (site_id, source_ref),
    CONSTRAINT site_archive_photos_path_key UNIQUE (path),
    CONSTRAINT site_archive_photos_source_ref_check CHECK (source_ref ~ '^[A-Za-z0-9_-]{1,40}$'::text),
    CONSTRAINT site_archive_photos_space_check CHECK (space = ANY (ARRAY['kitchen'::text, 'fridge'::text, 'wardrobe'::text, 'shoe'::text, 'dressroom'::text, 'storage'::text, 'vanity'::text, 'study'::text, 'bath'::text, 'utility'::text, 'living'::text, 'veranda'::text, 'commercial'::text, 'material'::text, 'other'::text])),
    CONSTRAINT site_archive_photos_path_check CHECK (path ~ '^p/[A-Za-z0-9_-]{1,64}\.jpg$'::text),
    CONSTRAINT site_archive_photos_thumb_path_check CHECK ((thumb_path IS NULL) OR (thumb_path ~ '^t/[A-Za-z0-9_-]{1,64}\.jpg$'::text)),
    CONSTRAINT site_archive_photos_size_check CHECK (((width IS NULL) OR ((width > 0) AND (width <= 10000))) AND ((height IS NULL) OR ((height > 0) AND (height <= 10000))) AND ((bytes IS NULL) OR ((bytes > 0) AND (bytes <= 10485760)))),
    CONSTRAINT site_archive_photos_description_check CHECK ((description IS NULL) OR (char_length(description) <= 300)),
    CONSTRAINT site_archive_photos_site_fkey FOREIGN KEY (site_id) REFERENCES public.site_archive_sites(id) ON DELETE CASCADE
);

COMMENT ON TABLE public.site_archive_photos IS '현장 자료의 사진 (0107). 손글씨 없는 현장 사진 한 장이 한 줄 — 버킷 site-archive(비공개)의 p/<id>.jpg(긴 변 2,048px) · t/<id>.jpg(목록용). 서버만 쓰고 읽는다.';

CREATE INDEX IF NOT EXISTS idx_site_archive_photos_site ON public.site_archive_photos USING btree (site_id);
CREATE INDEX IF NOT EXISTS idx_site_archive_photos_space ON public.site_archive_photos USING btree (space);

-- 3) 실측 치수 ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.site_archive_measures (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    site_id uuid NOT NULL,
    photo_id uuid,
    source_ref text NOT NULL,
    seq integer NOT NULL,
    space text,
    raw text NOT NULL,
    label text,
    axis text,
    mm integer,
    mm2 integer,
    uncertain boolean DEFAULT false NOT NULL,
    check_note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT site_archive_measures_pkey PRIMARY KEY (id),
    CONSTRAINT site_archive_measures_ref_key UNIQUE (site_id, source_ref, seq),
    CONSTRAINT site_archive_measures_source_ref_check CHECK (source_ref ~ '^[A-Za-z0-9_-]{1,40}$'::text),
    CONSTRAINT site_archive_measures_seq_check CHECK ((seq >= 1) AND (seq <= 999)),
    CONSTRAINT site_archive_measures_space_check CHECK ((space IS NULL) OR (space = ANY (ARRAY['kitchen'::text, 'fridge'::text, 'wardrobe'::text, 'shoe'::text, 'dressroom'::text, 'storage'::text, 'vanity'::text, 'study'::text, 'bath'::text, 'utility'::text, 'living'::text, 'veranda'::text, 'commercial'::text, 'material'::text, 'other'::text]))),
    CONSTRAINT site_archive_measures_raw_check CHECK ((char_length(raw) >= 1) AND (char_length(raw) <= 120)),
    CONSTRAINT site_archive_measures_label_check CHECK ((label IS NULL) OR (char_length(label) <= 80)),
    CONSTRAINT site_archive_measures_axis_check CHECK ((axis IS NULL) OR (axis = ANY (ARRAY['W'::text, 'H'::text, 'D'::text, 'L'::text]))),
    CONSTRAINT site_archive_measures_mm_check CHECK (((mm IS NULL) OR ((mm >= 0) AND (mm <= 99999))) AND ((mm2 IS NULL) OR ((mm2 >= 0) AND (mm2 <= 99999)))),
    CONSTRAINT site_archive_measures_check_note_check CHECK ((check_note IS NULL) OR (char_length(check_note) <= 300)),
    CONSTRAINT site_archive_measures_site_fkey FOREIGN KEY (site_id) REFERENCES public.site_archive_sites(id) ON DELETE CASCADE,
    CONSTRAINT site_archive_measures_photo_fkey FOREIGN KEY (photo_id) REFERENCES public.site_archive_photos(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.site_archive_measures IS '현장 자료의 실측 치수 (0107). 노트에 적힌 치수 하나가 한 줄 — 적힌 그대로(raw) · 무엇(label) · 폭/높이/깊이/길이(axis) · mm. 공간마다 치수 분포 · 치수로 비슷한 현장 찾기에 쓴다. 서버만 쓰고 읽는다.';

CREATE INDEX IF NOT EXISTS idx_site_archive_measures_site ON public.site_archive_measures USING btree (site_id);
CREATE INDEX IF NOT EXISTS idx_site_archive_measures_space_axis ON public.site_archive_measures USING btree (space, axis, mm);
CREATE INDEX IF NOT EXISTS idx_site_archive_measures_photo ON public.site_archive_measures USING btree (photo_id) WHERE (photo_id IS NOT NULL);

-- 4) 사진 버킷 — 비공개, 정책 없음 (서버만) ---------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('site-archive', 'site-archive', false, 10485760, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 5) 권한 — 서버만 ------------------------------------------------------------------------

ALTER TABLE public.site_archive_sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_archive_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_archive_measures ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.site_archive_sites FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.site_archive_photos FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.site_archive_measures FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.site_archive_sites TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.site_archive_photos TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.site_archive_measures TO service_role;

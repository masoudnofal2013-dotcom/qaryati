-- Arabic-aware village search (Member 3).
--
-- 1. qaryati_normalize(text): one normalization used both when indexing and when searching,
--    so "بيت إجزا", "بيت اجزا", "بيتِ إجزا" and "BEIT IJZA"/"beit ijza" compare equal:
--      - lower case (Latin)
--      - remove Arabic diacritics (tashkeel U+064B-U+065F, superscript alef U+0670) and tatweel (U+0640)
--      - unify alef forms   أ إ آ ٱ -> ا
--      - ta marbuta         ة -> ه
--      - alef maqsura       ى -> ي
--      - hamza on waw/ya    ؤ -> و , ئ -> ي
--      - collapse spaces and trim
--    IMMUTABLE + PARALLEL SAFE so PostgreSQL can build indexes on it.
--
-- 2. pg_trgm GIN indexes on the normalized names, so "contains" searches (LIKE '%...%')
--    use an index instead of reading every row.
--
-- Prisma cannot describe expression indexes in schema.prisma; they live only in this
-- migration (see docs/adr/ADR-arabic-search.md).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE OR REPLACE FUNCTION qaryati_normalize(input text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
AS $$
  SELECT btrim(
    regexp_replace(
      translate(
        regexp_replace(lower(input), '[ً-ٰٟـ]', '', 'g'),
        'أإآٱىةؤئ',
        'اااايهوي'
      ),
      '\s+', ' ', 'g'
    )
  )
$$;

CREATE INDEX "Village_nameAr_search_idx"
  ON "Village" USING gin (qaryati_normalize("nameAr") gin_trgm_ops);

CREATE INDEX "Village_nameEn_search_idx"
  ON "Village" USING gin (qaryati_normalize("nameEn") gin_trgm_ops);

CREATE INDEX "VillageName_name_search_idx"
  ON "VillageName" USING gin (qaryati_normalize("name") gin_trgm_ops);

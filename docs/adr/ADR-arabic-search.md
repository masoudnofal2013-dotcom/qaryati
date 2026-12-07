# ADR: Arabic-aware village search

- **Status:** Proposed. Migration `20261205120000_arabic_search` needs Member 1's approval before merge
- **Date:** 2026-12-05
- **Author:** Member 3 (touches Member 2's `villages.service.ts`, reviewed with Member 2)
- **Related:** `k6/perf-seed-villages.sql`, `k6/read-village-search.js`, `test/arabic-search.e2e-spec.ts`,
  `docs/performance-report.md` §9

## Context

`GET /api/v1/villages?search=` matched names with a plain `ILIKE '%term%'` on `nameAr`, `nameEn` and the
alternative names. Arabic is written in several equivalent ways, so the same village was found or missed
depending on how the user typed it:

- hamza forms: `إجزا` / `اجزا` / `أجزا`
- ta marbuta and ha: `سبسطية` / `سبسطيه`
- alif maqsura and ya: `مصلى` / `مصلي`
- diacritics and shadda: `ترمسعيّا` / `ترمسعيا`
- tatweel: `فلـــسطين`

On the performance dataset (20,000 villages, 40,000 names) `بيت إجزا` found 9 villages and `بيت اجزا` 5,
although both should find the same 14. `ترمسعيا` found **0** of 195. Every search was also a sequential scan
(46–94 ms), because a leading `%` cannot use a B-tree index.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **A. SQL normalization function + `pg_trgm` GIN expression indexes** | Fixes spelling and speed together; no new column; no write-path code; works for substring search | Raw-SQL migration (Prisma cannot describe expression indexes); writes get slower |
| B. Normalize in TypeScript and store a `searchName` column | Easy to read | Schema change on 2 tables; every create/update path must fill it; old rows need a backfill; still needs a trigram index for `%term%` |
| C. PostgreSQL full-text search (`tsvector`) | Ranking, stemming | No Arabic dictionary in stock PostgreSQL; matches whole words only, so `سبسط` finds nothing; does not fix hamza/ta marbuta |
| D. External search engine (Elasticsearch / Meilisearch) | Best relevance features | New service to run, sync and secure; far beyond the size of the data |

## Decision

**Option A.**

1. `qaryati_normalize(text)`: lower case; remove diacritics `U+064B–U+065F`, superscript alif `U+0670` and
   tatweel `U+0640`; map `أ إ آ ٱ → ا`, `ى → ي`, `ة → ه`, `ؤ → و`, `ئ → ي`; collapse spaces. It is
   `IMMUTABLE STRICT PARALLEL SAFE` and written in plain SQL, so PostgreSQL inlines it and can use it in an index.
2. GIN `gin_trgm_ops` indexes on `qaryati_normalize("nameAr")`, `qaryati_normalize("nameEn")` and
   `qaryati_normalize(VillageName."name")`.
3. The query normalizes the search term the same way and runs one `UNION` branch per index, so each branch is a
   Bitmap Index Scan. The other filters (governorate, status, public visibility) and the sort are unchanged.
4. **Short terms (fewer than 3 letters or digits) keep the old `ILIKE` query.** Trigrams need 3 characters;
   measured on the dataset, a 1–2 letter term through the normalized path took ~300 ms against ~45 ms before.
   Symbols and tatweel do not count as letters (`___` took 755 ms before this rule).
5. `%`, `_` and `\` in the term are escaped, so they are searched literally.

## Results

Same data and query, public view (EXPLAIN ANALYZE, warm cache):

| Term | Before: found | Before: time | After: found | After: time |
|---|---:|---:|---:|---:|
| بيت إجزا | 9 | 94 ms | **14** | 0.8 ms |
| بيت اجزا | 5 | 57 ms | **14** | 0.7 ms |
| سبسطيه | 70 | 55 ms | **205** | 6.1 ms |
| سبسطية | 135 | 62 ms | **205** | 6.2 ms |
| Sebastia | 205 | 46 ms | 205 | 2.9 ms |
| ترمسعيا | **0** | 50 ms | **195** | 6.6 ms |

All spellings of a name now return the same result set, and the queries are 7–100× faster.

## Consequences

- **Write cost:** inserting 5,000 villages took ~280 ms with the indexes against ~130 ms without them.
  That is about 0.03 ms per row. Villages are added by editors a few at a time, so this does not matter.
- **Disk:** 0.7 MB + 0.9 MB on `Village`, 10 MB on `VillageName` (40,000 rows).
- **Prisma:** expression indexes are not in `schema.prisma`. Before merging, check that Prisma does not plan to
  drop them:
  `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`.
  The output must not contain `DROP INDEX "..._search_idx"`.
- **Locale:** `pg_trgm` only builds trigrams from characters the database locale treats as letters. Check once
  on the Docker database with `EXPLAIN` that the Arabic query uses `Bitmap Index Scan on Village_nameAr_search_idx`.
- **Rollback:** `DROP INDEX` on the three indexes plus `DROP FUNCTION qaryati_normalize(text)`, then revert the
  service. No data is changed.
- The search does not rank results by similarity. The existing sort order is kept, so the API contract does not change.

# ADR: Composite index for landmark listing

- **Status:** Accepted — implemented in migration `20261128120000_landmark_composite_index`
- **Date:** 2026-11-28
- **Author:** Member 4 · schema change agreed with Member 1
- **Related:** `docs/performance-report.md`, `k6/read-landmarks.js`, `k6/write-landmarks.js`

## Context

`GET /api/v1/villages/:villageId/landmarks` returns the landmarks of one village filtered by `status`
(anonymous users always get VERIFIED), sorted by `name` and paginated. With 40,000 landmarks per village, the
k6 read scenario showed this endpoint as the slowest request: **p95 = 107.17 ms**, 2.6× slower than village
search.

`EXPLAIN ANALYZE` showed why. The only index was `Landmark_villageId_idx` (`villageId` alone), so PostgreSQL
read every landmark of the village, removed ~20,000 rows by the `status` filter in memory and sorted ~20,000
rows to return 20 (**91.37 ms** per query). The cost grows with the size of the village.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **A. Composite index `(villageId, status, name)` replacing `(villageId)`** | Removes both the filter and the sort; rows come pre-ordered and the scan stops at `LIMIT`; no code change; no cache to invalidate | Larger index entries than a single column |
| B. Add the composite index and keep `(villageId)` | Same read gain | Two indexes with the same leading column — the old one becomes redundant and only adds write cost |
| C. Cache the list in Redis | Very fast on repeated pages | Must be invalidated on every create, update, delete, verify and reject; stale-data risk on content that goes through review; does not help the first request or rare filter combinations |
| D. Index `(villageId, status)` only | Removes the filter | Still sorts ~20,000 rows per request |

## Decision

**Option A.** It targets the measured root cause directly. Column order follows the query: the two equality
conditions first (`villageId`, `status`), then the sort key (`name`). Because `villageId` is the leading
column, the new index also serves every query the old one served, so the old index is dropped instead of
kept as a duplicate.

```prisma
model Landmark {
  // …
  @@index([villageId, status, name])
}
```

## Consequences

Measured with the same data, scripts and load (fixed arrival rate under the 1200 req/min rate limit):

- **Landmark list:** p95 107.17 → **31.49 ms (−71 %)**, average 59.42 → 21.80 ms (−63 %).
- **Query:** 91.37 → **6.99 ms** (index scan of 20 rows, no filter, no sort).
- **Whole read scenario:** p95 69.42 → 40.26 ms (−42 %); village search unchanged (41.52 → 42.05 ms), which
  confirms the gain comes from this index.
- **Writes:** no regression — create p95 56.06 → 54.38 ms, update p95 34.33 → 32.60 ms, 0 % errors — because
  one index was replaced, not added.
- The same pattern can be applied to `HeritageItem`, `EconomicActivity` and `PublicFacility` if their data
  grows; not applied now because no measurement shows a problem there.

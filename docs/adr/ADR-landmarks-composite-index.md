# ADR: Composite index for landmark listing

- **Status:** Accepted (verified by measurement; schema change pending team PR)
- **Date:** 2026-11-24
- **Author:** Member 4
- **Related:** `docs/performance-report.md`, `k6/read-landmarks.js`

## Context

`GET /api/v1/villages/:villageId/landmarks` returns VERIFIED landmarks of one village, sorted by name and
paginated. With 40,000 landmarks per village, the k6 read scenario (50 VUs) measured
**p95 = 701.51 ms** — above the 500 ms target.

`EXPLAIN ANALYZE` showed the cause: the only index is on `villageId`, so PostgreSQL reads all 40,002 rows of
the village, removes 20,002 by the `status` filter in memory, and sorts 20,000 rows to return 20
(**169.9 ms** per query).

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **A. Composite index `(villageId, status, name)`** | Removes both the filter and the sort; rows come pre-ordered and the scan stops at `LIMIT`; transparent to the code | Extra index size; slightly slower inserts/updates on `Landmark` |
| B. Cache the list in Redis | Very fast on repeated pages | Must be invalidated on every create/update/delete/verify; does not help the first request or rare filter combinations; adds stale-data risk to data that goes through verification |
| C. Index on `(villageId, status)` only | Removes the filter | Still sorts 20,000 rows per request |
| D. Do nothing / larger hardware | No work | Cost grows with data size; does not fix the cause |

## Decision

**Option A.** It targets the measured root cause directly, needs no application-code change and no cache
invalidation logic. The column order follows the query: the two equality conditions first
(`villageId`, `status`), then the sort key (`name`).

Implemented with Prisma on the `Landmark` model:

```prisma
@@index([villageId, status, name])
```

## Consequences

- **Measured gain (same data, same script):** p95 701.51 → 140.53 ms (−80 %), average 254.65 → 42.93 ms
  (−83 %), throughput 47.6 → 74.5 req/s (+56 %), error rate 0 % in both runs. Single query 169.9 → 2.2 ms.
- **Cost:** one more index to maintain on writes. Measured with the write scenario at 20 create+update/s
  with the index in place: create p95 25.86 ms, update p95 17.33 ms, 0 % errors — no write problem.
- The existing single-column `villageId` index becomes redundant for this query (the composite index has
  `villageId` as its leading column); removing it can be considered later, after checking other queries.
- The same pattern applies to `HeritageItem`, `EconomicActivity` and `PublicFacility` if their data grows;
  not applied now because there is no measurement showing a problem there.

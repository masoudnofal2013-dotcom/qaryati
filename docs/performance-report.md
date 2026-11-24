# Performance & Load Testing Report

**Owner:** Member 4 · **Tool:** k6 v2.4.0 · **Scope (this round):** village landmarks endpoints

> Status: the read scenario has a full before/after cycle; the write scenario has a measured run with the
> new index in place. The authenticated login step and the village-search scenario will be added when the
> Auth and Villages modules are merged (see §8).

## 1. Test environment

| Item | Value |
|---|---|
| Machine | Windows 10 laptop (local), HP — CPU/RAM: TODO |
| Application | NestJS 12, run locally with `npm run start:dev` |
| Database | PostgreSQL 17 (Docker, `postgres:17-alpine`) |
| Cache | Redis 7.4 (Docker) — not used by the tested endpoints |
| Dataset | Seed data + **200,000 generated landmarks** (40,000 per test village, 50% VERIFIED / 50% PENDING), created with `k6/perf-seed.sql` |

Both runs (before and after) used the same machine, the same dataset and the same script, so the
numbers are directly comparable. Absolute values on a laptop are not production numbers; the
**relative difference** is what this report relies on.

## 2. Scenarios

| Scenario | Script | Load profile | Requests per iteration |
|---|---|---|---|
| Read-heavy | `k6/read-landmarks.js` | ramping VUs: 0→20 (20s) → 50 (1m) → 0 (20s) | `GET /villages/:id/landmarks?sortBy=name` · `GET /villages/:id/landmarks?type=…&sortBy=createdAt&order=desc&page=1..5` · `GET /landmarks/:id` |
| Write-oriented | `k6/write-landmarks.js` | constant 20 req/s for 1 min | `POST /villages/:id/landmarks` → `PATCH /landmarks/:id` |

Threshold used as the target: **p95 < 500 ms** and **error rate < 1 %**.

## 3. Baseline results (before)

Read-heavy scenario — `k6/results/read-before.json`

| Metric | Value |
|---|---|
| Average response time | **254.65 ms** |
| Median | 183.39 ms |
| p90 | 607.97 ms |
| **p95** | **701.51 ms** ❌ (target < 500 ms — threshold crossed) |
| Max | 1.33 s |
| Throughput | **47.6 req/s** (4,812 requests) |
| Error rate | **0.00 %** |

## 4. Bottleneck identification

The response time grew with the number of landmarks per village, so the database query was the first
suspect. `EXPLAIN ANALYZE` on the default listing query:

```sql
SELECT * FROM "Landmark"
WHERE "villageId" = '…065' AND status = 'VERIFIED'
ORDER BY name ASC LIMIT 20;
```

```
Limit (actual time=169.295..169.316 rows=20)
  -> Sort  Sort Key: name  Sort Method: top-N heapsort
     -> Bitmap Heap Scan on "Landmark" (rows=20000)
          Filter: (status = 'VERIFIED')
          Rows Removed by Filter: 20002
          -> Bitmap Index Scan on "Landmark_villageId_idx" (rows=40002)
Execution Time: 169.885 ms
```

**Root cause.** The only usable index is `Landmark_villageId_idx` (single column). To return 20 rows,
PostgreSQL:

1. reads **all 40,002** landmarks of the village through that index,
2. discards **20,002** of them in memory because the `status` filter is not in the index,
3. **sorts the remaining 20,000** rows by `name`,
4. keeps the first 20.

The work is proportional to the size of the village, not to the page size, and it is repeated for
every request — under 50 concurrent users this becomes the 700 ms p95.

## 5. Optimization applied

**Composite B-tree index on `(villageId, status, name)`** — the same column order as the query:
equality on `villageId`, equality on `status`, then the sort key `name`.

The hypothesis was verified first directly on the local database (no schema change):

```sql
CREATE INDEX test_landmark_idx ON "Landmark" ("villageId", status, name);
```

```
Limit (actual time=1.130..1.589 rows=20)
  -> Index Scan using test_landmark_idx on "Landmark" (rows=20)
       Index Cond: ("villageId" = '…065' AND status = 'VERIFIED')
Execution Time: 2.225 ms
```

No filter step, no sort step: the index already returns the rows in `name` order, and PostgreSQL stops
after 20. Single query: **169.9 ms → 2.2 ms (~76× faster)**.

It is made permanent through Prisma (`@@index([villageId, status, name])` on `Landmark` + migration)
in a separate small PR, as agreed in the team rules for schema changes. Decision record:
`docs/adr/ADR-landmarks-composite-index.md`.

## 6. Results after optimization

Same script, same data — `k6/results/read-after.json`

| Metric | Before | After | Change |
|---|---|---|---|
| Average response time | 254.65 ms | **42.93 ms** | **−83 %** |
| Median | 183.39 ms | 30.02 ms | −84 % |
| p90 | 607.97 ms | 105.95 ms | −83 % |
| **p95** | 701.51 ms ❌ | **140.53 ms** ✅ | **−80 %** |
| Max | 1.33 s | 373.6 ms | −72 % |
| Throughput | 47.6 req/s | **74.5 req/s** | **+56 %** |
| Requests completed | 4,812 | 7,458 | +55 % |
| Error rate | 0.00 % | 0.00 % | — |

The p95 target (< 500 ms) is now met with a wide margin. Throughput rose because each request holds
a database connection for a much shorter time, so the same 50 users complete more iterations.

## 7. Write-oriented scenario

`k6/write-landmarks.js` — constant **20 iterations/s** for 1 minute (each iteration = 1 create + 1 update),
run **with the composite index in place**, so the extra index-maintenance cost is included.
Results: `k6/results/write-baseline.json`

| Metric | All requests | `POST` create | `PATCH` update |
|---|---|---|---|
| Average | 15.33 ms | 18.67 ms | 11.99 ms |
| Median | 9.98 ms | 10.19 ms | 9.79 ms |
| p90 | 16.25 ms | 19.79 ms | 14.37 ms |
| **p95** | **23.21 ms** | **25.86 ms** | **17.33 ms** |
| Max | 719.76 ms | 719.76 ms | 125.13 ms |

| Metric | Value |
|---|---|
| Throughput | **39.8 req/s** (2,400 requests, 1,200 iterations) |
| Error rate | **0.00 %** (all 2,400 checks passed) |
| Dropped iterations | 1 of 1,201 |

All thresholds passed (p95 < 800 ms for create and update, error rate < 1 %). The single 720 ms maximum is
an isolated outlier at the start of the run (p95 is 26 ms); it does not indicate a write bottleneck.
**Conclusion:** the new index does not create a write problem at this load — write p95 stays around 25 ms.

## 8. Remaining work and known limitations

- **Write scenario without the index:** the write run above was taken with the index in place; a run on
  the old schema could isolate the exact index cost (expected to be small given the 25 ms p95).
- **Authentication:** the write scenario must log in first; added once the Auth module is merged.
- **Village search:** a read scenario on `GET /api/v1/villages?search=…` will be added when the
  Villages module is merged.
- **`count(*)`:** each list request also counts matching rows for pagination metadata. It now uses the
  new index too, but on very large villages it remains the most expensive part of the request; a cached
  or estimated count is a possible next step.
- **Other filters:** the `type` + `createdAt` sort path is not covered by this index. It was not the
  bottleneck in this run, so it was left unchanged — no optimization without evidence.

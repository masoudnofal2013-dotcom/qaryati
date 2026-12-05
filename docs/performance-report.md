# Performance & Load Testing Report

**Owner:** Member 4 · **Tool:** k6 v2.4.0 · **Branch:** `feature/content-swagger-performance` (based on `feature/final-integration`)

This report follows one evidence-based cycle: measure → find the bottleneck → apply one optimization →
measure again under exactly the same conditions.

## 1. Test environment

| Item | Value |
|---|---|
| Machine | Windows 10 laptop (local, HP) — CPU/RAM: Intel Core i3-8130U @ 2.20GHz, 4 GB RAM |
| Application | NestJS 12, `npm run start:dev`, full final-integration code: JWT guards, audit log, unified errors, request ID, Redis rate limiting |
| Database | PostgreSQL 17 (Docker, `postgres:17-alpine`) |
| Cache / rate limit | Redis 7.4 (Docker) |
| Dataset | Demo seed + **160,000 generated landmarks**: 40,000 on each of the 4 VERIFIED demo villages, 50 % VERIFIED / 50 % PENDING (`k6/perf-seed.sql`) |

**Same conditions for every run.** `perf-seed.sql` deletes earlier generated rows and rebuilds the same
dataset; it was run before each read scenario. Before and after runs used the same machine, data, scripts
and load profile; the only change between them is the index migration. Absolute values on a laptop are not
production numbers — the **relative difference** is what this report relies on.

## 2. Scenarios and load profile

The API allows **1200 requests/min per IP** (10/min for login + register). Both scenarios use a **fixed
arrival rate below that limit**, so the runs measure the API and not the rate limiter, and before/after
runs send exactly the same traffic. Runs were separated by at least 60 s (one rate-limit window).

| Scenario | Script | Load | Requests per iteration |
|---|---|---|---|
| Read-heavy (public) | `k6/read-landmarks.js` | 3 it/s for 2 min → 15 req/s (900/min) | `GET /villages?search=…` · `GET /villages/:id` · `GET /villages/:id/landmarks?sortBy=name` · `GET /villages/:id/landmarks?type=…&sortBy=createdAt&order=desc&page=1..5` · `GET /landmarks/:id` |
| Write-oriented (JWT) | `k6/write-landmarks.js` | 8 it/s for 1 min → 16 req/s (960/min) | login once in `setup()` (editor) · `POST /villages/:id/landmarks` (checked: `201` and `status = PENDING`) · `PATCH /landmarks/:id` |

Targets: **p95 < 500 ms** (read), **p95 < 800 ms** (create/update), **error rate < 1 %**, **checks > 99 %**.

## 3. Baseline (before)

Results: `k6/results/read-before.json`, `k6/results/write-before.json`

| Metric | Read — all requests | Read — `landmarks_list` | Read — `villages_search` | Write — all | Write — create | Write — update |
|---|---|---|---|---|---|---|
| Average | 36.37 ms | **59.42 ms** | 25.86 ms | 31.67 ms | 37.27 ms | 24.49 ms |
| Median | 36.99 ms | 51.15 ms | 22.17 ms | 25.14 ms | 31.02 ms | 23.64 ms |
| p90 | 57.27 ms | 77.59 ms | 39.37 ms | 47.59 ms | 52.25 ms | 30.03 ms |
| **p95** | 69.42 ms | **107.17 ms** | 41.52 ms | 53.17 ms | 56.06 ms | 34.33 ms |
| Max | 703.15 ms | 295.28 ms | 235.17 ms | 685.30 ms | 287.50 ms | 67.24 ms |
| Throughput | 14.93 req/s (1,806) | | | 15.83 req/s (964) | | |
| Error rate | 0.00 % | | | 0.00 % | | |

All thresholds passed — at this load the API is not overloaded. But the per-endpoint tags show the
bottleneck clearly: **the landmark list is the slowest request in the read scenario**, 2.6× slower than
village search at p95, and it is the request whose cost grows with the amount of data.

## 4. Bottleneck identification

Existing indexes on `Landmark` (`pg_indexes`):

```
Landmark_pkey          UNIQUE btree (id)
Landmark_villageId_idx        btree ("villageId")
```

`EXPLAIN ANALYZE` of the default list query (one village, public view):

```sql
SELECT * FROM "Landmark"
WHERE "villageId" = <verified village> AND status = 'VERIFIED'
ORDER BY name LIMIT 20;
```

```
Limit (actual time=90.896..90.900 rows=20)
  -> Sort  Sort Key: name  Sort Method: top-N heapsort
     -> Index Scan using "Landmark_villageId_idx" (rows=20000)
          Filter: (status = 'VERIFIED')
          Rows Removed by Filter: 20113
Execution Time: 91.366 ms
```

**Root cause.** Only `villageId` is indexed. To return 20 rows PostgreSQL reads all ~40,000 landmarks of the
village, discards ~20,000 in memory because `status` is not in the index, sorts the remaining 20,000 by
`name`, and keeps 20. The cost is proportional to the size of the village, not to the page size, and it is
paid on every request.

## 5. Optimization applied

One change: **composite B-tree index `(villageId, status, name)`** on `Landmark` — the same order as the
query: equality on `villageId`, equality on `status`, then the sort key `name`.

- Prisma: `@@index([villageId, status, name])` replaces `@@index([villageId])`.
- Migration: `prisma/migrations/20261128120000_landmark_composite_index/migration.sql`.
- **No duplicate index:** the new index has `villageId` as its leading column, so it serves every query the
  old single-column index served. Keeping both would only add write cost, so the migration drops the old one.
  After the migration `pg_indexes` shows only `Landmark_pkey` and `Landmark_villageId_status_name_idx`.
- Agreed with Member 1 before changing the schema (team rule). Decision record:
  `docs/adr/ADR-landmarks-composite-index.md`.

`EXPLAIN ANALYZE` after the migration:

```
Limit (actual time=4.403..6.270 rows=20)
  -> Index Scan using "Landmark_villageId_status_name_idx" (rows=20)
       Index Cond: (("villageId" = …) AND (status = 'VERIFIED'))
Execution Time: 6.988 ms
```

No filter step and no sort step: the index returns rows already ordered by `name`, and the scan stops after
20. Single query: **91.37 ms → 6.99 ms (≈13× faster)**.

## 6. Results after optimization

Same data, same scripts, same load. Results: `k6/results/read-after.json`, `k6/results/write-after.json`

### Read scenario

| Metric | `landmarks_list` before | after | change | All requests before | after | change |
|---|---|---|---|---|---|---|
| Average | 59.42 ms | **21.80 ms** | **−63 %** | 36.37 ms | 23.87 ms | −34 % |
| Median | 51.15 ms | 19.83 ms | −61 % | 36.99 ms | 24.60 ms | −33 % |
| p90 | 77.59 ms | 26.82 ms | −65 % | 57.27 ms | 36.81 ms | −36 % |
| **p95** | **107.17 ms** | **31.49 ms** | **−71 %** | 69.42 ms | **40.26 ms** | **−42 %** |
| Max | 295.28 ms | 66.49 ms | −77 % | 703.15 ms | 260.34 ms | −63 % |
| Iteration duration p95 | | | | 285.59 ms | 151.92 ms | −47 % |
| Requests / error rate | | | | 1,806 / 0 % | 1,806 / 0 % | same load |

**Control:** `villages_search` (not affected by the index) stayed the same — p95 41.52 ms → 42.05 ms. This
confirms that the gain comes from the index and not from a difference between the runs.

### Write scenario (cost of the extra index)

| Metric | Before | After | Change |
|---|---|---|---|
| Create p95 | 56.06 ms | 54.38 ms | ≈ 0 (within noise) |
| Update p95 | 34.33 ms | 32.60 ms | ≈ 0 |
| All writes p95 | 53.17 ms | 51.38 ms | ≈ 0 |
| Throughput | 15.83 req/s (964) | 15.86 req/s (964) | same load |
| Error rate / checks | 0 % / 100 % | 0 % / 100 % | — |

Every write also inserts an audit entry in the same transaction and passes JWT validation; even so, replacing
the index did not make writes slower at this load (one index was replaced, not added).

## 7. Conclusion

| | Before | After |
|---|---|---|
| Landmark list p95 | 107.17 ms | **31.49 ms (−71 %)** |
| Landmark list query (EXPLAIN) | 91.37 ms, filter + sort of 20,000 rows | **6.99 ms, index scan of 20 rows** |
| Read scenario p95 | 69.42 ms | 40.26 ms (−42 %) |
| Write p95 | 53.17 ms | 51.38 ms (no regression) |

The bottleneck was identified from per-endpoint k6 metrics and `EXPLAIN ANALYZE`, fixed with a single index
that matches the query, and verified by repeating the same runs.

## 8. Limitations and next steps

- **Load is capped by the rate limit** (1200 req/min per IP from one k6 machine). These runs show latency at
  a realistic load, not the maximum throughput of the API; a throughput test would need several client IPs or
  a test-only rate-limit configuration.
- **`count(*)` for pagination** now also uses the index, but on very large villages it is still the most
  expensive part of the list request; a cached or estimated count is a possible next step.
- **Other sort orders** (`type` + `createdAt`) are not covered by this index. They were not the bottleneck,
  so they were left unchanged — no optimization without evidence.
- **Other content tables** (heritage, economy, facilities) use the same query pattern; the same index can be
  applied if their data grows and a measurement shows the same problem.

## 9. Bonus optimizations (Member 3): Arabic search and public API cache

Same method as above: measure, read `EXPLAIN`, make one change, then measure again under the same conditions.
Data: `k6/perf-seed-villages.sql` on top of the demo seed (20,000 villages, 40,000 alternative names,
~21,000 population records). Decisions: `docs/adr/ADR-arabic-search.md`, `docs/adr/ADR-public-api-caching.md`.

### 9.1 Arabic-aware search (query level, EXPLAIN ANALYZE)

| Term | Before: found | Before: time | After: found | After: time |
|---|---:|---:|---:|---:|
| بيت إجزا | 9 | 94 ms | **14** | 0.8 ms |
| بيت اجزا | 5 | 57 ms | **14** | 0.7 ms |
| سبسطيه | 70 | 55 ms | **205** | 6.1 ms |
| سبسطية | 135 | 62 ms | **205** | 6.2 ms |
| Sebastia | 205 | 46 ms | 205 | 2.9 ms |
| ترمسعيا | 0 | 50 ms | **195** | 6.6 ms |

- Before: `Seq Scan on "Village"` + `Seq Scan on "VillageName"` (leading `%` cannot use a B-tree).
- After: `Bitmap Index Scan` on `Village_nameAr_search_idx`, `Village_nameEn_search_idx`, `VillageName_name_search_idx`.
- Terms shorter than 3 letters keep the old query (44–48 ms before and after), because trigrams cannot help them.
- Cost: inserting 5,000 villages ~280 ms with the indexes vs ~130 ms without (~0.03 ms per row); 11.5 MB of index.

### 9.2 Search under load (`k6/read-village-search.js`, 15 req/s, 2 min, cache off)

Before = `feature/final-integration` code; after = this branch + migration. Same data, same script.

| villages_search | Before | After | Change |
|---|---:|---:|---:|
| requests | 1,800 | 1,801 | |
| avg | 303.63 ms | **26.80 ms** | −91 % |
| median | 283.18 ms | 19.03 ms | −93 % |
| p90 | 371.98 ms | 48.63 ms | −87 % |
| p95 | 395.71 ms | **76.63 ms** | −81 % |
| max | 514.11 ms | 234.12 ms | −54 % |
| errors | 0.00 % | 0.00 % | |

Before the change the search p95 (396 ms) was close to the 500 ms target; after it is well below it.
The searched terms include both spellings of each name, so the "after" run also returns more correct results.

### 9.3 Public API cache (`k6/read-public-cache.js`, 15 req/s, 2 min)

Same data, code and script; only `PUBLIC_CACHE_ENABLED` changes between runs (API restarted in between).

| Endpoint | Cache off avg | Cache off p95 | Cache on avg | Cache on p95 | p95 change |
|---|---:|---:|---:|---:|---:|
| village_detail | 16.19 ms | 61.17 ms | 5.30 ms | 12.68 ms | −79 % |
| population_history | 11.34 ms | 35.85 ms | 3.91 ms | 8.21 ms | −77 % |
| landmarks_list | 12.88 ms | 40.28 ms | 3.74 ms | 9.03 ms | −78 % |
| governorate_report | 32.88 ms | 45.76 ms | 3.41 ms | 5.18 ms | **−89 %** |
| villages_search | 16.75 ms | 32.51 ms | 3.74 ms | 5.66 ms | −83 % |
| **all requests** | **18.05 ms** | **44.49 ms** | **4.11 ms** | **8.53 ms** | **−81 %** |
| cache hit ratio | 0 % | | 96.6 % | | |
| errors | 0.00 % (0 / 1,806) | | 0.06 % (1 / 1,806) | | |

The governorate report gains the most: it aggregates every population record (53–87 ms per query on this
dataset), and with the cache PostgreSQL computes it once per TTL or after a change instead of on every request.
The hit ratio is 96.6 % rather than 100 % because the first request for each URL (and each request after the
60 s TTL) is a MISS. The single failed request in the cache-on run is within the 1 % error threshold.

**Run notes.** k6 ran in Docker (`docker run --rm -v "${PWD}:/work" -w /work grafana/k6 run -e
BASE_URL=http://host.docker.internal:3000/api/v1 ...`) against `npm run start:dev`. The compose `app` container
must be stopped first (`docker compose stop app`); otherwise it also listens on port 3000 and answers instead of
the API under test. Runs were separated by at least 60 s (one rate-limit window).

### 9.4 Correctness checks for the cache

- Edit a verified village as an editor: the village goes back to `PENDING`, and the next visitor request is
  **404 `X-Cache: MISS`** (never the old cached copy). Covered by `test/public-cache.e2e-spec.ts`.
- Editors and admins always get `X-Cache: BYPASS`.
- Redis stopped: requests are still answered from PostgreSQL.

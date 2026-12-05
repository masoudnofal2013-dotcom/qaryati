# Performance: village profile, bulk creation, GeoJSON map and notifications

Measured on 2026-12-05. Branch based on `feature/final-integration` (`8155b39`).

## Environment

| Item | Value |
|---|---|
| Machine | Windows 11, Intel Core i7-10870H (16 threads), 24 GB RAM |
| Runtime | Node.js 24, PostgreSQL 17.0 (local, temporary instance), loopback network |
| Application | The whole application in one process, **rate limiter replaced** (no Redis in these runs) |

Absolute numbers belong to this machine; compare the two sides of each table. Everything
runs on loopback, so there is no network latency: a real client saves more by sending fewer
requests than these tables show.

## Reproducing

```bash
npm run test:performance          # profile, bulk and notifications (needs .env.test)
npm run build
node --require ./test/load-test-env.cjs test/performance/village-map-memory.cjs 100000
```

## 1. Village page: 7 requests against 1 profile request

30 items in every content section; 200 measured runs after 20 warm-up runs.

| Reader | Variant | Median | p95 | SQL statements |
|---|---|---|---|---|
| Visitor | 7 requests, one after another | 27.0 ms | 36.8 ms | 36 |
| Visitor | 7 requests, in parallel | 13.7 ms | 21.1 ms | 36 |
| Visitor | **1 profile request** | **14.2 ms** | **20.9 ms** | 38 |
| Editor (token) | 7 requests, one after another | 22.3 ms | 32.5 ms | 43 |
| Editor (token) | 7 requests, in parallel | 14.6 ms | 22.1 ms | 43 |
| Editor (token) | **1 profile request** | **10.4 ms** | **15.5 ms** | 36 |

**Reading the result.** Against sequential requests the profile is about twice as fast.
Against parallel requests it is **equal for a visitor** and about 29 % faster with a token,
where six user lookups disappear. The database work is essentially unchanged.

## 2. Creating 200 villages

Median of 5 runs after a warm-up run.

| Variant | Median | p95 | SQL statements (write only) | Including notifications |
|---|---|---|---|---|
| 200 × `POST /villages` | 1087 ms | 1195 ms | 1800 | 2200 |
| **1 × `POST /villages/bulk`** | **119 ms** | **139 ms** | **10** | **12** |

About **9 times faster** with 99 % fewer statements. The real API also limits requests per
minute, which counts 200 against 1.

## 3. GeoJSON map: streaming against loading everything

Each variant in its own process, 3 runs; the table shows the middle run. "Extra memory" is
the growth of the process's peak resident memory. `ANALYZE` is run after seeding.

| Villages | Variant | First byte | Total | Extra peak memory | With a 64 MB heap limit |
|---|---|---|---|---|---|
| 10,000 (3.3 MB) | buffered | 136 ms | 138 ms | 26 MB | completed |
| 10,000 | **streamed** | **30 ms** | 159 ms | **19 MB** | completed |
| 50,000 (16.8 MB) | buffered | 485 ms | 495 ms | 143 MB | completed |
| 50,000 | **streamed** | **29 ms** | 623 ms | **48 MB** | completed |
| 100,000 (33.5 MB) | buffered | 872 ms | 892 ms | 315 MB | **out of memory** |
| 100,000 | **streamed** | **31 ms** | 1160 ms | **130 MB** | **completed** |

**Reading the result.** The first byte no longer depends on the number of villages. Memory
is much lower, and the heap-limit run shows that streaming does not *need* memory in
proportion to the data (peak resident memory still grows because V8 collects lazily when it
has room). The price is a **longer total time**: about 15–30 % here.

The dataset sizes are far beyond the real number of villages; they show the behaviour.

**A pitfall found while measuring.** Without fresh table statistics (right after the bulk
load), PostgreSQL read and sorted all remaining rows for every batch: 10.3 ms per batch
instead of 0.66 ms at 50,000 villages, and 2.4 s in total instead of 0.6 s. Autovacuum
normally keeps the statistics current.

## 4. Notifications

150 approvals per variant, in alternating blocks of 25; 20 editors.

| `PATCH /landmarks/{id}/verify` | Median | p95 |
|---|---|---|
| Notifications off | 4.1 ms | 5.1 ms |
| Notifications on | 4.5 ms | 5.8 ms |

| Storing the notifications (after the response), 100 runs | Median | p95 |
|---|---|---|
| Review: 1 recipient | 1.5 ms | 2.5 ms |
| Submission: 20 recipients | 5.9 ms | 8.0 ms |

**Reading the result.** The approval request pays about 0.4 ms (median): delivery is not
awaited, but it shares the process and the connection pool. The "off" side skips delivery
only; the event is still published.

**Loss and duplication** are tested, not measured (`test/notifications.e2e-spec.ts`): 50
concurrent approvals give exactly 50 notifications, delivering an event again stores nothing,
and a rolled-back transaction sends nothing. What can still be lost is described in the
[ADR](adr/ADR-notifications-observer.md).

## Limits of these measurements

- One machine, one client, no concurrent load. No k6 run was made.
- The rate limiter (one Redis call per request) was not in the path; with it, every request
  costs a little more, which favours the variants that send fewer requests.

# Load tests (k6)

| Script | Scenario | Load | Auth |
|---|---|---|---|
| `read-landmarks.js` | Read-heavy: village search, village details, landmark list (filter/sort/paginate), landmark details | 3 it/s × 5 req = 15 req/s, 2 min | public |
| `write-landmarks.js` | Write-oriented: create landmark (always PENDING) + update; every write is audited in the same transaction | 8 it/s × 2 req = 16 req/s, 1 min | JWT (editor) |
| `perf-seed.sql` | 40,000 generated landmarks per verified village (up to 5); removes earlier generated rows first | — | — |

**Rate limit.** The API allows 1200 requests/min per IP (10/min for login + register). Both scenarios
use a fixed arrival rate below that limit, so a run never measures the limiter instead of the API.
Because the traffic is fixed, before/after runs are compared on latency, dropped iterations and errors.
Wait 60 s between two runs so they do not share a rate-limit window.

**Same data for every run.** Re-run `perf-seed.sql` before each read run: the write scenario adds rows,
and the seed removes them and rebuilds the same dataset.

```bat
:: 1. test data (local DB only) — before EVERY measured run
docker compose exec -T postgres psql -U qaryati -d qaryati < k6\perf-seed.sql

:: 2. read scenario
k6 run --summary-export=k6/results/read-before.json k6/read-landmarks.js

:: 3. wait 60 s, then the write scenario (editor demo user, password = the SEED_PASSWORD you used)
k6 run -e K6_EMAIL=editor@qaryati.example -e K6_PASSWORD=... --summary-export=k6/results/write-before.json k6/write-landmarks.js
```

Options: `-e BASE_URL=...`, `-e SEARCH_TERMS=a,b,c`.

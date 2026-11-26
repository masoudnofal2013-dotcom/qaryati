# Load tests (k6)

| Script | Scenario | Auth |
|---|---|---|
| `read-landmarks.js` | Read-heavy: village search, village details, landmark list (filter/sort/paginate), landmark details | public |
| `write-landmarks.js` | Write-oriented: create landmark (always PENDING) + update; every write is audited in the same transaction | JWT (editor) |
| `perf-seed.sql` | 40,000 generated landmarks per verified village (up to 5) (local DB only) | — |

All requests go to `/api/v1`. Village IDs are read from the public API in `setup()`; credentials come from
environment variables, never from the code.

```bat
:: 1. test data (local DB only)
docker compose exec -T postgres psql -U qaryati -d qaryati < k6\perf-seed.sql

:: 2. read scenario
k6 run --summary-export=k6/results/read-before.json k6/read-landmarks.js

:: 3. write scenario (editor demo user, password = the SEED_PASSWORD you used)
k6 run -e K6_EMAIL=editor@qaryati.example -e K6_PASSWORD=... --summary-export=k6/results/write-before.json k6/write-landmarks.js
```

Options: `-e BASE_URL=...`, `-e SEARCH_TERMS=a,b,c`.

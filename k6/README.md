# Load tests (k6)

| Script | Scenario |
|---|---|
| `read-landmarks.js` | Read-heavy: list (filter/sort/paginate) + details |
| `write-landmarks.js` | Write-oriented: create + update |
| `perf-seed.sql` | Fills the local DB with test data (local only) |

```bash
# 1. test data (local DB only)
docker compose exec -T postgres psql -U qaryati -d qaryati < k6/perf-seed.sql
# 2. baseline
k6 run --summary-export=k6/results/read-before.json k6/read-landmarks.js
k6 run --summary-export=k6/results/write-before.json k6/write-landmarks.js
```
Options: `-e BASE_URL=...`, `-e VILLAGE_IDS=id1,id2`, `-e TOKEN=...`.

# Village version history — measurement protocol

Status: measured locally on 2026-12-05 before integrating the other bonus branches. No equivalent before/after baseline exists; do not present these results as a speedup or production throughput.

The previous API did not have version listing/comparison/restore endpoints. There is no equivalent before/after latency baseline. Measure absolute latency and document the cost of the new functionality instead.

## Reproduction (PowerShell)

Run from the repository root, with the isolated `.env.test` configured for `qaryati_test` and Redis database `/1`:

```powershell
docker compose up -d postgres redis
$env:VERSION_HISTORY_BENCHMARK = '1'
try {
    npm run test:e2e -- --runInBand village-versions -t "measures version history endpoints"
} finally {
    Remove-Item Env:VERSION_HISTORY_BENCHMARK -ErrorAction SilentlyContinue
}
```

The opt-in E2E benchmark adds 1,000 synthetic full audit snapshots to its own fixture village (plus the two normal create/update entries). It runs five warm-up calls and 30 sequential measured HTTP calls per operation: list first page (20 items), detail, comparison, and restore. Restore refreshes `expectedUpdatedAt` after each successful call and creates extra audit entries. The test uses the normal test app setup without the global rate limiter, and uses the E2E fixture teardown to delete only its records. It is skipped in normal CI.

Record the emitted `VERSION_HISTORY_BENCHMARK` JSON, tested commit, date, operating system, CPU, RAM, Node version and database deployment. Report mean, p50 and p95 in milliseconds. All requests must return 200 for the benchmark to complete. The measured time includes local Supertest HTTP overhead, authentication, application work and database access; it is not a production throughput or stress test. There are no hard latency thresholds. A larger history, deeper pages and concurrent workloads are separate experiments.

## Benchmark Results — December 5, 2026

### Environment

- CPU: Intel Core i7-12700H
- Operating System: Windows 11
- Database: PostgreSQL 17 (Docker)
- ORM: Prisma 7.10.1
- Database isolation: qaryati_test
- Runtime: Node.js 26 project environment
- Tested source: version-history branch before bonus integration (exact benchmark commit and RAM were not recorded in the output)

### Workload

- Historical audit records: 1,002
- Measured operations: 4
- Samples per operation: 30
- Total measured requests: 120

### Results

| Operation | Mean (ms) | P50 (ms) | P95 (ms) |
|---|---:|---:|---:|
| List versions | 15.52 | 15.18 | 17.40 |
| Version details | 7.68 | 7.67 | 8.10 |
| Compare versions | 8.40 | 8.24 | 9.55 |
| Restore version | 23.74 | 21.01 | 36.47 |

### Analysis

All four operations achieved a P95 response time below 40 ms under the tested workload.

The restore operation has the highest latency because it includes validation, concurrency protection, a database update, and audit logging within a transaction.

Reusing the existing AuditLog table avoids introducing a separate version history table and additional schema migrations.

### Limitations

These results represent a local benchmark with synthetic data and a limited number of requests. Hardware information is recorded in the supplied report, not independently verified in the benchmark log. Notifications and the public-cache integration were added later; these numbers should not be attributed to the final integrated build. They do not establish maximum throughput or performance under concurrent production traffic.

### Conclusion

The benchmark passed successfully. Version history, comparison, and transactional restoration achieved low response times under the tested conditions.

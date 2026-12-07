# Qaryati | قريتي

A REST API for organizing, sourcing, and reviewing information about Palestinian villages.

**Advanced Software Engineering — An-Najah National University — Fall 2026**

Qaryati models village identities, geography, population records, history, cultural heritage, landmarks, economic activities, and public facilities. It supports a moderated contribution workflow, source attribution, and conflict-aware population reporting. Public reads expose verified content according to the applicable village and source visibility rules. The integrated bonus features add Arabic-aware search, village profiles, bulk creation, GeoJSON maps, staff version history and rollback, private notifications, and an optional public-response cache.

## Technology stack

| Area | Technology |
| --- | --- |
| Runtime and framework | Node.js 26, NestJS 12, TypeScript |
| Relational persistence | PostgreSQL 17, Prisma 7.10.1, parameterized raw SQL |
| Cache and rate limiting | Redis 7.4, ioredis (public-response cache opt-in) |
| Internal events | NestJS EventEmitter2, transaction-scoped change collection |
| Authentication | JWT (HS256), bcrypt |
| API documentation | OpenAPI / Swagger UI |
| External service | OpenStreetMap Nominatim |
| Testing | Jest, Supertest, k6 |
| Infrastructure and CI | Docker Compose, GitHub Actions |

## Architecture

Qaryati uses a **modular monolith** with a layered design. Each domain has its own NestJS module; controllers expose the API and delegate to services, which enforce domain rules and use Prisma or repository classes for persistence.

```mermaid
flowchart TD
    Client["API client / Swagger UI"] --> API["NestJS REST API: /api/v1"]
    API --> Security["Request ID, CORS, rate limiting, JWT, roles, validation"]
    Security --> Controllers["Domain controllers"]
    Controllers --> Services["Domain services / repositories"]
    Services --> Prisma["Prisma ORM / parameterized SQL"]
    Prisma --> PG[("PostgreSQL")]
    Services --> Audit["Central audit service"]
    Audit --> Prisma
    Prisma -. committed audited changes .-> Events["Notification observer"]
    Events --> Prisma
    Controllers --> Profile["Profile facade / version history / bulk / map"]
    Profile --> Services
    Security -. optional public cache .-> PublicCache[("Redis public cache")]
    Services --> Geo["Geocoding service"]
    Geo --> Cache[("Redis cache")]
    Geo --> Nominatim["Nominatim API"]
    Security --> Rate[("Redis rate-limit counters")]
    Controllers -. exceptions .-> Errors["Global exception filter"]
    API -. request logs .-> Logs["Structured HTTP logging"]
```

See [Architecture and design rationale](docs/architecture.md) for module boundaries, data flow, security, consistency, and deployment.

## Quick start

### Prerequisites

- Git
- Docker Desktop or Docker Engine with Docker Compose
- Node.js 26 and npm (for local development, CLI migrations, seeding, and tests)

The commands below use **PowerShell** on Windows. Run them from the repository root. The default ports are 3000 (API), 5432 (PostgreSQL), and 6379 (Redis); Docker publishes them on localhost.

### 1. Clone and configure

```powershell
git clone https://github.com/masoudnofal2013-dotcom/qaryati.git
cd qaryati
```

During team integration, select the shared `feature/final-integration` branch if it has not yet been merged into `main`.

```powershell
if (!(Test-Path .env)) {
    Copy-Item .env.example .env
    $secret = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
    (Get-Content .env -Raw).Replace('replace_with_random_secret', $secret) |
        Set-Content .env -Encoding ascii
    Remove-Variable secret
}
```

If `.env` already exists, do not overwrite it. Check that `JWT_SECRET` contains a randomly generated 64-character hexadecimal value, not the example placeholder.

The example database credentials are intended only for local development. If you change the PostgreSQL password before initializing the database, update `DATABASE_URL` in `.env` and `.env.test` as well (URL-encode special characters in the URL). Changing the environment variable alone does not change the password of an existing PostgreSQL volume.

### 2. Run the complete stack

```powershell
docker compose up --build -d
docker compose ps -a
docker compose logs migrate
docker compose logs app --tail 30
```

The migration service runs `prisma migrate deploy` and should exit successfully with code 0. The API waits for PostgreSQL and Redis to become healthy and for migrations to complete.

| Resource | URL |
| --- | --- |
| API root | http://localhost:3000/api/v1 |
| Swagger UI | http://localhost:3000/api/docs |
| OpenAPI document | http://localhost:3000/api/docs-json |

Swagger is enabled for local Docker evaluation by the example `SWAGGER_ENABLED=true`. Disable it for public production deployment unless documentation access is appropriately protected.

```powershell
curl.exe -i http://localhost:3000/api/v1
```

The root endpoint returns `Hello World!` with HTTP 200 and an `X-Request-ID` header. It is a basic smoke check, not a comprehensive dependency health endpoint.

### 3. Seed optional demonstration data

Seeding is separate from database migrations. The development seed creates fictional villages, sample content, and demonstration accounts; these are not authoritative village records.

With PostgreSQL running, use the host-side CLI:

```powershell
npm ci
npm run db:generate

$seedCredential = Get-Credential -UserName "demo" -Message "Enter a local seed password (at least 12 characters, at most 72 UTF-8 bytes)"
$env:SEED_PASSWORD = $seedCredential.GetNetworkCredential().Password
try {
    npm run db:seed
    if ($LASTEXITCODE -ne 0) { throw "Seed failed" }
} finally {
    Remove-Item Env:SEED_PASSWORD -ErrorAction SilentlyContinue
    Remove-Variable seedCredential
}
```

The seed requires `NODE_ENV=development`, a local database URL, and a suitable password. The initial seed assigns the supplied password to the three demonstration accounts; rerunning it does not overwrite existing accounts or reset their passwords.

| Demo account | Role |
| --- | --- |
| `admin@qaryati.example` | ADMIN |
| `editor@qaryati.example` | EDITOR |
| `contributor@qaryati.example` | CONTRIBUTOR |

Use these accounts only on a local development database.

### 4. Local development with hot reload

Instead of the Docker API container, run NestJS on the host:

```powershell
docker compose up -d postgres redis
docker compose stop app
npm ci
npm run db:deploy
npm run build
npm run start:dev
```

Keep this terminal running; use a second terminal for API calls. Stop it before restarting the Docker API to avoid a port conflict.

To stop the stack while retaining database data:

```powershell
docker compose down
```

Do not use `docker compose down -v` unless you explicitly intend to delete the database volume.

## Environment configuration

Copy the provided examples; do not commit `.env`, `.env.test`, real passwords, or JWT secrets.

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Runtime mode (`development`, `test`, or `production`) |
| `PORT` | HTTP port (default development: 3000) |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | Local Docker database configuration |
| `DATABASE_URL` | PostgreSQL connection string |
| `REDIS_URL` | Redis connection string; tests use logical database `/1` |
| `JWT_SECRET` | Random 32-byte secret encoded as 64 hexadecimal characters |
| `CORS_ORIGINS` | Comma-separated allowed browser origins |
| `SWAGGER_ENABLED` | Explicitly enables Swagger in production-mode execution |
| `PUBLIC_CACHE_ENABLED` | `false` by default; `true` only for explicit local performance experiments |
| `PUBLIC_CACHE_TTL_SECONDS` | Public-response cache TTL, integer 1–3600 (default 60) |
| `SEED_PASSWORD` | Temporary local-only credential used by the development seed |

Docker Compose supplies container-network database and Redis URLs (`postgres`, `redis`); the host environment uses `localhost`. PostgreSQL data persists in the named Docker volume.

### Public-response cache policy

Keep `PUBLIC_CACHE_ENABLED=false` for normal operation. Public JSON reads then reach PostgreSQL and apply the live visibility rules. The optional Redis cache uses versioned tag keys and invalidates on successful mapped HTTP writes, including rollback. Staff history, staff reads and GeoJSON streams are not cached. Profile responses are not in the cache allowlist. `X-Cache` reports HIT, MISS or BYPASS when applicable and is exposed by CORS.

PostgreSQL commits and Redis invalidation are not atomic. A failed invalidation, a crash or an overlapping read can expose stale data when this experimental cache is enabled. Direct database writes also bypass HTTP invalidation. Do not enable it in a deployment requiring strict public visibility; the TTL is not a strict consistency guarantee. Geocoding caching and rate limiting remain active independently. Clear only the public-cache namespace or use isolated Redis before re-enabling experiments; never flush shared Redis databases.

## API overview

All application endpoints use `/api/v1`. The complete method list, request schemas, and response documentation are available through Swagger; the paths below summarize the major resources.

| Resource | Representative paths |
| --- | --- |
| Authentication | `/auth/register`, `/auth/login`, `/auth/me` |
| Users | `/users`, `/users/{id}`, `/users/{id}/role`, `/users/{id}/status` |
| Villages | `/villages`, `/villages/{id}`, `/villages/{id}/names` |
| Village profile | `GET /villages/{id}/profile` |
| Bulk creation | `POST /villages/bulk` |
| Village map | `GET /villages/geojson` |
| Version history | `GET /villages/{id}/versions`, `GET /villages/{id}/versions/{versionId}`, `GET /villages/{id}/versions/compare` |
| Rollback | `POST /villages/{id}/versions/{versionId}/restore` |
| Notifications | `GET /notifications`, `GET /notifications/unread-count`, `PATCH /notifications/read-all`, `PATCH /notifications/{id}/read`, `DELETE /notifications/{id}` |
| Geography | `/villages/{id}/geocode`, `/villages/{villageId}/nearby` |
| Sources | `/sources`, `/sources/{id}` |
| Population | `/villages/{villageId}/population`, `/population/stats/by-governorate` |
| History | `/villages/{villageId}/events` |
| Landmarks | `/villages/{villageId}/landmarks` |
| Heritage | `/villages/{villageId}/heritage-items` |
| Economy | `/villages/{villageId}/economic-activities` |
| Facilities | `/villages/{villageId}/facilities` |

Reviewable resources expose verification and rejection operations. Consult their Swagger entries or module documentation for the exact HTTP methods and paths.

### Integrated bonus features

- **Arabic search:** parameterized SQL normalizes common Arabic spelling variants for search terms with at least three searchable letters/digits. Shorter terms use the original ILIKE path; percent, underscore and backslash are treated literally. Three GIN expression indexes use `pg_trgm`.
- **Village profile:** a facade combines the village and six content sections (up to ten entries per section with totals), respecting the caller's visibility. Parallel reads are not a single database snapshot; population history is sliced after retrieval.
- **Bulk creation:** ADMIN/EDITOR can submit 1–200 villages in one request (1 MB JSON body limit on this route). Inserts and audit entries are atomic and new villages are PENDING; retrying a successful request is not idempotent. Reference validation is performed before the insert transaction.
- **GeoJSON:** streams a FeatureCollection of villages with coordinates, in batches, using `[longitude, latitude]`. Visitors see eligible public villages; authorized staff can see other statuses. The stream is not a single transaction snapshot and is excluded from public caching.
- **Version history:** ADMIN/EDITOR may list, inspect and compare complete historical village snapshots. Only ADMIN may restore an eligible version, with a reason and the current `expectedUpdatedAt`. Restore creates a new PENDING revision and audit entry; a separate eligible reviewer must approve it. Related child records and deleted villages are not restored. See the [API contract](docs/api/village-versions.md).
- **Notifications:** signed-in users manage only their own notifications. Committed creates and village restores notify active editors/admins other than the actor; review outcomes notify relevant active authors. Delivery is asynchronous and best-effort, with bounded retries and deduplication, not durable across crashes. Ordinary UPDATE operations do not trigger new-submission notifications.

### Authentication and authorization

Registering a user creates a contributor account; a caller cannot select an elevated role during registration. Login returns a short-lived JWT (900 seconds). Protected requests use `Authorization: Bearer <accessToken>`. The guards resolve the current user and active status from the database, so outdated tokens do not retain an elevated role or grant access to a disabled user.

| Role | General responsibility |
| --- | --- |
| Public (no token) | Read content eligible for public visibility |
| CONTRIBUTOR | Submit permitted content for review |
| EDITOR | Create, update and review permitted content |
| ADMIN | Administrative user management and privileged operations, including permitted deletions |

Individual endpoints may impose additional restrictions. Content must pass the review workflow; reviewers cannot approve or reject their own submissions where the four-eyes rule applies.

For a local demonstration, open Swagger UI, execute `POST /api/v1/auth/login` with a demo account, and paste the returned `accessToken` into **Authorize** (without the `Bearer` prefix). Then execute a protected endpoint such as `GET /api/v1/auth/me`.

### Cross-cutting security and error handling

- Passwords are hashed with bcrypt; responses do not expose password hashes.
- DTO validation rejects unknown properties.
- Every HTTP request receives a server-generated `X-Request-ID`.
- Structured HTTP logs contain request IDs, method, route, status and elapsed time, without logging raw credentials or request bodies.
- Audited mutations record the actor, entity, action, before/after values and request ID as part of the database transaction. Known sensitive keys are redacted in both the stored audit JSON and the committed-change event payload.
- Redis-backed fixed-window rate limits: 10 login/register requests combined per IP per 60 seconds; 1,200 other requests per IP per 60 seconds. Excess requests receive HTTP 429 with `Retry-After`. If the limiter's Redis connection fails, requests are rejected with HTTP 503.
- CORS allows configured browser origins and exposes the request ID, retry and X-Cache headers. It is not a substitute for access control.
- Internal server error responses do not expose stack traces.

Example standardized error:

```json
{
  "statusCode": 401,
  "code": "UNAUTHORIZED",
  "message": "Authentication required",
  "error": "Unauthorized",
  "details": [],
  "requestId": "550e8400-e29b-41d4-a716-446655440000"
}
```

Validation errors include the validation messages in `details`. The request ID matches the response header and enables log correlation.

## Database and testing

Prisma schemas and committed SQL migrations are in `prisma/`. Do not rewrite migrations that have already been shared or applied. Use `npm run db:migrate -- --name <change_name>` for new development schema changes and `npm run db:deploy` to apply committed migrations.

### Automated tests

The E2E tests require an isolated `qaryati_test` database and Redis database `/1`. The following commands assume the unchanged local example PostgreSQL user and password. Adjust them if your local settings differ.

```powershell
docker compose up -d postgres redis
docker compose ps

if (!(Test-Path .env.test)) {
    Copy-Item .env.test.example .env.test
    $secret = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"
    (Get-Content .env.test -Raw).Replace('replace_with_random_secret', $secret) |
        Set-Content .env.test -Encoding ascii
    Remove-Variable secret
}

$exists = docker compose exec -T postgres psql -U qaryati -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='qaryati_test'"
if ($LASTEXITCODE -ne 0) { throw "PostgreSQL check failed" }
if ("$exists".Trim() -ne "1") {
    docker compose exec -T postgres createdb -U qaryati qaryati_test
    if ($LASTEXITCODE -ne 0) { throw "Test database creation failed" }
}

npm ci

# Load the test URL only for this migration command.
$previousUrl = $env:DATABASE_URL
try {
    $env:DATABASE_URL = node -e "const r=require('dotenv').config({path:'.env.test',override:true,quiet:true}); if(r.error)throw r.error; process.stdout.write(process.env.DATABASE_URL)"
    if ($LASTEXITCODE -ne 0) { throw "Test environment loading failed" }
    if (([uri]$env:DATABASE_URL).AbsolutePath -ne '/qaryati_test') {
        throw "Refusing to migrate a non-test database"
    }
    npm run db:deploy
    if ($LASTEXITCODE -ne 0) { throw "Test migration failed" }
} finally {
    $env:DATABASE_URL = $previousUrl
}

npm run build
npm run test -- --runInBand
npm run test:e2e -- --runInBand
npm run test:cov
npm audit --omit=dev
```

The E2E suites exercise real database persistence, password handling, JWTs, role enforcement, account deactivation, audit records, request ID correlation, rate limits and CORS. Permission tests also exercise HTTP guards with mocked services. Live external geocoding tests are separate from the normal deterministic test run.

**Integration checkpoint (5 December 2026):** the combined bonus branches passed 438 unit/permission tests and 92 E2E tests. Subsequent targeted runs passed 65 public-cache unit tests, 5 public-cache E2E tests, the rollback/cache/notification regression test, 3 audit-event tests, 41 notification-related unit/permission tests and 24 notification E2E tests. These targeted counts overlap earlier suites and must not be summed. Seven live geocoding tests passed earlier on the version-history branch. A full post-hardening run and Docker/CI validation remain required. The test database has all five migrations, the three Arabic-search GIN indexes, the landmark composite index and `pg_trgm` 1.6; Prisma migrate diff returned an empty migration.

### CI pipeline

`.github/workflows/ci.yml` runs on feature/main pushes and pull requests targeting the integration branch or `main`. GitHub Actions provisions temporary PostgreSQL and Redis services, generates a test JWT secret, installs locked dependencies, validates and migrates the test database, builds, executes tests, and audits production dependencies. The audit gate rejects high and critical findings; it does not certify the application as vulnerability-free.

[GitHub Actions runs](https://github.com/masoudnofal2013-dotcom/qaryati/actions)

### Performance and external integration

- [k6 instructions and workloads](k6/README.md)
- [Performance report](docs/performance-report.md)
- [Nominatim integration decision](docs/adr/external-geocoding-integration.md)
- [Bonus feature performance report](docs/performance-bonus-features.md)
- [Version history benchmark](docs/performance/village-version-history.md)

The version-history benchmark recorded p95 latencies of 17.40 ms (list), 8.10 ms (detail), 9.55 ms (compare) and 36.47 ms (restore) with 1,002 initial history records and 30 sequential measured calls per operation. These are pre-bonus-integration local results, not production throughput claims. The team reports separate Arabic-search, public-cache and other bonus-feature measurements in their original reports. The optional cache results apply to cache-enabled experiments only; the integrated default is disabled.

Optional local commands (with the isolated test environment):

```powershell
npm run test:geocoding:live
npm run test:performance
$env:VERSION_HISTORY_BENCHMARK = '1'
try {
    npm run test:e2e -- --runInBand village-versions -t "measures version history endpoints"
} finally {
    Remove-Item Env:VERSION_HISTORY_BENCHMARK -ErrorAction SilentlyContinue
}
```

Run live tests only when needed; do not run synthetic performance seed scripts against a real dataset.

Use the same data, workload, request limits, and environment for before/after comparisons. Record any rate-limited responses rather than treating them as successful application operations. Follow the project's live geocoding instructions and provider usage policy when making real external calls. Final benchmark results should come from the maintained performance report.

## Project documentation

| Document | Purpose |
| --- | --- |
| [Architecture](docs/architecture.md) | System boundaries, design rationale, deployment and request flow |
| [Villages and geography API](docs/api/villages-geography.md) | Village identity, alternative names, nearby places and geocoding |
| [Population, history and sources API](docs/api/population-history-sources.md) | Source management, review rules, conflicts and statistics |
| [Geocoding ADR](docs/adr/external-geocoding-integration.md) | External service and caching |
| [Review workflow ADR](docs/adr/review-workflow-for-conflicting-data.md) | Review and conflicting information |
| [Landmark index ADR](docs/adr/ADR-landmarks-composite-index.md) | Index design and performance rationale |
| [Village content API](docs/api/village-content.md) | Landmarks, heritage, economy and facilities |
| [Village versions API](docs/api/village-versions.md) | Snapshot history, comparison and transactional rollback |
| [Version history ADR](docs/adr/village-version-history.md) | Memento-style audit snapshots and concurrency |
| [Arabic search ADR](docs/adr/ADR-arabic-search.md) | Normalization and expression indexes |
| [Public cache ADR](docs/adr/ADR-public-api-caching.md) | Opt-in cache, invalidation and limitations |
| [Village profile ADR](docs/adr/ADR-village-profile-facade.md) | Facade pattern |
| [Bulk creation ADR](docs/adr/ADR-bulk-village-creation.md) | Atomic inserts and batch audit |
| [Map streaming ADR](docs/adr/ADR-village-map-streaming.md) | Batched GeoJSON |
| [Notifications ADR](docs/adr/ADR-notifications-observer.md) | Committed events and best-effort delivery |

## Team workflow

Create focused feature branches and submit pull requests to `feature/final-integration` during integration. Each PR should describe the change, test results, and any database/API impact; obtain review from another team member. Do not commit directly to `main`, commit secrets, or merge failing CI. After integration and final validation, submit the shared branch to `main` through a reviewed PR.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Docker engine unavailable | Start Docker Desktop, then run `docker info`. |
| API port unavailable | Check `docker compose ps` and whether local NestJS already uses port 3000. |
| Database connection or migration error | Check PostgreSQL health, matching credentials, and migration logs. |
| Environment validation fails | Check the JWT secret format, database URL, and Redis URL. |
| E2E database errors | Ensure the isolated test database exists and all migrations were deployed to it. |
| HTTP 401 or 403 | Verify token validity, current account role, and active status. |
| HTTP 429 | Wait for the indicated `Retry-After` interval before retrying. |
| Swagger not available in Docker | Check `SWAGGER_ENABLED=true`, then rebuild/recreate the app service. |

## Project status and scope

Qaryati is an academic project. Demo records are synthetic; production deployment requires additional operational security configuration, secrets management, HTTPS, backups, and a reviewed trusted-proxy policy. No production hosting or official endorsement is implied.

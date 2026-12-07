# Qaryati — System Architecture

## 1. Context and design decision

Qaryati is a REST API for managing village information and its supporting sources. It is structured as a **modular monolith**: domain modules run in a single NestJS application and share a relational database, while external geocoding and Redis remain separate dependencies.

A modular monolith is appropriate for an academic team because it supports independent module development, shared authentication, consistent transactions, and a simple Docker Compose deployment. Compared with microservices, it avoids distributed transaction coordination, service-to-service authentication, and additional deployment complexity. The trade-off is that application modules share a deployment and scaling boundary; independently scaling a particular domain would require further architectural changes.

## 2. Container-level architecture

```mermaid
flowchart LR
    Client["Browser / REST client / Swagger UI"]
    subgraph Host["Local Docker Compose environment"]
        API["NestJS API\nNode.js 26"]
        Migration["One-shot migration service"]
        DB[("PostgreSQL 17\nPersistent volume")]
        Redis[("Redis 7.4")]
        API -->|"Prisma / SQL"| DB
        API -->|"Cache and rate limits"| Redis
        Migration -->|"Apply committed migrations"| DB
        Migration -. completion gates startup .-> API
    end
    Client -->|"HTTP / localhost:3000"| API
    API -->|"Geocoding requests"| Nominatim["External Nominatim API"]
```

The Dockerfile builds the application in a builder stage, has a migration stage, prunes development dependencies for runtime, and executes the runtime and migration processes as the `node` user. Compose waits for healthy database/cache services and successful migrations before starting the API. The PostgreSQL data volume survives ordinary container replacement. Published ports bind to localhost.

## 3. Logical module boundaries

| Module | Responsibility |
| --- | --- |
| Auth | Registration, password verification and JWT issuance |
| Users | Admin-managed account roles and active status |
| Villages | Village records, alternative names, review, bulk creation, map streaming, version history and rollback |
| VillageProfile | Facade over existing village and content services |
| Notifications | Private notifications, committed-event observer and delivery rules |
| Geography | Nearby places and geocoding, cache and provider integration |
| Sources | Source attribution, source lifecycle and verification |
| Population | Population observations, conflict handling and aggregate reports |
| History | Historical events and associated source information |
| Landmarks | Landmark records and moderation |
| Heritage | Cultural heritage items and moderation |
| Economy | Economic activity records and moderation |
| Facilities | Public facilities and moderation |
| Audit | Shared transactional audit logging and redacted change collection |
| PublicCache (cross-cutting) | Optional public JSON caching and HTTP write invalidation |
| Database | Prisma client lifecycle and PostgreSQL access |

The `src/common` and `src/config` directories contain cross-cutting infrastructure rather than independent business domains. `AppModule` composes modules. Domain controllers delegate to services; modules may use repositories or Prisma directly for persistence. This is a layered design, not a claim that every domain uses an identical repository implementation.

```mermaid
flowchart TD
    App["AppModule"]
    App --> Security["Auth / Users"]
    App --> Core["Villages / Geography"]
    App --> Evidence["Sources / Population / History"]
    App --> Content["Landmarks / Heritage / Economy / Facilities"]
    App --> Shared["Common infrastructure / Audit"]
    App --> DB["DatabaseModule"]
    App --> Profile["VillageProfile facade"]
    Profile --> Core
    Profile --> Evidence
    Profile --> Content
    App --> Notify["Notifications observer"]
    Shared -. committed changes .-> Notify
    Notify --> DB
    App --> PublicCache["Optional public-response cache"]
    PublicCache --> External
    Security --> DB
    Core --> DB
    Evidence --> DB
    Content --> DB
    Shared --> DB
    Core --> External["Nominatim / Redis"]
```

## 4. HTTP request lifecycle

```mermaid
sequenceDiagram
    participant C as Client
    participant M as Request context and middleware
    participant R as Redis limiter
    participant G as JWT and role guards
    participant P as Validation pipe
    participant S as Controller and domain service
    participant D as PostgreSQL

    C->>M: HTTP request
    M->>M: Generate UUID and apply CORS
    M->>R: Atomic counter update with TTL
    alt Request limit exceeded or limiter unavailable
        R-->>M: Limit exceeded or failure
        M-->>C: 429 or 503 with request ID
    else Within limit
        M->>G: Authenticate and authorize
        G->>D: Load current user when applicable
        G->>P: Validate authorized request
        P->>S: Validated DTO
        S->>D: Domain operation
        opt Audited mutation
            S->>D: Write audit record in same transaction
        end
        D-->>S: Result
        S-->>C: Response with X-Request-ID
    end
```

This sequence illustrates a typical successful authorized mutation and the rate-limit failure branch. Guard, validation, controller, and service exceptions are handled by the global exception filter; public requests need not have a token. CORS preflight is handled without consuming rate-limit counters.

The request context uses Node.js `AsyncLocalStorage` to propagate a generated UUID to the audit service. Structured HTTP logs and error responses carry the same identifier. Audit data stores the actor, action, entity and relevant before/after values; known sensitive fields are redacted in stored JSON and committed-event snapshots.

## 5. Persistence and consistency

PostgreSQL stores users, villages and related geographic, demographic, historical, cultural and economic content, sources, and audit records. Prisma provides typed queries, relationships, migrations and transactions. Parameterized raw SQL is used for domain queries such as alternate-name search and population reporting.

Reviewable content is represented by verification states (PENDING, VERIFIED, REJECTED). Public visibility checks consider verification and applicable parent/source requirements. Review operations enforce authorization and four-eyes rules where applicable; conflicting population observations can coexist and must not be silently collapsed into one asserted value. Relevant mutations and audit writes are committed together so failed transactions do not leave misleading audit entries. Review rules and concurrency protections are detailed in the existing domain documentation.

Database indexes should be selected against actual query patterns and validated through reproducible benchmarks. See the landmark index ADR and performance report rather than assuming an improvement from index creation alone.

### 5.1 Bonus features and consistency boundaries

The profile facade delegates to existing services, keeping domain visibility rules in one place. Its parallel section queries can observe different committed states. The population section slices retrieved history rather than guaranteeing bounded database reads. Bulk creation inserts up to 200 pending villages and their audit entries atomically; reference checks occur before the transaction and a repeated successful request can create duplicates. GeoJSON uses keyset batches of 500 villages with coordinates, excludes non-public data for visitors, and does not promise a single database snapshot across the stream.

Arabic-aware substring search uses a SQL normalization function and three GIN expression indexes (`pg_trgm`). Short terms follow ILIKE. Prisma does not represent these expression indexes in its schema: preserve the committed migration and verify the indexes directly. The local `qaryati_test` database showed all five migrations applied, `pg_trgm` 1.6, an immutable normalization function, all three GIN indexes and the landmark composite index. The schema diff was empty; direct index checks remain important because Prisma does not model all database objects.

Version history reuses full audit snapshots (Memento-style, not event sourcing). Staff can inspect/compare; ADMIN restores only whitelisted scalar fields for an existing village. Restore uses a serializable transaction and timestamp precondition, writes a new audit entry and sets PENDING. Village mutations check loaded timestamps, but ordinary PATCH has no mandatory client version token. Child records and historical copies of references are outside rollback scope. See the version history ADR for partial snapshot and concurrency limitations.

### 5.2 Committed changes and notifications

```mermaid
flowchart TD
    Mutation["Audited domain mutation"] --> Tx["Interactive Prisma transaction"]
    Tx --> DB[("Content and audit row")]
    Tx --> Collect["Collect redacted changes"]
    DB --> Commit{"Commit succeeds?"}
    Commit -->|Yes| Emit["CHANGES_COMMITTED"]
    Commit -->|No| Discard["Discard collected changes"]
    Collect -. after successful commit .-> Emit
    Emit --> Rules["Notification rules"]
    Rules --> Delivery["Async delivery and bounded retries"]
    Delivery --> Notifications[("Notification rows")]
```

Notification rules handle review outcomes and new submissions, including pending village restores. Recipient IDs come from server-side roles and audit authorship; the actor is excluded from new-submission/restore notifications. The notification API filters by the signed-in recipient. The event observer collects audit changes within each interactive transaction, and emits only after commit. This is distinct from the HTTP cache invalidation observer. Delivery is not awaited by the request; retries and uniqueness suppress duplicate rows, and normal shutdown drains pending deliveries. A crash or exhausted retries can still lose notifications. A durable transactional outbox is a future improvement, not implemented here.

## 6. External integration and resilience

Nominatim is accessed through the geocoding service/provider boundary, with timeout, retry and rate-limit behavior. Redis caches geocoding results to reduce external calls; a cache failure can be handled separately from provider failures.

Redis also stores atomic fixed-window HTTP rate-limit counters. The authentication bucket and general API bucket are separate. Unlike the geocoding cache, HTTP rate limiting is configured to fail closed: requests receive HTTP 503 when the limiter is unavailable. This prioritizes enforcement over API availability during a Redis outage.

The initial limits (10 authentication requests/minute and 1,200 general requests/minute per IP) are policy choices and should be evaluated with performance testing. Current IP handling assumes direct connections; a reverse-proxy deployment requires a carefully configured trusted-proxy policy.

### 6.1 Optional public-response cache

The separate Redis public cache is disabled by default. Opt-in experiments use cache-aside with versioned tag keys; successful HTTP writes invalidate mapped tags and await the observer before returning. Village changes, source changes and restore invalidate all tags. Population, history and content mutations also invalidate the village tag for dependent counts. Staff, history snapshots, profile responses and GeoJSON streams do not use this cache.

The invalidation is not atomic with the PostgreSQL commit. Redis failure, process termination or overlapping reads can leave stale data. Cache lookup failure falls back to PostgreSQL, but if the global Redis limiter fails, it rejects requests with 503. Keep public caching off for strict moderation visibility. Geocoding caching is unaffected. The configured TTL limits the life of an individual cached entry, not a strict bound on all stale observations.

## 7. Security boundaries

- JWT authenticates the caller; database-backed current role and active status determine authorization.
- DTO validation rejects unexpected properties and invalid inputs.
- Password hashes and raw credentials are not intended for API responses or logs.
- Audit writes are tied to the domain transaction for audited operations. Event snapshots use the same redacted JSON.
- Staff version history and rollback require role checks; notification reads/mutations are recipient-scoped.
- Public response caching is off by default to preserve live moderation checks.
- CORS limits browser-readable cross-origin responses; it does not authenticate callers.
- Global error handling conceals internal error details for server failures.
- `.env` and `.env.test` are local secrets-bearing files; examples contain placeholders.
- The local Compose configuration does not expose the API or data services beyond loopback by default.

These mechanisms are not a complete production security guarantee. Public deployment additionally requires HTTPS, protected secrets, access policies, backup/restore procedures, monitoring, dependency maintenance, and a suitable network topology.

## 8. Test and delivery architecture

```mermaid
flowchart LR
    PR["Feature push / PR"] --> CI["GitHub Actions Ubuntu runner"]
    CI --> Install["npm ci"]
    Install --> Migrate["Prisma validation and test migrations"]
    Migrate --> Build["NestJS build"]
    Build --> Unit["Jest unit and permission tests"]
    Unit --> E2E["Supertest E2E tests"]
    E2E --> Audit["Production dependency audit"]
    Audit --> Review["Reviewed integration PR"]
    DB[("Temporary PostgreSQL test DB")] --- Migrate
    DB --- E2E
    Redis[("Temporary Redis /1")] --- E2E
```

E2E tests run against an isolated PostgreSQL database and Redis logical database. Live external-service tests and k6 performance workloads have distinct purposes and are not assumed to run in the ordinary CI workflow. The CI pipeline does not deploy the application.

## 9. Related architecture decisions

- [External geocoding integration](adr/external-geocoding-integration.md)
- [Review workflow for conflicting data](adr/review-workflow-for-conflicting-data.md)
- [Landmark composite index](adr/ADR-landmarks-composite-index.md)
- [Arabic search](adr/ADR-arabic-search.md)
- [Public response cache](adr/ADR-public-api-caching.md)
- [Village profile facade](adr/ADR-village-profile-facade.md)
- [Bulk creation](adr/ADR-bulk-village-creation.md)
- [Map streaming](adr/ADR-village-map-streaming.md)
- [Notifications](adr/ADR-notifications-observer.md)
- [Version history and rollback](adr/village-version-history.md)

See the [project README](../README.md), [domain API documentation](api/), and [performance report](performance-report.md) for implementation and operation details.

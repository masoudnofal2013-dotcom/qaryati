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
| Villages | Village records, alternative names and review workflow |
| Geography | Nearby places and geocoding, cache and provider integration |
| Sources | Source attribution, source lifecycle and verification |
| Population | Population observations, conflict handling and aggregate reports |
| History | Historical events and associated source information |
| Landmarks | Landmark records and moderation |
| Heritage | Cultural heritage items and moderation |
| Economy | Economic activity records and moderation |
| Facilities | Public facilities and moderation |
| Audit | Shared transactional audit logging |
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

The request context uses Node.js `AsyncLocalStorage` to propagate a generated UUID to the audit service. Structured HTTP logs and error responses carry the same identifier. Audit data stores the actor, action, entity and relevant before/after values; known sensitive fields are redacted.

## 5. Persistence and consistency

PostgreSQL stores users, villages and related geographic, demographic, historical, cultural and economic content, sources, and audit records. Prisma provides typed queries, relationships, migrations and transactions. Parameterized raw SQL is used for domain queries such as alternate-name search and population reporting.

Reviewable content is represented by verification states (PENDING, VERIFIED, REJECTED). Public visibility checks consider verification and applicable parent/source requirements. Review operations enforce authorization and four-eyes rules where applicable; conflicting population observations can coexist and must not be silently collapsed into one asserted value. Relevant mutations and audit writes are committed together so failed transactions do not leave misleading audit entries. Review rules and concurrency protections are detailed in the existing domain documentation.

Database indexes should be selected against actual query patterns and validated through reproducible benchmarks. See the landmark index ADR and performance report rather than assuming an improvement from index creation alone.

## 6. External integration and resilience

Nominatim is accessed through the geocoding service/provider boundary, with timeout, retry and rate-limit behavior. Redis caches geocoding results to reduce external calls; a cache failure can be handled separately from provider failures.

Redis also stores atomic fixed-window HTTP rate-limit counters. The authentication bucket and general API bucket are separate. Unlike the geocoding cache, HTTP rate limiting is configured to fail closed: requests receive HTTP 503 when the limiter is unavailable. This prioritizes enforcement over API availability during a Redis outage.

The initial limits (10 authentication requests/minute and 1,200 general requests/minute per IP) are policy choices and should be evaluated with performance testing. Current IP handling assumes direct connections; a reverse-proxy deployment requires a carefully configured trusted-proxy policy.

## 7. Security boundaries

- JWT authenticates the caller; database-backed current role and active status determine authorization.
- DTO validation rejects unexpected properties and invalid inputs.
- Password hashes and raw credentials are not intended for API responses or logs.
- Audit writes are tied to the domain transaction for audited operations.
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

See the [project README](../README.md), [domain API documentation](api/), and [performance report](performance-report.md) for implementation and operation details.

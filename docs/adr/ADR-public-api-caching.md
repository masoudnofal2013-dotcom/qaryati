# ADR: Redis cache for public read endpoints, invalidated by content events (Observer)

- **Status:** Proposed. Touches `app.module.ts` (shared), needs Member 1's approval
- **Date:** 2026-12-05
- **Author:** Member 3
- **Related:** `src/common/public-cache/*`, `test/public-cache.e2e-spec.ts`, `k6/read-public-cache.js`,
  `docs/performance-report.md` §9

## Context

Most traffic is anonymous visitors reading the same public pages: a village, its population history, its
landmarks, the population report by governorate. These responses change only when an editor changes and an
admin approves content, which is rare. Even so, every request reaches PostgreSQL. The governorate report
alone aggregates every population record (53–87 ms on the performance dataset) on each call.

The cache must never show a visitor content that is no longer public. Editing approved content sends it back
to `PENDING`, and from that moment visitors must get 404, not the old cached copy.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **A. Cache-aside in Redis, versioned tag keys, invalidated by events from write requests** | One global interceptor, no change in services; invalidation is O(1); stale data only for writes made outside the API (limited by TTL) | Coarse invalidation (a write clears the whole tag) |
| B. TTL only | Simplest | Visitors may see unapproved or rejected content for up to TTL. Not acceptable for a review workflow |
| C. `@nestjs/cache-manager` per route | Library support | Its invalidation deletes keys one by one, so we would have to track every cached URL; no tags |
| D. HTTP caching (`Cache-Control`, ETag) only | No server state | Browsers/proxies keep the old copy after a change and we cannot clear it |

## Decision

**Option A**, built with the **Observer pattern**:

- **Subject:** `ContentEvents`. `ContentChangeInterceptor` publishes a `ContentChangedEvent { tags, method, path }`
  after any successful `POST/PATCH/PUT/DELETE` that changes public data (`cache-routes.ts` maps routes to tags).
- **Observer:** `PublicCacheInvalidator` subscribes at start-up and bumps the version of each tag in Redis
  (`INCR`). New observers (for example notifications or audit) can subscribe without touching the write code.
- **Read side:** `PublicCacheInterceptor` caches only `GET` + `@Public()` routes listed in `READ_ROUTES`,
  under `qaryati:public-cache:<tag>:<version>:<url>`. A Lua script reads the version and the entry in one round
  trip. After a version bump the old keys are never read again and expire by TTL (60 s by default).
- **Read-your-writes:** the event is awaited before the write response is sent, so the next request already
  sees the new version.
- **Editors and admins bypass the cache.** They can see `PENDING` content, so their responses must never be
  stored or served to visitors.
- **Errors are not cached** (only successful responses go through the save step).
- **Fail-open:** Redis timeouts are 300 ms. If Redis is down the API reads from PostgreSQL and logs one warning
  every 30 s.
- `X-Cache: HIT | MISS | BYPASS` shows what happened, for testing and for k6.

Tags are coarse on purpose: `villages`, `population`, `history`, `sources`, `content`. Verifying, rejecting or
geocoding a village, and any change to a source, clear all tags, because they change what is public in
several places.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PUBLIC_CACHE_ENABLED` | `true` (`false` when `NODE_ENV=test`) | Turn the cache on/off |
| `PUBLIC_CACHE_TTL_SECONDS` | `60` (1–3600) | Upper bound on staleness for changes made outside the API |

## Verification

- 61 unit tests: route→tag mapping, the event subject, the store (fake Redis), both interceptors.
- e2e test `test/public-cache.e2e-spec.ts` (Redis DB 1): MISS → HIT with the same body; editor gets BYPASS;
  editor edits a verified village → visitor immediately gets **404 MISS**, not the cached copy.
- Checked against a real Redis: TTL and version bump, errors not cached, Redis stopped → API still answers.
- Load: `k6/read-public-cache.js` with the cache off and on, same data and rate (results in the performance report).

## Consequences

- Changes made directly in the database (seed scripts, `psql`) are visible after at most the TTL.
- Creating a village does not clear the cache: new content is `PENDING` and invisible to visitors until verified,
  and verifying it does clear the cache.
- A busy editing period lowers the hit ratio (each approved change clears a tag). That is acceptable for this read-heavy API.
- `X-Cache` must be added to CORS `exposedHeaders` if a browser client needs to read it (setup file owned by Member 1).
- Memory is bounded by TTL × distinct public URLs requested.

# ADR: Redis cache for public read endpoints, invalidated by content events (Observer)

- **Status:** Implemented on local integration review branch as opt-in only; final PR/CI approval pending
- **Date:** 2026-12-05
- **Author:** Member 3
- **Related:** `src/common/public-cache/*`, `test/public-cache.e2e-spec.ts`, `k6/read-public-cache.js`,
  `docs/performance-report.md` §9

## Context

Most traffic is anonymous visitors reading the same public pages: a village, its population history, its
landmarks, the population report by governorate. These responses change only when an editor changes and an
admin approves content, which is rare. Even so, every request reaches PostgreSQL. The governorate report
alone aggregates every population record (53–87 ms on the performance dataset) on each call.

The moderation requirement is that visitors must not see content that is no longer public. Editing approved content sends it back
to `PENDING`. The experimental Redis cache cannot guarantee strict visibility across failures and concurrent reads, so the integrated default is disabled.

## Options considered

| Option | Pros | Cons |
|---|---|---|
| **A. Cache-aside in Redis, versioned tag keys, invalidated by events from write requests** | One global interceptor, no change in services; invalidation is O(1); versioned keys reduce stale fills after successful invalidation | Coarse invalidation; database commit and Redis invalidation are not atomic |
| B. TTL only | Simplest | Visitors may see unapproved or rejected content for up to TTL. Not acceptable for a review workflow |
| C. `@nestjs/cache-manager` per route | Library support | Its invalidation deletes keys one by one, so we would have to track every cached URL; no tags |
| D. HTTP caching (`Cache-Control`, ETag) only | No server state | Browsers/proxies keep the old copy after a change and we cannot clear it |

## Decision

**Option A**, built with the **Observer pattern**, available only when explicitly enabled for local experiments:

- **Subject:** `ContentEvents`. `ContentChangeInterceptor` publishes a `ContentChangedEvent { tags, method, path }`
  after any successful `POST/PATCH/PUT/DELETE` that changes public data (`cache-routes.ts` maps routes to tags).
- **Observer:** `PublicCacheInvalidator` subscribes at start-up and bumps the version of each tag in Redis
  (`INCR`). New observers (for example notifications or audit) can subscribe without touching the write code.
- **Read side:** `PublicCacheInterceptor` caches only `GET` + `@Public()` routes listed in `READ_ROUTES`,
  under `qaryati:public-cache:<tag>:<version>:<url>`. A Lua script reads the version and the entry in one round
  trip. After a version bump the old keys are never read again and expire by TTL (60 s by default).
- **Post-write invalidation:** the event is awaited before the HTTP response is sent. When invalidation succeeds, subsequent lookups use the new version. Invalidation failures are logged and swallowed; overlapping reads and process failure can still expose stale responses.
- **Editors and admins bypass the cache.** They can see `PENDING` content, so their responses must never be
  stored or served to visitors.
- **Errors are not cached** (only successful responses go through the save step).
- **Cache fail-open:** Redis command timeouts are 300 ms. Cache lookup failure falls back to PostgreSQL, with throttled warnings. The independent global rate limiter fails closed (503) if its Redis connection is unavailable; a complete Redis outage does not guarantee API availability.
- `X-Cache: HIT | MISS | BYPASS` shows what happened, for testing and for k6.

Tags are coarse on purpose: `villages`, `population`, `history`, `sources`, `content`. Village mutations (including restore) and source mutations invalidate all tags. Population, history and content mutations also invalidate `villages` to refresh dependent counts. Route matching is case-insensitive. GeoJSON streaming, profile responses and staff version history are outside the public-cache allowlist.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PUBLIC_CACHE_ENABLED` | `false` in all environments | Explicit `true` opts into local experiments; not recommended for production |
| `PUBLIC_CACHE_TTL_SECONDS` | `60` (1–3600) | Lifetime of an individual entry; not a strict consistency guarantee |

## Verification

- The post-hardening local run passed 65 unit tests: route→tag mapping, the event subject, the store (fake Redis), both interceptors.
- e2e test `test/public-cache.e2e-spec.ts` (Redis DB 1): MISS → HIT with the same body; editor gets BYPASS;
  editor edits a verified village → visitor immediately gets **404 MISS**, not the cached copy.
- Five public-cache E2E tests and the rollback/cache/notifications E2E regression passed locally with real Redis and PostgreSQL. The regression verifies detail/list/population invalidation, independent review and uncached GeoJSON in normal operation. Store-level failure tests do not establish full API availability during a Redis outage.
- Load: `k6/read-public-cache.js` with the cache off and on, same data and rate (results in the performance report).

## Consequences

- Direct database writes bypass HTTP invalidation. Failed invalidation or crashes can leave cached content visible; the TTL governs individual entries, not a strict freshness guarantee. Keep caching off for strict moderation visibility. Clear only the public-cache namespace before re-enabling local experiments after changes made while it was disabled.
- Creating a village does not clear the cache: new content is `PENDING` and invisible to visitors until verified,
  and verifying it does clear the cache.
- A busy editing period lowers the hit ratio (each approved change clears a tag). That is acceptable for this read-heavy API.
- `X-Cache` is included in CORS `exposedHeaders` in the integration configuration.
- TTL limits entry lifetime, but memory grows with distinct URLs and versions. No hard cache memory budget or strict distributed consistency mechanism is implemented.

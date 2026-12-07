# ADR: External geocoding integration (Nominatim)

- Status: Accepted
- Date: 2026-11-26 (updated 2026-11-28 to match the Redis setup of the final integration)
- Area: Villages, geography

## Context

Many villages are added without coordinates. The specification requires at least one
external API that improves village information, and requires that the integration
handles timeouts and failures without crashing, defines a retry policy, respects rate
limits, uses caching where useful, and keeps provider details behind an abstraction.

External services are slow and unreliable compared to our own database, so the main
risk is that a problem outside our control breaks normal use of the API.

Since the first version of this ADR, Redis has become a required part of the system:
the HTTP rate limiter keeps its counters in Redis, the app does not start without it, and
requests are refused with 503 when the limiter cannot reach it (see
[architecture](../architecture.md)). This revision describes how the geocoding cache fits
into that setup.

## Decision

1. **Provider: Nominatim (OpenStreetMap).** Free, no API key or billing, good coverage of
   Palestinian place names. Requests are limited to Palestine (`countrycodes=ps`).
2. **Abstraction.** The app depends only on the abstract classes `GeocodingProvider` and
   `GeocodingCache`. Nominatim and Redis are bound in `GeographyModule`; replacing either
   means writing one class and changing one line.
3. **Timeout.** Each request is aborted after 3 seconds (`GEOCODING_TIMEOUT_MS`).
4. **Retry policy.** Retry only failures that can succeed later: timeouts, network errors,
   429 and 5xx. At most 2 retries with exponential backoff (0.5 s, 1 s). 4xx errors are
   not retried because repeating the same request cannot succeed.
5. **Rate limit.** Nominatim's usage policy allows 1 request per second and requires an
   identifying User-Agent. Requests are spaced at least 1.1 s apart and send a User-Agent.
6. **Query forms.** OpenStreetMap often files villages under areas that are not the
   governorate (for example "Area B, West Bank"), so `"<name>, <governorate>"` can miss.
   The endpoint tries `"<English or Arabic name>, <governorate>"`, then the English name,
   then the Arabic name, and keeps the first match. A provider failure on any form stops
   the search with 503, so a failing provider is not called three times.
7. **Cache (Redis), with the current Redis settings:**

   | Setting | Value |
   |---|---|
   | Server | The same Redis 7.4 as the rate limiter (Compose service `redis`, `redis:7.4-alpine`, health-checked; the app waits until it is healthy) |
   | Address | `REDIS_URL`, validated at startup (must start with `redis://`). Compose uses `redis://redis:6379`; tests use logical database `/1` (`NODE_ENV=test` refuses any other) |
   | Connection | Its own ioredis connection (`RedisGeocodingCache`), separate from the limiter's: `lazyConnect`, no offline queue, 1 retry per command, 1 s connect timeout, 1 s command timeout, and no automatic resend of unfulfilled commands |
   | Keys | `geocode:v1:<query, trimmed and lower-cased>`. The limiter uses `qaryati:rate-limit:<bucket>:<ip>`, so the two never collide. `v1` is bumped if the cached format changes |
   | Expiry | Found: 7 days, because village locations practically never change. Not found: 1 day, so unknown names do not hit the provider repeatedly. Provider failures are never cached |
   | Memory | Every key has an expiry and there are at most about three keys per village, so no `maxmemory` or eviction policy is needed at this scale |
   | Persistence | None in Compose (no volume). After a Redis restart the cache is empty and the next lookups go to Nominatim again, still rate-limited |

8. **Failure handling of the cache: fail open.** Cache read and write errors are logged
   and ignored, and the lookup goes to the provider. This differs on purpose from the HTTP
   rate limiter, which fails closed: the limiter protects the API (a missing limit is a
   security problem), while the cache only saves time (a missing cache only costs speed).
   In practice:
   - Redis down when the app starts: the app does not start (rate limiter).
   - Redis down while running: requests get 503 from the rate limiter before they reach
     geocoding.
   - Only the cache connection fails (for example it drops while the limiter's connection
     still works): the lookup goes to Nominatim, the village is still geocoded, and a
     warning is logged.
9. **Isolation from writes.** Geocoding is a separate endpoint (`POST /villages/:id/geocode`)
   instead of running inside create/update. A slow or failing provider can never block or
   break saving a village. When the provider is unavailable the endpoint returns
   503 Service Unavailable and nothing is changed.
10. **Auditing.** Coordinates set by geocoding are written to the audit log with the
    provider's display name, so their origin is traceable.
11. **Review after geocoding.** Saving geocoded coordinates counts as an edit: the village
    goes back to `PENDING`, and the user who geocoded it cannot verify it (four-eyes rule).
    Nominatim can match a different place with the same or a similar name, so a second
    person checks the result before visitors see it.

## Alternatives considered

- **Google Maps / OpenCage.** Better accuracy and higher limits, but need an API key and
  billing setup, and keys would have to be managed as secrets. Rejected for this project;
  the abstraction makes switching later easy.
- **Geocode automatically inside create/update.** Convenient, but makes every write depend
  on an external service and slows it down. Rejected (see decision 9).
- **No cache.** Simpler, but wastes the 1 request/second budget on repeated lookups and
  makes responses slower. Rejected.
- **A separate Redis (or database number) for the cache.** Would keep cache keys apart
  from the limiter's counters, but adds a service to run and configure. Not needed: the
  key prefixes already keep them apart and every cache key expires.
- **Make the cache fail closed like the limiter.** Would turn a cache problem into a failed
  geocoding request although Nominatim is working. Rejected (see decision 8).
- **In-memory cache in the process.** No extra dependency, but lost on every restart and
  not shared between instances. Redis is required anyway for the rate limiter, so it costs
  nothing extra.
- **Circuit breaker library.** Would stop calling the provider during long outages.
  Not needed at this scale: timeout + limited retries + cache already bound the impact.
  Can be added behind the same abstraction if traffic grows.

## Consequences

Positive:
- External failures never crash the system or affect normal writes.
- Repeated lookups are fast and do not consume the provider's rate limit.
- A cache problem never turns into a failed geocoding request.
- The provider can be replaced with limited impact.

Negative:
- The Nominatim rate limit (1.1 s spacing) is per process. Compose runs one app instance,
  so this is enough today. With several instances the spacing should move to Redis, which
  is now always available, using the same atomic counter pattern as the HTTP limiter.
- A worst-case failing request takes about 10 s (3 attempts x 3 s + backoff) before 503.
- Cache commands have a 1 s timeout. If Redis stops responding
  after the rate limiter has accepted a request, cache command
  failures are handled by the existing fail-open policy.
- The cache is lost when the Redis container is recreated (no persistence).
- Nominatim results can be imprecise for small villages. This is handled by decision 11,
  at the cost of hiding a verified village from visitors until the new coordinates are
  reviewed.

## Verification

- Unit tests (always run): retries, backoff, rate limit, timeout signal, User-Agent,
  invalid responses; cache expiry, key normalisation, Redis down; the Redis adapter
  (expiry, a single lazy connection, fails fast without a server); the query forms and
  the 503 mapping in `VillagesService`.
- Live tests (opt-in): `npm run test:geocoding:live`, against the real Nominatim and a
  real Redis (`REDIS_URL`, default `redis://localhost:6379/1`). They check that Sebastia
  is found by its English and Arabic names, that an unknown name returns nothing, the
  endpoint's query forms end to end (database mocked), that a provider that never answers
  is tried 3 times and gives 503 without changing the village, and that found and
  not-found results are served from Redis with 7-day and 1-day expiries.
- Live run on 2026-11-28: `"Sebastia, Nablus"` found nothing and the next form,
  `"Sebastia"`, matched 32.2758, 35.1952 ("سبسطية, منطقة ب, الضفة الغربية"), which
  confirms decision 6. A provider that never answered (0.5 s timeout) gave 503 after
  3 attempts and about 3.1 s.

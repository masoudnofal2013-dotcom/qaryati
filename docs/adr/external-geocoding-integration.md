# ADR: External geocoding integration (Nominatim)

- Status: Accepted
- Date: 2026-11-26
- Area: Villages, geography

## Context

Many villages are added without coordinates. The specification requires at least one
external API that improves village information, and requires that the integration
handles timeouts and failures without crashing, defines a retry policy, respects rate
limits, uses caching where useful, and keeps provider details behind an abstraction.

External services are slow and unreliable compared to our own database, so the main
risk is that a problem outside our control breaks normal use of the API.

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
6. **Cache (Redis).** Results are cached for 7 days because village locations practically
   never change. "Not found" is cached for 1 day so unknown names do not hit the provider
   repeatedly. Cache errors are logged and ignored: Redis is an optimisation, not a
   dependency.
7. **Isolation from writes.** Geocoding is a separate endpoint (`POST /villages/:id/geocode`)
   instead of running inside create/update. A slow or failing provider can never block or
   break saving a village. When the provider is unavailable the endpoint returns
   503 Service Unavailable and nothing is changed.
8. **Auditing.** Coordinates set by geocoding are written to the audit log with the
   provider's display name, so their origin is traceable.
9. **Review after geocoding.** Saving geocoded coordinates counts as an edit: the village
   goes back to `PENDING`, and the user who geocoded it cannot verify it (four-eyes rule).
   Nominatim can match a different place with the same or a similar name, so a second
   person checks the result before visitors see it.

## Alternatives considered

- **Google Maps / OpenCage.** Better accuracy and higher limits, but need an API key and
  billing setup, and keys would have to be managed as secrets. Rejected for this project;
  the abstraction makes switching later easy.
- **Geocode automatically inside create/update.** Convenient, but makes every write depend
  on an external service and slows it down. Rejected (see decision 7).
- **No cache.** Simpler, but wastes the 1 request/second budget on repeated lookups and
  makes responses slower. Rejected.
- **Circuit breaker library.** Would stop calling the provider during long outages.
  Not needed at this scale: timeout + limited retries + cache already bound the impact.
  Can be added behind the same abstraction if traffic grows.

## Consequences

Positive:
- External failures never crash the system or affect normal writes.
- Repeated lookups are fast and do not consume the provider's rate limit.
- The provider can be replaced with limited impact.

Negative:
- The rate limit is per process; with several app instances a shared limiter (e.g. in
  Redis) would be needed.
- A worst-case failing request takes about 10 s (3 attempts x 3 s + backoff) before 503.
- Nominatim results can be imprecise for small villages. This is handled by decision 9,
  at the cost of hiding a verified village from visitors until the new coordinates are
  reviewed.

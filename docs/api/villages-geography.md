# API: Villages, Names, Nearby Places and Geocoding

Base path: `/api/v1`. All bodies are JSON. Unknown fields are rejected (400).

Every endpoint below is also documented in Swagger (`/api/docs`, tags **Villages** and
**Geography**) with its roles, request and response schemas and error responses. Errors use
the shared body `{ statusCode, code, message, error, details, requestId }`.

## Authentication and roles

Write endpoints need `Authorization: Bearer <accessToken>` from `POST /api/v1/auth/login`.
The acting user (author or reviewer) is always taken from the JWT, never from the body.

| Who | Can read | Can write |
|---|---|---|
| Visitor (no token) | Public data only | Nothing |
| CONTRIBUTOR | Public data only | Nothing in this area |
| EDITOR | Everything, including PENDING/REJECTED | Create, edit, geocode, add names / nearby places, verify, reject |
| ADMIN | Everything | Same as EDITOR, plus delete villages, names and nearby places |

A disabled account or an invalid/expired token gets **401**, even on public endpoints
when a token is sent.

### What is "public data"

| Item | Visible to visitors and contributors when |
|---|---|
| Village | `VERIFIED`, and its history source (if any) is `VERIFIED` |
| Village name | `VERIFIED`, its source (if any) is `VERIFIED`, and its village is public |
| Nearby place | `VERIFIED`, the related village (if any) is public, and its village is public |

- A village that is not public is **404** for visitors, including
  `GET /villages/{id}/names` and `GET /villages/{id}/nearby` (not an empty list, which
  would reveal that the village exists).
- `?status=PENDING` from a visitor or contributor has no effect: `status` is forced to `VERIFIED`.
- **Search** (`?search=`) matches the Arabic name, the English name and every alternative
  or historical name. For visitors, only public names are searched: a pending or
  rejected name cannot be used to find a village. The search is one Raw SQL query
  (parameterised, sort columns whitelisted) and the villages it returns are filtered
  again with the same public rule before they are sent.

## Review rules (verify / reject)

Villages, village names and nearby places are all created as `PENDING`.

- Only `PENDING` items can be verified or rejected, otherwise **409**.
- **Four-eyes rule:** a user cannot verify or reject an item they created or edited,
  including geocoding it (checked from the audit log) → **403**. So an item needs a
  second EDITOR/ADMIN to be published.
- `reject` always needs a `note` (the reason), otherwise **400**.
- Every create, update, geocode, verify, reject and delete writes an audit entry
  in the same transaction as the change. Verify/reject store `before`, `after` and the
  `reviewNote`.
- **Stale review protection (recommended):** send `expectedUpdatedAt` with the
  `updatedAt` you loaded. If the item changed since then (edited, or reviewed by someone
  else), the review is refused with **409** `"The content was changed after you loaded
  it..."` and nothing is changed. Optional for backwards compatibility.

```json
PATCH /api/v1/villages/{id}/verify
{ "note": "Checked against the PCBS locality list", "expectedUpdatedAt": "2026-11-27T10:00:00.000Z" }
```

### Editing verified content

Same policy as sources: **any edit of a village (`PATCH` or `geocode`) sets it back to
`PENDING`**, even if it was `VERIFIED`. The body cannot set `status` (400); the only way
to `VERIFIED` is the review endpoint, by a different user.

Consequence: while a verified village waits for review again, the village **and
everything shown under it** (names, nearby places, population, history, landmarks...)
are hidden from visitors.

Names and nearby places have no edit endpoint. To correct one, an ADMIN deletes it and
a new one is added (it starts `PENDING`).

## Villages

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/villages` | Public | `page`, `limit` (≤100), `search`, `governorateId`, `localAuthorityId`, `status`*, `sortBy` (`nameAr`/`nameEn`/`createdAt`), `order`. Returns `{ data, meta }` |
| GET | `/villages/{id}` | Public | Details with names, nearby places and record counts (filtered to public items for visitors). 404 if not public |
| POST | `/villages` | ADMIN, EDITOR | `nameAr`, `governorateId`, optional `nameEn`, `nameOrigin`, `localAuthorityId`, `latitude`+`longitude`, `elevationMeters`, `areaKm2`, `locationDescription`, `historicalOverview`, `historySourceId`. Starts `PENDING` |
| PATCH | `/villages/{id}` | ADMIN, EDITOR | Any field from POST. Sets the village back to `PENDING` |
| PATCH | `/villages/{id}/verify` | ADMIN, EDITOR | Body: `note?`, `expectedUpdatedAt?` |
| PATCH | `/villages/{id}/reject` | ADMIN, EDITOR | Body: `note` (required), `expectedUpdatedAt?` |
| POST | `/villages/{id}/geocode` | ADMIN, EDITOR | Fills `latitude`/`longitude` from Nominatim. `?overwrite=true` to replace existing ones. Sets the village back to `PENDING` |
| DELETE | `/villages/{id}` | ADMIN | 204; **409** if the village still has related records |

\* forced to `VERIFIED` for visitors and contributors.

Validation: unknown governorate / local authority / source → **404**; a local authority
from another governorate → **422**; `latitude` without `longitude` (or the reverse) → **400**.

## Village names (alternative / historical)

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/villages/{id}/names` | Public | Visitors get public names only; 404 if the village is not public |
| POST | `/villages/{id}/names` | ADMIN, EDITOR | `name`, `type` (`HISTORICAL`/`FORMER`/`ALTERNATIVE`/`TRANSLITERATION`), `period?`, `sourceId?`. Starts `PENDING`. **409** if the same name and type already exist (case-insensitive) |
| PATCH | `/villages/{id}/names/{nameId}/verify` | ADMIN, EDITOR | Body: `note?`, `expectedUpdatedAt?` |
| PATCH | `/villages/{id}/names/{nameId}/reject` | ADMIN, EDITOR | Body: `note` (required), `expectedUpdatedAt?` |
| DELETE | `/villages/{id}/names/{nameId}` | ADMIN | 204 |

A name is always addressed through its own village: a `nameId` that belongs to another
village is **404**.

## Nearby places

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/villages/{villageId}/nearby` | Public | Sorted by distance. Visitors get public places only; 404 if the village is not public |
| POST | `/villages/{villageId}/nearby` | ADMIN, EDITOR | Either `relatedVillageId` (a village in the system) or `nameAr` (any other place), plus `nameEn?`, `type?` (`VILLAGE`/`CITY`/`TOWN`/`OTHER`), `distanceKm?`. Starts `PENDING` |
| PATCH | `/villages/{villageId}/nearby/{nearbyId}/verify` | ADMIN, EDITOR | Body: `note?`, `expectedUpdatedAt?` |
| PATCH | `/villages/{villageId}/nearby/{nearbyId}/reject` | ADMIN, EDITOR | Body: `note` (required), `expectedUpdatedAt?` |
| DELETE | `/villages/{villageId}/nearby/{nearbyId}` | ADMIN | 204 |

- If `distanceKm` is omitted and both villages have coordinates, it is calculated
  (haversine, great-circle distance).
- A village cannot be nearby to itself (**400**); the same related village twice → **409**.
- A `nearbyId` that belongs to another village is **404**.

## Geocoding (external API)

`POST /villages/{id}/geocode` uses Nominatim (OpenStreetMap) behind the
`GeocodingProvider` abstraction, with a Redis cache behind `GeocodingCache`.
Design and trade-offs: [ADR: External geocoding integration](../adr/external-geocoding-integration.md).

| Behaviour | Value |
|---|---|
| Queries tried, in order | `"<English or Arabic name>, <governorate>"`, then the English name, then the Arabic name |
| Timeout per request | 3 s (`GEOCODING_TIMEOUT_MS`) |
| Retries | 2, only for timeout / network error / 429 / 5xx; backoff 0.5 s then 1 s |
| Rate limit | at least 1.1 s between requests, identifying `User-Agent`, `countrycodes=ps` |
| Cache | Redis, key `geocode:v1:<query>`; found: 7 days; not found: 1 day; provider failures are not cached |
| Redis down | The whole API answers 503 (the rate limiter fails closed). If only the cache connection fails, the error is logged and the lookup goes to the provider |

| Response | When |
|---|---|
| 201 `{ village, geocoding }` | Coordinates found and saved (village is `PENDING` again) |
| 404 | No query form found a match (the message lists what was tried) |
| 409 | The village already has coordinates and `overwrite` was not `true` |
| 503 | The provider is down or kept failing after the retries; nothing is changed |

### Tests

- Unit tests (always run): provider retries, backoff, rate limit, timeout signal,
  User-Agent, invalid responses; cache TTLs, key normalisation, Redis down; the Redis
  adapter (expiry, single lazy connection, fails fast without a server).
- Swagger test (always run): `src/modules/villages/api-docs.spec.ts` builds the OpenAPI
  document and checks every endpoint above (tag, summary, auth, uuid path parameters,
  success schema, shared error body, 403/409 on reviews) and the request/response schemas.
- Live tests (opt-in, real Nominatim and Redis):

```powershell
docker compose up -d redis
npm run test:geocoding:live
```

They use `REDIS_URL`, or `redis://localhost:6379/1` (the test database) when it is not set.
They check that Sebastia is found at about 32.28, 35.20 by its English and Arabic names,
that an unknown name returns nothing, the endpoint's query forms end to end (database
mocked), that a provider that never answers is tried 3 times and gives 503 without
changing the village, and that found / not-found results are served from Redis with
7-day / 1-day expiries. The query forms and timings are printed.

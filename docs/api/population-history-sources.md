# API: Sources, Population and History

Interactive docs (Swagger): `GET /api/docs` (tags: Sources, Population, Historical events).

Base path: `/api/v1`. All bodies are JSON. Unknown fields are rejected (400).

## Authentication and roles

Write endpoints need `Authorization: Bearer <accessToken>` from `POST /api/v1/auth/login`.
The acting user is always taken from the JWT; the old `x-user-id` header is ignored.

| Who | Can read | Can write |
|---|---|---|
| Visitor (no token) | Public data only | Nothing |
| CONTRIBUTOR | Public data only | Create sources, population records, events |
| EDITOR | Everything, including PENDING/REJECTED | Create, edit pending items, verify, reject |
| ADMIN | Everything | Same as EDITOR, plus delete sources |

A disabled account or an invalid/expired token gets **401**, even on public endpoints
when a token is sent.

### What is "public data"

A visitor or contributor only sees an item if **all** of these hold:

- the item is `VERIFIED`;
- its source is `VERIFIED`;
- its village is `VERIFIED` and the village's history source (if any) is `VERIFIED`.

Otherwise the item is treated as not found (**404**). Asking for `?status=PENDING` as a
visitor has no effect. Population records shown to visitors do not include
`submittedById`, `reviewedById` or `reviewNote`.

## Review rules (verify / reject)

- Only `PENDING` items can be reviewed or edited. A reviewed item is never edited;
  corrections are submitted as a new item.
- **Four-eyes rule:** a user cannot verify or reject an item they created or edited
  (checked from the audit log) → **403**.
- `reject` always needs a `note` (the reason) → otherwise **400**.
- Every create, update, verify and reject writes an audit entry in the same transaction.

### Concurrent edits and reviews

- If an item is reviewed while someone is editing it, the edit is refused with **409**
  and nothing is changed (conditional update on `status = PENDING`).
- If two editors review the same item at the same time, only one succeeds; the other
  gets **409**.
- **Stale review protection (recommended):** send `expectedUpdatedAt` with the
  `updatedAt` value you loaded. If the item changed since then, the review is refused
  with **409** `"The content was changed after you loaded it..."`. Optional for
  backwards compatibility.

```json
PATCH /api/v1/population/{id}/verify
{ "note": "Matches PCBS 2017", "expectedUpdatedAt": "2026-11-26T10:00:00.000Z" }
```

## Sources

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/sources` | Public | `page`, `limit` (≤100), `search`, `type`, `status`*, `sortBy` (`title`/`year`/`createdAt`), `order` |
| GET | `/sources/{id}` | Public | 404 if not public |
| POST | `/sources` | ADMIN, EDITOR, CONTRIBUTOR | `title`, `type`, optional `author`, `url`, `year`. Starts `PENDING` |
| PATCH | `/sources/{id}` | ADMIN, EDITOR | Any edit sets the source back to `PENDING` |
| PATCH | `/sources/{id}/verify` | ADMIN, EDITOR | Body: `note?`, `expectedUpdatedAt?` |
| PATCH | `/sources/{id}/reject` | ADMIN, EDITOR | Body: `note` (required), `expectedUpdatedAt?` |
| DELETE | `/sources/{id}` | ADMIN | 204; **409** if any record still cites it |

\* `status` is forced to `VERIFIED` for visitors and contributors.

Note: editing a verified source returns it to `PENDING`, so everything citing it
(population, events, landmarks, heritage, economy, facilities) is hidden from visitors
until it is verified again, and a village whose history source it is returns 404. See
`docs/adr/review-workflow-for-conflicting-data.md`.

## Population records

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/villages/{villageId}/population` | Public | History grouped by year. `fromYear`, `toYear`; editors can also pass `status` |
| GET | `/population/{id}` | Public | 404 if not public |
| GET | `/population/stats/by-governorate` | Public | Raw SQL report (below) |
| POST | `/villages/{villageId}/population` | ADMIN, EDITOR, CONTRIBUTOR | `sourceId`, `population` (0–5,000,000), `year` (1800–current). Starts `PENDING` |
| PATCH | `/population/{id}` | ADMIN, EDITOR | Pending records only |
| PATCH | `/population/{id}/verify` | ADMIN, EDITOR | Body: `note?`, `expectedUpdatedAt?` |
| PATCH | `/population/{id}/reject` | ADMIN, EDITOR | Body: `note` (required), `expectedUpdatedAt?` |

### Conflict detection

Records from different sources are never merged or overwritten. In the history, each
year has `hasConflict: true` when the records shown for that year disagree.

```json
{
  "villageId": "…",
  "status": "VERIFIED",
  "years": [
    { "year": 2007, "hasConflict": false, "records": [ { "population": 2000, "source": { … } } ] },
    { "year": 2017, "hasConflict": true,  "records": [ { "population": 2500 }, { "population": 2700 } ] }
  ]
}
```

### Governorate report (raw SQL)

Uses only public data. For each village it takes the **latest verified year**. If verified
sources disagree for that year, the report does not pick one silently; it reports a range.

| Field | Meaning |
|---|---|
| `villagesWithData` | Public villages with at least one public record |
| `villagesWithConflict` | Of those, villages whose latest year has different values |
| `totalPopulationMin` | Sum using the lowest value of each village's latest year |
| `totalPopulationMax` | Sum using the highest value (equal to min when there is no conflict) |
| `latestYear` | Most recent year used in the governorate |

**Breaking change:** the old `totalPopulation` field was replaced by
`totalPopulationMin` / `totalPopulationMax`. Clients and load tests that read
`totalPopulation` must be updated.

## Historical events

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/villages/{villageId}/events` | Public | Timeline, oldest first, undated last. `page`, `limit`, `fromYear`, `toYear`; editors can also pass `status` |
| GET | `/events/{id}` | Public | 404 if not public |
| POST | `/villages/{villageId}/events` | ADMIN, EDITOR, CONTRIBUTOR | `sourceId`, `title`, `description`, `year?`, `date?` (YYYY-MM-DD). Year must match date; no future dates |
| PATCH | `/events/{id}` | ADMIN, EDITOR | Pending events only |
| PATCH | `/events/{id}/verify` | ADMIN, EDITOR | Body: `note?`, `expectedUpdatedAt?` |
| PATCH | `/events/{id}/reject` | ADMIN, EDITOR | Body: `note` (required), `expectedUpdatedAt?`. The note is stored in the audit log |

## Errors

All errors use the shared error format. Status codes used by these endpoints:

| Code | When |
|---|---|
| 400 | Invalid body/query, missing reject reason, year/date mismatch, invalid `expectedUpdatedAt` |
| 401 | No token on a write, invalid/expired token, disabled account |
| 403 | Wrong role, or reviewing your own work (four-eyes) |
| 404 | Not found, or not public for this reader |
| 409 | Not pending anymore, concurrent review/edit, stale review, duplicate record, source still in use |
| 422 | Citing a rejected source |

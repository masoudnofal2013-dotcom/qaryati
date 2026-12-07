# API — Village content (landmarks, heritage, economy, facilities)

**Owner:** Member 4 · Interactive documentation with request/response schemas: **Swagger UI at `/api/docs`**
(tags *Landmarks*, *Heritage*, *Economy & agriculture*, *Public facilities*).

All four modules follow the same contract. Base path: `/api/v1`.

| Module | Collection | Item | `type` values |
|---|---|---|---|
| Landmarks | `/villages/:villageId/landmarks` | `/landmarks/:id` | ARCHAEOLOGICAL, TRADITIONAL_BUILDING, SPRING, RELIGIOUS, VIEWPOINT, OTHER |
| Heritage | `/villages/:villageId/heritage-items` | `/heritage-items/:id` | CRAFT, FOOD, AGRICULTURAL_PRACTICE, TRADITION, OTHER |
| Economy & agriculture | `/villages/:villageId/economic-activities` | `/economic-activities/:id` | CROP, CRAFT, INDUSTRY, LIVESTOCK, OTHER |
| Public facilities | `/villages/:villageId/facilities` | `/facilities/:id` | SCHOOL, CLINIC, LIBRARY, COMMUNITY_CENTER, PARK, SPORTS_FACILITY, OTHER |

## Endpoints and permissions

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | collection | public | Anonymous: only VERIFIED items of a VERIFIED village whose source (if any) is VERIFIED. EDITOR/ADMIN may filter by `status`. |
| GET | item | public | Anonymous users get 404 for anything not VERIFIED. |
| POST | collection | ADMIN, EDITOR, CONTRIBUTOR | Always created as **PENDING**. |
| PATCH | item | ADMIN, EDITOR | |
| PATCH | item `/verify` | ADMIN, EDITOR | Optional `note`. Not allowed for the user who created or edited the item. |
| PATCH | item `/reject` | ADMIN, EDITOR | `note` required. Same four-eyes rule. |
| DELETE | item | ADMIN | 204 No Content. |

Protected routes need `Authorization: Bearer <JWT>` from `POST /api/v1/auth/login`.

## List query parameters

`type`, `status` (EDITOR/ADMIN), `sortBy` (`name` · `type` · `createdAt`), `order` (`asc` · `desc`),
`page` (≥ 1), `limit` (1–100). Response: `{ data: [...], meta: { page, limit, total, totalPages } }`.

## Rules

- **Review workflow:** PENDING → VERIFIED or REJECTED. Only PENDING items can be reviewed (`409 NOT_PENDING`);
  the status change uses a conditional update, so two reviewers at the same moment cannot both succeed.
- **Four-eyes:** whoever created or edited an item cannot verify or reject it (`403`), read from the audit log —
  the same shared rule as population, history, sources and villages.
- **Audit:** every create, update, delete, verify and reject writes an audit entry (who, when, before/after)
  in the **same transaction** as the change.
- **Coordinates** (landmarks, facilities): `latitude` and `longitude` must be given together
  (`400 INVALID_COORDINATES`).

## Errors

Unified body from `HttpExceptionFilter`: `{ statusCode, code, message, error, details, requestId }`.
Codes used here: `VALIDATION_ERROR`, `INVALID_COORDINATES`, `VILLAGE_NOT_FOUND`, `LANDMARK_NOT_FOUND`,
`HERITAGE_ITEM_NOT_FOUND`, `ECONOMIC_ACTIVITY_NOT_FOUND`, `FACILITY_NOT_FOUND`, `NOT_PENDING`; plus 401, 403
and 429 (rate limit, see `Retry-After`).

# Village version history API

All paths below are relative to `/api/v1`. JWT bearer authentication is required. ADMIN and EDITOR can read history; only an active ADMIN can restore. Public and CONTRIBUTOR clients cannot access historical snapshots.

| Method | Path | Successful response |
| --- | --- | --- |
| GET | `/villages/{id}/versions?page=1&limit=20` | 200: `data`, `meta` |
| GET | `/villages/{id}/versions/compare?fromVersionId=...&toVersionId=...` | 200: `villageId`, `fromVersionId`, `toVersionId`, `changes` |
| GET | `/villages/{id}/versions/{versionId}` | 200: version metadata and `snapshot` (nullable) |
| POST | `/villages/{id}/versions/{versionId}/restore` | 200: `village`, `versionId`, `restoredFromVersionId` |

IDs are UUIDs. List defaults to page 1 and limit 20; page range 1–100000, limit 1–100. `meta` contains `page`, `limit`, `total`, `totalPages`. List entries contain `versionId`, `villageId`, `actorId`, `action`, `createdAt`, `requestId`, `hasFullSnapshot`, `restoredFromVersionId` and `restoreReason`. The last two are null unless restoration metadata is present. `requestId` can be null for older audit entries.

A full snapshot contains these twelve editable fields: `nameAr`, `nameEn`, `nameOrigin`, `governorateId`, `localAuthorityId`, `latitude`, `longitude`, `elevationMeters`, `areaKm2`, `locationDescription`, `historicalOverview`, `historySourceId`. Optional scalar fields can be explicitly null. Missing fields are not treated as null. Historical partial records are listed with `hasFullSnapshot: false` and their detail has `snapshot: null`. Complete snapshots may still fail restore if referenced records have since changed or been deleted.

Comparison direction is from the first version to the second. Unchanged fields and system metadata are excluded. Example (illustrative):

```json
{
  "changes": [
    { "field": "nameEn", "before": "Original", "after": "Edited" },
    { "field": "locationDescription", "before": null, "after": "New description" }
  ]
}
```

The actual comparison also includes the three IDs named in the table above.

## Restore

Load the current village using `GET /villages/{id}` as an authorized staff user. Copy its exact UTC `updatedAt` value (including milliseconds) into the restore body:

```json
{
  "reason": "Restore the correct historical overview",
  "expectedUpdatedAt": "2026-12-05T12:00:00.000Z"
}
```

The date above is illustrative; use the actual current value. The reason must contain a non-whitespace character and be at most 500 characters. The response includes the updated scalar village record (status PENDING), the new audit version ID and the source version ID. The previous version is not removed. The restorer cannot verify the restored content; another authorized reviewer must approve it. Related records are not rolled back.

| Status | Meaning |
| --- | --- |
| 400 | Invalid UUID, pagination, body, reason, timestamp format or unknown field |
| 401 | Missing/invalid authentication |
| 403 | Role not allowed or active-admin recheck failed |
| 404 | Village does not exist, or version is not part of that village |
| 409 | Incomplete snapshot, stale expectedUpdatedAt, or concurrent write conflict |
| 422 | Historical administration or source reference no longer valid |
| 429 | Rate limit exceeded |
| 503 | Shared HTTP rate limiter unavailable (when enabled) |

See `/api/docs` when Swagger is enabled. Version history is intentionally private; do not include it in a public-response cache.

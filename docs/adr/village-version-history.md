# ADR: Village version history and rollback

- Status: Implemented; local integration with cache and notifications verified under normal operating conditions; final PR/CI approval pending.
- Date: 2026-12-05
- Area: Villages, audit, authorization, data integrity

## Context

Qaryati already records mutations in `AuditLog` with an actor, entity type and ID, action, before/after JSON, request ID and timestamp. Staff need to inspect and compare previous village data and correct mistakes without erasing history or restoring an old approval. Existing geocoding audit records can contain only coordinates and status, and seed or imported data may have no audit history. The feature must not claim complete historical coverage where snapshots were not recorded.

## Decision

Reuse immutable-by-API audit entries as Memento-style snapshots. Keep history/compare/restore in `VillageVersionsService` and its own controller, with pure field selection and comparison helpers. No schema change or separate version table is needed. Use the audit UUID as the version identifier, not a sequential revision number. Sort by descending creation time and UUID as a deterministic tie-breaker; ties do not imply a strict chronology. List all recorded operations for an existing village, but mark incomplete entries and reject their restoration. Compare only complete snapshots of the same village. Validate the exact allowed editable fields with existing village DTO rules, preserving explicit null values and checking the coordinate pair. Never apply raw audit JSON to the database.

The scope is the twelve editable scalar village fields. Names, nearby places, population, history events, landmarks, heritage, economy and facilities are separately reviewed records and are not restored. Deleted villages are not recreated. A snapshot records source and administration IDs, not historical copies of those related entities.

History and comparison require ADMIN or EDITOR; restore requires an active ADMIN. A restore validates the current row and historical references in a serializable transaction, checks the supplied `expectedUpdatedAt` and uses a conditional write. It sets the village to PENDING and writes an UPDATE audit entry containing before/after snapshots, the source version ID and reason. This preserves the existing audit-based four-eyes rule. Failed transactions leave neither a mutation nor a success audit record. Stale or concurrent writes return 409; invalid historical references return 422.

Village update, delete, review and geocoding now also check the loaded row's updatedAt when writing. Village review runs in a serializable transaction. Successful changes advance the timestamp by at least one millisecond relative to the loaded row. Geocoding records complete snapshots going forward, and rejects a result if another mutation occurred during the external lookup. These changes protect competing writes in the implemented village paths; they do not make all client requests conditional (ordinary PATCH has no mandatory client version token), nor do they cover direct database edits or unrelated modules.

## Alternatives

- Separate `VillageVersion` table: more explicit model and retention policy, but duplicate persistence and migration/backfill work. Revisit if versioning must be independent of auditing or expand to related entities.
- Event sourcing or reconstruction of partial deltas: more complex replay and unreliable for historical records with missing data; rejected.
- Overwrite or delete audit history on restore: breaks accountability and the review workflow; rejected.
- Restore historical VERIFIED status: bypasses current source and reviewer rules; rejected.

## Consequences and trade-offs

- Reuses the existing indexed `(entityType, entityId)` lookup and audit transaction, reduces schema churn, and preserves attribution.
- The audit JSON payload grows for geocoding; history listing reads JSON to determine snapshot completeness. Deep offset pagination and sorting/counting large histories have costs. Measure before adding an index or a snapshot metadata column.
- History is limited to retained, complete audit entries. Older partial records are visible but not restorable; seeded rows may have no recorded versions. Audit retention must consider version-history needs. This is not a cryptographically tamper-proof archive.
- Historical foreign keys may no longer be valid; restore fails instead of inventing or silently substituting data.
- A restored village stays hidden from public readers until a different authorized reviewer approves it and all existing visibility rules hold. Restore now invalidates all optional public-cache tags and emits a committed change used for pending-review notifications. The cache is off by default because invalidation is not atomic with PostgreSQL; notification delivery remains best-effort. Staff history is not cached. The integrated regression verifies normal-operation visibility, independent review and notification delivery, not crash consistency.

## Verification

Build, snapshot tests, village service tests, and nine version-history E2E tests passed in the local run on 2026-12-05, with 285 unit/permission tests, 34 E2E tests and seven opt-in live geocoding tests successful overall before the documentation additions. The tests cover permissions, complete/partial snapshots, same-village scope, restore and audit, review separation, stale restore and concurrent restore, geocoding snapshots and stale provider results, and competing restore/review.

The OpenAPI schema test and opt-in benchmark passed before bonus integration. The combined branch subsequently passed the version-history E2E suite, the whole-app Swagger test and the rollback/cache/notification regression. A full post-hardening run and Docker/CI verification are still required. See [API contract](../api/village-versions.md) and [measurement protocol](../performance/village-version-history.md).

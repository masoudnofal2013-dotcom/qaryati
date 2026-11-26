# ADR: Review workflow for conflicting and unverified data

- Status: Accepted
- Date: 2026-11-26
- Area: Population records, historical events, sources

## Context

Population figures and historical facts about villages come from different references
(official statistics, books, archives, oral history). These references often disagree:
two sources can report different populations for the same village and year. Some
submissions are also incomplete or simply wrong.

The specification requires that important data references its source, that changes are
auditable, and that conflicting or incomplete data is handled explicitly instead of being
silently overwritten.

## Decision

1. Every population record and historical event must reference a source.
2. New records start as PENDING. Only an EDITOR or ADMIN can move them to VERIFIED or
   REJECTED. A rejection must include a reason.
3. A user cannot review a record they submitted (four-eyes principle).
4. Conflicting values are stored side by side, never merged or overwritten. The population
   history endpoint groups records by year and marks a year with `hasConflict: true` when
   verified sources disagree.
5. Reviewed records are immutable. A correction is submitted as a new record that goes
   through review again.
6. Each create, update, verify and reject writes an audit entry (who, when, before, after)
   in the same database transaction as the change.
7. Reviews use a conditional update (`WHERE status = 'PENDING'`), so if two editors review
   the same record at the same time, only one succeeds and the other gets 409 Conflict.

## Alternatives considered

- **Last write wins (simple UPDATE).** Easiest to build, but it destroys earlier values and
  their sources, and makes errors impossible to trace. Rejected.
- **Automatic resolution by source priority** (for example, official statistics always win).
  Hides real disagreements and the ranking itself is debatable. Rejected; editors decide,
  and the API exposes the conflict.
- **Full versioning / event sourcing** of every record. Gives complete history, but is too
  complex for the project scope. The audit log already keeps before/after snapshots of
  every important change.

## Consequences

Positive:
- No information is lost; every number can be traced to its source and reviewer.
- Clients can show disagreements honestly instead of a single misleading number.
- Review decisions are auditable and safe under concurrent use.

Negative:
- New data is not public until an editor reviews it, so a review queue must be managed.
- Clients must handle years with more than one value.
- Correcting a verified record takes two steps (submit a new one, then review it).

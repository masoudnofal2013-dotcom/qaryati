# ADR: Review workflow for conflicting and unverified data

- Status: Accepted
- Date: 2026-11-26 (updated 2026-11-28)
- Area: Population records, historical events, sources (and every module that cites a source)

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
3. **Four-eyes rule:** a user cannot review content they created or edited. Authorship is
   read from the audit log, so the rule also covers entities without a `submittedBy`
   column (events, sources) and an editor who changes someone else's submission.
4. Conflicting values are stored side by side, never merged or overwritten. The population
   history endpoint groups records by year and marks a year with `hasConflict: true` when
   the records shown for that year disagree.
5. Reviewed records are immutable. A correction is submitted as a new record that goes
   through review again.
6. Each create, update, verify and reject writes an audit entry (who, when, before, after)
   in the same database transaction as the change.
7. **Concurrency.** Reviews and edits use a conditional update (`WHERE status = 'PENDING'`):
   if two editors review the same record at once, only one succeeds; if a record is
   reviewed while someone edits it, the edit changes nothing. Both get 409 Conflict.
8. **Stale reviews.** Review requests can send `expectedUpdatedAt`. If the item changed
   after the reviewer loaded it, the review is refused with 409, so nobody approves a value
   they did not see.
9. **Reports do not hide conflicts.** The governorate report (raw SQL) uses each village's
   latest verified year; if sources disagree it returns a min/max range and counts the
   village in `villagesWithConflict` instead of silently picking one value.
10. **Editing a verified source sends it back to review** (see the next section).

## Editing a verified source

Any edit to a source (`PATCH /sources/:id`) sets it back to `PENDING`, even if it was
`VERIFIED`. A changed source has not been reviewed in its new form, so it is treated like
any other unreviewed content.

Because public data must be backed by a verified source, this has a cascading effect on
what **visitors and contributors** can see until the source is verified again:

| Content that cites the source | Effect for visitors |
|---|---|
| Population records (`sourceId` required) | Hidden; not counted in the governorate report |
| Historical events (`sourceId` required) | Hidden |
| Landmarks, heritage items, economic activities, public facilities (`sourceId` optional) | Items that cite this source are hidden; items with no source are not affected |
| A village whose `historySourceId` is this source | **The village stops being public**: the village, its population history and its timeline return 404 to visitors |

Known inconsistency (to fix in `common/village-content.rules.ts`): landmarks, heritage,
economy and facilities only check `village.status`, not the village's history source, so in
the last case their items stay visible while the village itself returns 404. Using
`PUBLIC_VILLAGE_WHERE` there would make all modules apply the same rule.

Nothing is deleted and editors/admins still see everything; it all becomes visible again
as soon as an editor verifies the source. If the source is **rejected** instead, the
content citing it stays hidden, and new content cannot cite it (422).

Rationale: showing data "backed" by a source whose content changed without review would
break the guarantee that every public number has a reviewed source.

Operational rule: editors should review edited sources first in the queue, and a source
that is widely cited (or used as a village history source) should only be edited when the
change matters.

## Alternatives considered

- **Last write wins (simple UPDATE).** Easiest to build, but it destroys earlier values and
  their sources, and makes errors impossible to trace. Rejected.
- **Automatic resolution by source priority** (for example, official statistics always win).
  Hides real disagreements and the ranking itself is debatable. Rejected; editors decide,
  and the API exposes the conflict.
- **Full versioning / event sourcing** of every record. Gives complete history, but is too
  complex for the project scope. The audit log already keeps before/after snapshots of
  every important change.
- **Keep a source VERIFIED after "small" edits.** The API cannot tell a typo fix from a
  changed title or URL that points somewhere else. Rejected.
- **Forbid editing verified sources.** Avoids the cascade but makes simple corrections
  impossible. Rejected.
- **Versioned sources** (an edit creates a new pending version while the verified version
  stays public). Best for visitors, but needs a schema change and version-aware queries in
  every module. Left as future work.

## Consequences

Positive:
- No information is lost; every number can be traced to its source and reviewer.
- Clients can show disagreements honestly instead of a single misleading number.
- Review decisions are auditable, made by a second person, and safe under concurrent use.
- Public data is always backed by a source that was reviewed in its current form.

Negative:
- New data is not public until an editor reviews it, so a review queue must be managed.
- Clients must handle years with more than one value, and report ranges (min/max).
- Correcting a verified record takes two steps (submit a new one, then review it).
- Editing a widely used source temporarily hides everything that cites it, and editing a
  village's history source hides the whole village from visitors, until it is re-verified.
- The four-eyes rule needs at least two reviewers (EDITOR/ADMIN) in the team.

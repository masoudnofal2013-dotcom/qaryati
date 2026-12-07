# ADR: Notifications as an observer of committed changes

- Status: Implemented on local integration review branch; final PR/CI approval pending
- Date: 2026-12-05
- Area: Notifications (member 2); touches the shared database and audit code
- Endpoints: `GET /api/v1/notifications`, `GET .../unread-count`, `PATCH .../read-all`,
  `PATCH .../{id}/read`, `DELETE .../{id}`

## Context

Contributors should learn that their submission was verified, or rejected and why, and
editors that something new is waiting. Ten kinds of content in nine modules can be created
and reviewed. Notifications must not slow down or break a review, must never describe a
change that was rolled back, and adding a kind of notification should not mean editing the
review code.

## Decision

1. **Observer pattern** with `@nestjs/event-emitter`. The notifications module is the
   observer; no content module knows it exists.
2. **One place to publish.** Every create and review already writes an audit entry inside
   its transaction. The audit writer records the change, and `PrismaService` publishes the
   collected changes as one event **after the commit**. A rolled-back transaction publishes
   nothing.
3. **Rules** decide who is told what. `ReviewOutcomeRule` tells the authors (from the audit
   log, like the four-eyes rule) the outcome, with the reason for a rejection.
   `NewSubmissionRule` tells active editors and admins except the actor, one message per batch. It also handles pending Village UPDATE events with `restoredFromVersionId` (rollback). A new kind of
   notification is a new rule added to one list (open/closed principle).
4. **Asynchronous after commit.** Delivery is not awaited by the request. Normal shutdown waits for
   it to finish.
5. **No duplicates, bounded retries.** `(auditLogId, recipientId)` is unique, and a failed
   delivery is tried 3 times (waiting 0.2 s, then 0.4 s).
6. **Private by construction.** The recipient always comes from the token. Someone else's
   notification answers 404, like one that does not exist.

## Alternatives considered

- **Call a notification service from every review method.** Explicit, but couples nine
  modules to notifications and every new module must remember to call it. Rejected.
- **Emit the event inside the transaction.** The listener could run before the commit, or
  for a change that is rolled back. Rejected.
- **Write notifications inside the review transaction.** Never lost, but a notification
  bug would then fail reviews, and every review pays for it. Rejected.
- **Transactional outbox** (`@nestjs/outbox`) or a queue. Closes the loss window below, at
  the price of a worker and more moving parts. The recommended next step if notifications
  become critical.
- **WebSockets / email.** Delivery channels that can be added as further observers; the API
  is currently polled.

## Consequences and trade-offs

- Reviews barely get slower (see the [measurements](../performance-bonus-features.md)).
- **Notifications can be lost** if the process is killed between the commit and the insert,
  or if all 3 attempts fail (logged with the audit entry ids). Delivery is therefore "at
  most once" per retained audit/recipient key, not guaranteed across crashes. A durable outbox is not implemented.
- Delivery timing relative to the HTTP response is not guaranteed; clients may need to poll.
- The publishing is implicit: any change audited inside `prisma.$transaction` is published.
  Content writes already follow that rule; a write that skips the audit sends nothing.
- `PrismaService` wraps `$transaction`. This is covered by end-to-end tests (commit,
  rollback, concurrent transactions) that must keep passing after a Prisma upgrade.
- Creation and village rollback announce work for review. Ordinary edits that send a village or source back to PENDING do not (a further rule can add it). Recipients are active staff other than the actor; previous authors may still be ineligible to review under the four-eyes rule.
- Committed event snapshots use the same redacted JSON as audit rows; known credential keys are masked before publishing.
- Every editor and admin gets a row per submission; with many reviewers this table grows
  quickly, and nothing deletes old rows yet.

## Integration verification

On 2026-12-05, 41 notification unit/permission tests, 24 notification E2E tests, 3 audit-event redaction tests and the rollback/cache/notification regression passed locally. Concurrent reviews and duplicate delivery were tested; process-crash durability was not established.

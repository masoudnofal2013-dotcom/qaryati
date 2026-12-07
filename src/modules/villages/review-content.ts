import { ConflictException, NotFoundException } from '@nestjs/common';
import { AuditAction, Prisma, VerificationStatus } from '../../generated/prisma/client';
import { assertNotAuthor, expectedVersion, STALE_REVIEW_MESSAGE } from '../../common/review-rules';
import { writeAudit } from '../audit/audit.service';

/** The outcome a reviewer can choose. Content can never be moved back to PENDING by a review. */
export type ReviewStatus = Exclude<VerificationStatus, 'PENDING'>;

export interface ReviewInput {
  note?: string;
  expectedUpdatedAt?: string;
}

/** Conditions the row must still match for the status change to happen. */
export interface ReviewableWhere {
  status: typeof VerificationStatus.PENDING;
  updatedAt?: Date;
}

export interface ReviewTarget<R extends object> {
  entityType: string;
  entityId: string;
  /** Loads the row, or null when it does not exist (or belongs to another village). */
  load: () => Promise<{ status: VerificationStatus } | null>;
  notFound: () => NotFoundException;
  /** Must change the status only on a row that also matches `where`, and return how many rows changed. */
  setStatus: (where: ReviewableWhere, status: ReviewStatus) => Promise<{ count: number }>;
  /** Loads the row again after the change, in the shape returned to the client. */
  reload: () => Promise<R>;
}

/**
 * Verify or reject one piece of village content (village, village name, nearby place).
 * Must be called inside a transaction, so the status change and its audit entry are saved together.
 *
 * - 404 when the content does not exist.
 * - 403 when the reviewer created or edited it (four-eyes rule, read from the audit log).
 * - 409 when it is not PENDING, or when it changed after the reviewer loaded it.
 */
export async function reviewContent<R extends object>(
  tx: Prisma.TransactionClient,
  target: ReviewTarget<R>,
  status: ReviewStatus,
  reviewerId: string,
  input: ReviewInput,
): Promise<R> {
  const before = await target.load();
  if (!before) {
    throw target.notFound();
  }

  await assertNotAuthor(tx, target.entityType, target.entityId, reviewerId);

  if (before.status !== VerificationStatus.PENDING) {
    throw new ConflictException(
      `Only pending content can be reviewed (current status: ${before.status})`,
    );
  }

  // Conditional write: if someone edited or reviewed the row after it was read,
  // nothing is changed and the reviewer is asked to reload.
  const { count } = await target.setStatus(
    { status: VerificationStatus.PENDING, ...expectedVersion(input.expectedUpdatedAt) },
    status,
  );
  if (count === 0) {
    throw new ConflictException(STALE_REVIEW_MESSAGE);
  }

  const after = await target.reload();
  await writeAudit(tx, {
    actorId: reviewerId,
    action: status === VerificationStatus.VERIFIED ? AuditAction.VERIFY : AuditAction.REJECT,
    entityType: target.entityType,
    entityId: target.entityId,
    before,
    after: { ...after, reviewNote: input.note },
  });
  return after;
}

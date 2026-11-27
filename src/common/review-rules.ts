import { ForbiddenException } from '@nestjs/common';
import { AuditAction, Prisma } from '../generated/prisma/client';

/**
 * Four-eyes rule: whoever created or edited a piece of content cannot verify or reject it.
 *
 * Authorship is read from the audit log, so the rule works for every reviewable entity,
 * including those without a "submittedBy" column (historical events, sources), and it also
 * catches an editor who changes someone else's submission and then tries to approve it.
 * Uses the existing (entityType, entityId) index on AuditLog.
 */
export async function assertNotAuthor(
  tx: Prisma.TransactionClient,
  entityType: string,
  entityId: string,
  reviewerId: string,
): Promise<void> {
  const authored = await tx.auditLog.findFirst({
    where: {
      entityType,
      entityId,
      actorId: reviewerId,
      action: { in: [AuditAction.CREATE, AuditAction.UPDATE] },
    },
    select: { id: true },
  });

  if (authored) {
    throw new ForbiddenException('You cannot review content that you created or edited');
  }
}

/**
 * Optimistic concurrency for reviews. The client sends the `updatedAt` of the version the
 * reviewer actually looked at; the review only succeeds if the row still has that value.
 * This stops an editor from approving a value that someone changed after it was loaded.
 * Optional, so existing clients keep working without it.
 */
export function expectedVersion(expectedUpdatedAt?: string): { updatedAt?: Date } {
  return expectedUpdatedAt ? { updatedAt: new Date(expectedUpdatedAt) } : {};
}

export const STALE_REVIEW_MESSAGE =
  'The content was changed after you loaded it. Reload it and review again.';

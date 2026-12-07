import { Injectable } from '@nestjs/common';

import { Change } from '../../common/events/committed-changes';
import { PrismaService } from '../../database/prisma.service';
import { AuditAction, NotificationType, Prisma, Role, VerificationStatus } from '../../generated/prisma/client';

export type NotificationDraft = Prisma.NotificationCreateManyInput;

/**
 * One kind of notification: which changes it cares about and who should hear of them.
 * A new kind is a new rule added to NOTIFICATION_RULES; the code that creates or reviews
 * content does not change.
 */
export interface NotificationRule {
  draft(changes: Change[]): Promise<NotificationDraft[]>;
}

export const NOTIFICATION_RULES = Symbol('NOTIFICATION_RULES');

/** Audited entity types that go through review, with the words used in messages. */
export const REVIEWABLE: Record<string, string> = {
  Village: 'village',
  VillageName: 'village name',
  NearbyPlace: 'nearby place',
  Landmark: 'landmark',
  HeritageItem: 'heritage item',
  EconomicActivity: 'economic activity',
  PublicFacility: 'public facility',
  PopulationRecord: 'population record',
  HistoricalEvent: 'historical event',
  Source: 'source',
};

type Fields = Record<string, unknown>;

const fields = (change: Change) => (change.after ?? change.before ?? {}) as Fields;
const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

/** Describes a reviewable record using its name or title. */
function describe(change: Change): string {
  const data = fields(change);
  const name =
    text(data.nameAr) ??
    text(data.name) ??
    text(data.title) ??
    (typeof data.population === 'number' ? `${data.population} (${String(data.year)})` : undefined);
  return name ? `${REVIEWABLE[change.entityType]} "${name}"` : REVIEWABLE[change.entityType];
}

function target(change: Change) {
  return {
    entityType: change.entityType,
    entityId: change.entityId,
    villageId: change.entityType === 'Village' ? change.entityId : text(fields(change).villageId),
    auditLogId: change.auditId,
  };
}

/** Tells whoever created or edited an item that it was verified, or rejected and why. */
@Injectable()
export class ReviewOutcomeRule implements NotificationRule {
  constructor(private readonly prisma: PrismaService) {}

  async draft(changes: Change[]): Promise<NotificationDraft[]> {
    const reviews = changes.filter(
      (c) =>
        (c.action === AuditAction.VERIFY || c.action === AuditAction.REJECT) &&
        c.entityType in REVIEWABLE,
    );
    const drafts: NotificationDraft[] = [];

    for (const review of reviews) {
      // Authorship comes from the audit log, like the four-eyes rule.
      const authors = await this.prisma.auditLog.findMany({
        where: {
          entityType: review.entityType,
          entityId: review.entityId,
          action: { in: [AuditAction.CREATE, AuditAction.UPDATE] },
          actorId: { not: review.actorId },
          actor: { isActive: true },
        },
        distinct: ['actorId'],
        select: { actorId: true },
      });
      const rejected = review.action === AuditAction.REJECT;

      for (const { actorId } of authors) {
        drafts.push({
          ...target(review),
          recipientId: actorId,
          type: rejected ? NotificationType.CONTENT_REJECTED : NotificationType.CONTENT_VERIFIED,
          message: `Your ${describe(review)} was ${rejected ? 'rejected' : 'verified'}`,
          reason: rejected ? text(fields(review).reviewNote) : undefined,
        });
      }
    }
    return drafts;
  }
}

/** A rollback is recorded as UPDATE and creates a new pending village version. */
function isVillageRestore(change: Change): boolean {
  const data = fields(change);
  return change.action === AuditAction.UPDATE &&
    change.entityType === 'Village' &&
    data.status === VerificationStatus.PENDING &&
    typeof data.restoredFromVersionId === 'string' &&
    data.restoredFromVersionId.length > 0;
}

/** Tells editors and admins that a submission or restored village awaits review. */
@Injectable()
export class NewSubmissionRule implements NotificationRule {
  constructor(private readonly prisma: PrismaService) {}

  async draft(changes: Change[]): Promise<NotificationDraft[]> {
    // One notification per author and type, so a batch of 200 villages is one message, not 200.
    const batches = new Map<string, Change[]>();
    for (const change of changes) {
      if (!(change.entityType in REVIEWABLE)) continue;
      if (change.action !== AuditAction.CREATE && !isVillageRestore(change)) continue;
      const key = `${change.actorId}:${change.entityType}:${isVillageRestore(change) ? 'restore' : 'create'}`;
      batches.set(key, [...(batches.get(key) ?? []), change]);
    }
    if (batches.size === 0) return [];

    const reviewers = await this.prisma.user.findMany({
      where: { isActive: true, role: { in: [Role.ADMIN, Role.EDITOR] } },
      select: { id: true },
    });

    return [...batches.values()].flatMap((batch) => {
      const [first] = batch;
      const single = batch.length === 1;
      return reviewers
        .filter((reviewer) => reviewer.id !== first.actorId)
        .map((reviewer) => ({
          ...target(first),
          villageId: single ? target(first).villageId : undefined,
          recipientId: reviewer.id,
          type: NotificationType.SUBMISSION_PENDING,
          itemCount: batch.length,
          message: single
            ? isVillageRestore(first)
              ? `Restored ${describe(first)} is waiting for review`
              : `New ${describe(first)} is waiting for review`
            : isVillageRestore(first)
              ? `${batch.length} restored villages are waiting for review`
              : `${batch.length} new ${REVIEWABLE[first.entityType]} submissions are waiting for review`,
        }));
    });
  }
}

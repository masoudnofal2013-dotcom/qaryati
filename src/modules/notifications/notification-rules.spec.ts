import { Change } from '../../common/events/committed-changes';
import { PrismaService } from '../../database/prisma.service';
import { AuditAction, NotificationType } from '../../generated/prisma/client';
import { NewSubmissionRule, ReviewOutcomeRule } from './notification-rules';

const change = (action: AuditAction, extra: Partial<Change> = {}): Change => ({
  auditId: 'audit-1',
  actorId: 'actor',
  action,
  entityType: 'Landmark',
  entityId: 'landmark-1',
  after: { name: 'عين البلد', villageId: 'village-1' },
  ...extra,
});

describe('notification rules', () => {
  const prisma = { auditLog: { findMany: jest.fn() }, user: { findMany: jest.fn() } };
  const outcome = new ReviewOutcomeRule(prisma as unknown as PrismaService);
  const submission = new NewSubmissionRule(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.auditLog.findMany.mockResolvedValue([{ actorId: 'author' }]);
    prisma.user.findMany.mockResolvedValue([{ id: 'editor' }, { id: 'actor' }]);
  });

  describe('ReviewOutcomeRule', () => {
    it('tells the authors why their item was rejected', async () => {
      const drafts = await outcome.draft([
        change(AuditAction.REJECT, { after: { name: 'عين البلد', villageId: 'village-1', reviewNote: 'no source' } }),
      ]);

      expect(drafts).toEqual([{
        auditLogId: 'audit-1', recipientId: 'author', type: NotificationType.CONTENT_REJECTED,
        entityType: 'Landmark', entityId: 'landmark-1', villageId: 'village-1',
        message: 'Your landmark "عين البلد" was rejected', reason: 'no source',
      }]);
    });

    it('sends no reason with a verification', async () => {
      const [draft] = await outcome.draft([change(AuditAction.VERIFY, { after: { name: 'x', reviewNote: 'ok' } })]);

      expect(draft.type).toBe(NotificationType.CONTENT_VERIFIED);
      expect(draft.reason).toBeUndefined();
    });

    it('looks for active authors other than the reviewer', async () => {
      await outcome.draft([change(AuditAction.VERIFY)]);

      expect(prisma.auditLog.findMany.mock.calls[0][0].where).toEqual({
        entityType: 'Landmark', entityId: 'landmark-1',
        action: { in: [AuditAction.CREATE, AuditAction.UPDATE] },
        actorId: { not: 'actor' }, actor: { isActive: true },
      });
    });

    it.each([AuditAction.CREATE, AuditAction.UPDATE, AuditAction.DELETE])('ignores %s', async (action) => {
      await expect(outcome.draft([change(action)])).resolves.toEqual([]);
      expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
    });
  });

  describe('NewSubmissionRule', () => {
    it('tells every editor and admin except the author', async () => {
      const drafts = await submission.draft([change(AuditAction.CREATE)]);

      expect(drafts).toHaveLength(1);
      expect(drafts[0]).toMatchObject({
        recipientId: 'editor', type: NotificationType.SUBMISSION_PENDING, itemCount: 1,
        message: 'New landmark "عين البلد" is waiting for review', villageId: 'village-1',
      });
    });

    it('sums up a batch into one message per reviewer', async () => {
      const batch = Array.from({ length: 200 }, (_, i) =>
        change(AuditAction.CREATE, { auditId: `a${i}`, entityType: 'Village', entityId: `v${i}`, after: { nameAr: `${i}` } }),
      );

      const drafts = await submission.draft(batch);

      expect(drafts).toHaveLength(1);
      expect(drafts[0]).toMatchObject({
        itemCount: 200, auditLogId: 'a0', entityId: 'v0', villageId: undefined,
        message: '200 new village submissions are waiting for review',
      });
    });

    it('ignores changes to records that are not reviewed, such as users', async () => {
      await expect(submission.draft([change(AuditAction.CREATE, { entityType: 'User' })])).resolves.toEqual([]);
      await expect(submission.draft([change(AuditAction.UPDATE)])).resolves.toEqual([]);
      expect(prisma.user.findMany).not.toHaveBeenCalled();
    });
  });
});

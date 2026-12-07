import { Change } from '../../common/events/committed-changes';
import { PrismaService } from '../../database/prisma.service';
import { AuditAction, NotificationType, VerificationStatus } from '../../generated/prisma/client';
import { NewSubmissionRule } from './notification-rules';

const restored: Change = {
  auditId: 'restore-audit', actorId: 'admin', action: AuditAction.UPDATE,
  entityType: 'Village', entityId: 'village',
  after: { nameEn: 'Original', status: VerificationStatus.PENDING, restoredFromVersionId: 'old-version' },
};

describe('Rollback notifications', () => {
  const prisma = { user: { findMany: jest.fn() } };
  const rule = new NewSubmissionRule(prisma as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.user.findMany.mockResolvedValue([{ id: 'admin' }, { id: 'reviewer' }]);
  });

  it('notifies another reviewer of a restored pending village, not the restore author', async () => {
    const drafts = await rule.draft([restored]);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      auditLogId: 'restore-audit', recipientId: 'reviewer', entityId: 'village',
      villageId: 'village', type: NotificationType.SUBMISSION_PENDING, itemCount: 1,
      message: 'Restored village is waiting for review',
    });
  });

  it('does not treat an ordinary update as a restore', async () => {
    const { restoredFromVersionId, ...after } = restored.after as Record<string, unknown>;
    await expect(rule.draft([{ ...restored, after }])).resolves.toEqual([]);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });

  it('does not send a pending notification for a verified version', async () => {
    await expect(rule.draft([{ ...restored, after: {
      ...(restored.after as object), status: VerificationStatus.VERIFIED,
    } }])).resolves.toEqual([]);
  });
});

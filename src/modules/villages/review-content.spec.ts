import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { STALE_REVIEW_MESSAGE } from '../../common/review-rules';
import { AuditAction, Prisma, VerificationStatus } from '../../generated/prisma/client';
import { reviewContent, ReviewTarget } from './review-content';

const ENTITY_ID = '44444444-4444-4444-8444-444444444444';
const REVIEWER_ID = '55555555-5555-4555-8555-555555555555';

describe('reviewContent', () => {
  const tx = {
    auditLog: { findFirst: jest.fn(), create: jest.fn() },
  };
  let target: jest.Mocked<ReviewTarget<{ id: string; status: VerificationStatus }>>;

  beforeEach(() => {
    jest.resetAllMocks();
    tx.auditLog.findFirst.mockResolvedValue(null); // reviewer is not the author
    target = {
      entityType: 'Village',
      entityId: ENTITY_ID,
      load: jest.fn().mockResolvedValue({ id: ENTITY_ID, status: VerificationStatus.PENDING }),
      notFound: jest.fn(() => new NotFoundException('missing')),
      setStatus: jest.fn().mockResolvedValue({ count: 1 }),
      reload: jest.fn().mockResolvedValue({ id: ENTITY_ID, status: VerificationStatus.VERIFIED }),
    };
  });

  const run = (status: 'VERIFIED' | 'REJECTED', input = {}) =>
    reviewContent(
      tx as unknown as Prisma.TransactionClient,
      target,
      status,
      REVIEWER_ID,
      input,
    );

  it('verifies pending content and records VERIFY with the note in the audit log', async () => {
    const result = await run(VerificationStatus.VERIFIED, { note: 'checked against the census' });

    expect(result.status).toBe(VerificationStatus.VERIFIED);
    expect(target.setStatus).toHaveBeenCalledWith(
      { status: VerificationStatus.PENDING },
      VerificationStatus.VERIFIED,
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: REVIEWER_ID,
        action: AuditAction.VERIFY,
        entityType: 'Village',
        entityId: ENTITY_ID,
        before: { id: ENTITY_ID, status: VerificationStatus.PENDING },
        after: expect.objectContaining({ reviewNote: 'checked against the census' }),
      }),
    });
  });

  it('records REJECT when rejecting', async () => {
    target.reload.mockResolvedValue({ id: ENTITY_ID, status: VerificationStatus.REJECTED });
    await run(VerificationStatus.REJECTED, { note: 'wrong governorate' });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: AuditAction.REJECT }),
    });
  });

  it('returns 404 when the content does not exist', async () => {
    target.load.mockResolvedValue(null);
    await expect(run(VerificationStatus.VERIFIED)).rejects.toBeInstanceOf(NotFoundException);
    expect(target.setStatus).not.toHaveBeenCalled();
  });

  it('returns 403 when the reviewer created or edited the content (four-eyes rule)', async () => {
    tx.auditLog.findFirst.mockResolvedValue({ id: 'my-own-create-entry' });

    await expect(run(VerificationStatus.VERIFIED)).rejects.toBeInstanceOf(ForbiddenException);

    expect(tx.auditLog.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        entityType: 'Village',
        entityId: ENTITY_ID,
        actorId: REVIEWER_ID,
      }),
      select: { id: true },
    });
    expect(target.setStatus).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });

  it.each([VerificationStatus.VERIFIED, VerificationStatus.REJECTED])(
    'returns 409 when the content is already %s',
    async (current) => {
      target.load.mockResolvedValue({ status: current });
      await expect(run(VerificationStatus.VERIFIED)).rejects.toBeInstanceOf(ConflictException);
      expect(target.setStatus).not.toHaveBeenCalled();
    },
  );

  it('only changes the version the reviewer looked at (expectedUpdatedAt)', async () => {
    const seen = '2026-11-20T10:00:00.000Z';
    await run(VerificationStatus.VERIFIED, { expectedUpdatedAt: seen });
    expect(target.setStatus).toHaveBeenCalledWith(
      { status: VerificationStatus.PENDING, updatedAt: new Date(seen) },
      VerificationStatus.VERIFIED,
    );
  });

  it('returns 409 and writes nothing when the content changed after it was loaded', async () => {
    target.setStatus.mockResolvedValue({ count: 0 });

    await expect(
      run(VerificationStatus.VERIFIED, { expectedUpdatedAt: '2026-11-20T10:00:00.000Z' }),
    ).rejects.toThrow(STALE_REVIEW_MESSAGE);

    expect(target.reload).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});

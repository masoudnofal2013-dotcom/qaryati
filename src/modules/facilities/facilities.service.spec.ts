import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AuditAction, FacilityType, VerificationStatus } from '../../generated/prisma/client';
import { PUBLIC_VILLAGE_CONTENT_WHERE } from '../../common/village-content.rules';
import { FacilitiesService } from './facilities.service';

describe('FacilitiesService', () => {
  const villageId = '11111111-1111-1111-1111-111111111111';
  const actor = '22222222-2222-2222-2222-222222222222';
  let tx: { auditLog: { findFirst: jest.Mock } };
  let repo: Record<string, jest.Mock>;
  let audit: { log: jest.Mock };
  let service: FacilitiesService;

  beforeEach(() => {
    // The four-eyes check reads the audit log through the transaction client.
    tx = { auditLog: { findFirst: jest.fn().mockResolvedValue(null) } };
    repo = {
      transaction: jest.fn().mockImplementation((fn) => fn(tx)),
      villageExists: jest.fn().mockResolvedValue(true),
      findMany: jest.fn().mockResolvedValue([[], 0]),
      findById: jest.fn(),
      create: jest.fn().mockImplementation(async (data) => ({ id: 'x-1', ...data })),
      update: jest.fn().mockImplementation(async (id, data) => ({ id, ...data })),
      delete: jest.fn().mockResolvedValue({}),
      setStatusIfPending: jest.fn().mockResolvedValue(1),
    };
    audit = { log: jest.fn().mockResolvedValue(undefined) };
    service = new FacilitiesService(repo as any, audit as any);
  });

  const dto = { name: 'مدرسة القرية', type: FacilityType.SCHOOL };

  it('creates new items as PENDING and audits them in the same transaction', async () => {
    const result = await service.create(villageId, dto, actor);
    expect(result.status).toBe(VerificationStatus.PENDING);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ villageId }), tx);
    expect(audit.log).toHaveBeenCalledWith(tx, expect.objectContaining({ actorId: actor, action: AuditAction.CREATE, entityId: 'x-1' }));
  });

  it('rejects an item for a missing village', async () => {
    repo.villageExists.mockResolvedValue(false);
    await expect(service.create(villageId, dto, actor)).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('rejects latitude without longitude', async () => {
    await expect(service.create(villageId, { ...dto, latitude: 31.9 }, actor)).rejects.toBeInstanceOf(BadRequestException);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('validates coordinates against existing values on update', async () => {
    repo.findById.mockResolvedValue({ id: 'x-1', latitude: null, longitude: null });
    await expect(service.update('x-1', { latitude: 31.9 }, actor)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('shows only public content to anonymous readers', async () => {
    await service.listForVillage(villageId, { page: 1, limit: 20, order: 'asc', sortBy: 'name', status: VerificationStatus.PENDING } as any, true);
    expect(repo.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ villageId, ...PUBLIC_VILLAGE_CONTENT_WHERE }),
    }));
  });

  it('lets editors filter by status and paginates', async () => {
    repo.findMany.mockResolvedValue([[{ id: 'a' }], 41]);
    const res = await service.listForVillage(villageId, {
      page: 3, limit: 20, order: 'asc', sortBy: 'name', status: VerificationStatus.PENDING, type: FacilityType.SCHOOL,
    } as any, false);
    expect(repo.findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 40, take: 20,
      where: { villageId, type: FacilityType.SCHOOL, status: VerificationStatus.PENDING },
    }));
    expect(res.meta).toEqual({ page: 3, limit: 20, total: 41, totalPages: 3 });
  });

  it('returns 404 for an unknown item', async () => {
    repo.findById.mockResolvedValue(null);
    await expect(service.getById('x')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('audits before/after values on update', async () => {
    const before = { id: 'x-1', description: 'old', latitude: null, longitude: null };
    repo.findById.mockResolvedValue(before);
    await service.update('x-1', { description: 'new' }, actor);
    expect(audit.log).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: AuditAction.UPDATE, before, after: expect.objectContaining({ description: 'new' }),
    }));
  });

  it('deletes and audits the deleted values', async () => {
    const before = { id: 'x-1' };
    repo.findById.mockResolvedValue(before);
    await service.remove('x-1', actor);
    expect(repo.delete).toHaveBeenCalledWith('x-1', tx);
    expect(audit.log).toHaveBeenCalledWith(tx, expect.objectContaining({ action: AuditAction.DELETE, before }));
  });

  it('verifies a pending item and audits it with the note', async () => {
    repo.findById
      .mockResolvedValueOnce({ id: 'x-1', status: VerificationStatus.PENDING })
      .mockResolvedValueOnce({ id: 'x-1', status: VerificationStatus.VERIFIED });
    const result = await service.verify('x-1', actor, 'checked');
    expect(repo.setStatusIfPending).toHaveBeenCalledWith('x-1', VerificationStatus.VERIFIED, tx);
    expect(result.status).toBe(VerificationStatus.VERIFIED);
    expect(audit.log).toHaveBeenCalledWith(tx, expect.objectContaining({
      action: AuditAction.VERIFY, after: expect.objectContaining({ reviewNote: 'checked' }),
    }));
  });

  it('rejects a pending item', async () => {
    repo.findById
      .mockResolvedValueOnce({ id: 'x-1', status: VerificationStatus.PENDING })
      .mockResolvedValueOnce({ id: 'x-1', status: VerificationStatus.REJECTED });
    await service.reject('x-1', actor, 'no source');
    expect(repo.setStatusIfPending).toHaveBeenCalledWith('x-1', VerificationStatus.REJECTED, tx);
    expect(audit.log).toHaveBeenCalledWith(tx, expect.objectContaining({ action: AuditAction.REJECT }));
  });

  it('forbids reviewing an item you created or edited (four-eyes rule)', async () => {
    repo.findById.mockResolvedValue({ id: 'x-1', status: VerificationStatus.PENDING });
    tx.auditLog.findFirst.mockResolvedValue({ id: 'audit-1' });
    await expect(service.verify('x-1', actor)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.reject('x-1', actor, 'no')).rejects.toBeInstanceOf(ForbiddenException);
    expect(tx.auditLog.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ entityType: 'PublicFacility', entityId: 'x-1', actorId: actor }),
    }));
    expect(repo.setStatusIfPending).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('refuses to review an item that is no longer pending', async () => {
    repo.findById.mockResolvedValue({ id: 'x-1', status: VerificationStatus.VERIFIED });
    repo.setStatusIfPending.mockResolvedValue(0);
    await expect(service.verify('x-1', actor)).rejects.toBeInstanceOf(ConflictException);
    expect(audit.log).not.toHaveBeenCalled();
  });
});

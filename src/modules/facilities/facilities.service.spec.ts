import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FacilityType, VerificationStatus } from '../../generated/prisma/client';
import { FacilitiesService } from './facilities.service';

describe('FacilitiesService', () => {
  const villageId = '11111111-1111-1111-1111-111111111111';
  let repo: Record<string, jest.Mock>;
  let service: FacilitiesService;

  beforeEach(() => {
    repo = {
      villageExists: jest.fn().mockResolvedValue(true),
      findMany: jest.fn().mockResolvedValue([[], 0]),
      findById: jest.fn(),
      create: jest.fn().mockImplementation(async (data) => ({ id: 'x-1', ...data })),
      update: jest.fn().mockImplementation(async (id, data) => ({ id, ...data })),
      delete: jest.fn().mockResolvedValue({}),
    };
    service = new FacilitiesService(repo as any);
  });

  const dto = { name: 'مدرسة القرية الأساسية', type: FacilityType.SCHOOL };

  it('creates new items as PENDING', async () => {
    const result = await service.create(villageId, dto);
    expect(result.status).toBe(VerificationStatus.PENDING);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ villageId }));
  });

  it('rejects an item for a missing village', async () => {
    repo.villageExists.mockResolvedValue(false);
    await expect(service.create(villageId, dto)).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('rejects latitude without longitude', async () => {
    await expect(service.create(villageId, { ...dto, latitude: 31.9 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts a full coordinate pair', async () => {
    await expect(service.create(villageId, { ...dto, latitude: 31.9, longitude: 35.2 })).resolves.toBeDefined();
  });

  it('validates coordinates against existing values on update', async () => {
    repo.findById.mockResolvedValue({ id: 'x-1', latitude: null, longitude: null });
    await expect(service.update('x-1', { latitude: 31.9 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('paginates and filters by status and type', async () => {
    repo.findMany.mockResolvedValue([[{ id: 'a' }], 41]);
    const res = await service.listForVillage(villageId, {
      page: 3, limit: 20, order: 'asc', sortBy: 'name',
      status: VerificationStatus.VERIFIED, type: FacilityType.SCHOOL,
    });
    expect(repo.findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 40, take: 20,
      where: { villageId, status: VerificationStatus.VERIFIED, type: FacilityType.SCHOOL },
    }));
    expect(res.meta).toEqual({ page: 3, limit: 20, total: 41, totalPages: 3 });
  });

  it('returns 404 for an unknown item', async () => {
    repo.findById.mockResolvedValue(null);
    await expect(service.getById('x')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('deletes an existing item', async () => {
    repo.findById.mockResolvedValue({ id: 'x-1' });
    await service.remove('x-1');
    expect(repo.delete).toHaveBeenCalledWith('x-1');
  });
});

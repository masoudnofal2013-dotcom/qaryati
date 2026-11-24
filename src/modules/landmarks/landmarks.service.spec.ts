import { BadRequestException, NotFoundException } from '@nestjs/common';
import { LandmarkType, VerificationStatus } from '../../generated/prisma/client';
import { LandmarksService } from './landmarks.service';

describe('LandmarksService', () => {
  const villageId = '11111111-1111-1111-1111-111111111111';
  let repo: Record<string, jest.Mock>;
  let service: LandmarksService;

  beforeEach(() => {
    repo = {
      villageExists: jest.fn().mockResolvedValue(true),
      findMany: jest.fn().mockResolvedValue([[], 0]),
      findById: jest.fn(),
      create: jest.fn().mockImplementation(async (data) => ({ id: 'lm-1', ...data })),
      update: jest.fn().mockImplementation(async (id, data) => ({ id, ...data })),
      delete: jest.fn().mockResolvedValue({}),
    };
    service = new LandmarksService(repo as any);
  });

  const dto = { name: 'عين البلد', type: LandmarkType.SPRING };

  it('creates new landmarks as PENDING', async () => {
    const result = await service.create(villageId, dto);
    expect(result.status).toBe(VerificationStatus.PENDING);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ villageId }));
  });

  it('rejects a landmark for a missing village', async () => {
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

  it('paginates and filters by status and type', async () => {
    repo.findMany.mockResolvedValue([[{ id: 'a' }], 41]);
    const res = await service.listForVillage(villageId, {
      page: 3, limit: 20, order: 'asc', sortBy: 'name',
      status: VerificationStatus.VERIFIED, type: LandmarkType.SPRING,
    });
    expect(repo.findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 40, take: 20,
      where: { villageId, status: VerificationStatus.VERIFIED, type: LandmarkType.SPRING },
    }));
    expect(res.meta).toEqual({ page: 3, limit: 20, total: 41, totalPages: 3 });
  });

  it('returns 404 for an unknown landmark', async () => {
    repo.findById.mockResolvedValue(null);
    await expect(service.getById('x')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('validates coordinates against existing values on update', async () => {
    repo.findById.mockResolvedValue({ id: 'lm-1', latitude: null, longitude: null });
    await expect(service.update('lm-1', { latitude: 31.9 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('deletes an existing landmark', async () => {
    repo.findById.mockResolvedValue({ id: 'lm-1' });
    await service.remove('lm-1');
    expect(repo.delete).toHaveBeenCalledWith('lm-1');
  });
});

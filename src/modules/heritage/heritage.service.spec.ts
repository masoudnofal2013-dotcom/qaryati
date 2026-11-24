import { NotFoundException } from '@nestjs/common';
import { HeritageType, VerificationStatus } from '../../generated/prisma/client';
import { HeritageService } from './heritage.service';

describe('HeritageService', () => {
  const villageId = '11111111-1111-1111-1111-111111111111';
  let repo: Record<string, jest.Mock>;
  let service: HeritageService;

  beforeEach(() => {
    repo = {
      villageExists: jest.fn().mockResolvedValue(true),
      findMany: jest.fn().mockResolvedValue([[], 0]),
      findById: jest.fn(),
      create: jest.fn().mockImplementation(async (data) => ({ id: 'x-1', ...data })),
      update: jest.fn().mockImplementation(async (id, data) => ({ id, ...data })),
      delete: jest.fn().mockResolvedValue({}),
    };
    service = new HeritageService(repo as any);
  });

  const dto = { name: 'المسخّن', type: HeritageType.FOOD };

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

  it('updates an existing item', async () => {
    repo.findById.mockResolvedValue({ id: 'x-1' });
    await service.update('x-1', { description: 'new' });
    expect(repo.update).toHaveBeenCalledWith('x-1', { description: 'new' });
  });

  it('returns 404 when updating an unknown item', async () => {
    repo.findById.mockResolvedValue(null);
    await expect(service.update('x', { description: 'new' })).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('paginates and filters by status and type', async () => {
    repo.findMany.mockResolvedValue([[{ id: 'a' }], 41]);
    const res = await service.listForVillage(villageId, {
      page: 3, limit: 20, order: 'asc', sortBy: 'name',
      status: VerificationStatus.VERIFIED, type: HeritageType.FOOD,
    });
    expect(repo.findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 40, take: 20,
      where: { villageId, status: VerificationStatus.VERIFIED, type: HeritageType.FOOD },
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

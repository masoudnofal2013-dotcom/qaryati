import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { SourcesService } from './sources.service';

describe('SourcesService', () => {
  let service: SourcesService;
  const prisma = {
    source: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    $transaction: jest.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
  };

  const source = { id: 'a1b2c3d4-0000-4000-8000-000000000001', title: 'Census 2017' };

  beforeEach(async () => {
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [SourcesService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(SourcesService);
  });

  it('returns paginated results with metadata', async () => {
    prisma.source.findMany.mockResolvedValue([source]);
    prisma.source.count.mockResolvedValue(45);

    const result = await service.findAll({ page: 2, limit: 20, sortBy: 'createdAt', order: 'desc' });

    expect(prisma.source.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 20, take: 20 }),
    );
    expect(result.meta).toEqual({ page: 2, limit: 20, total: 45, totalPages: 3 });
  });

  it('throws NotFoundException when the source does not exist', async () => {
    prisma.source.findUnique.mockResolvedValue(null);
    await expect(service.findOne(source.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses to delete a source that is still referenced', async () => {
    prisma.source.findUnique.mockResolvedValue(source);
    prisma.source.delete.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('FK violation', {
        code: 'P2003',
        clientVersion: 'test',
      }),
    );
    await expect(service.remove(source.id)).rejects.toBeInstanceOf(ConflictException);
  });
});

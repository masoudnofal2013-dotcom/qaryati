import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { Test } from '@nestjs/testing';

import {
  Prisma,
  AuditAction,
  SourceType,
  VerificationStatus,
} from '../../generated/prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { SourcesService } from './sources.service';

describe('SourcesService', () => {
  let service: SourcesService;

  const actorId = 'a1b2c3d4-0000-4000-8000-000000000002';

  const tx = {
    source: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
      findFirst: jest.fn(),
    },
  };

  const prisma = {
    ...tx,
    $transaction: jest.fn(),
  };

  const source = {
    id: 'a1b2c3d4-0000-4000-8000-000000000001',
    title: 'Census 2017',
    type: SourceType.BOOK,
    status: VerificationStatus.PENDING,
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    prisma.$transaction.mockImplementation(async (input) => {
      if (typeof input === 'function') {
        return input(tx);
      }

      return Promise.all(input);
    });

    prisma.auditLog.create.mockResolvedValue({});

    const moduleRef = await Test.createTestingModule({
      providers: [
        SourcesService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = moduleRef.get(SourcesService);
  });

  // 1. Original pagination test

  it('returns paginated results with metadata', async () => {
    prisma.source.findMany.mockResolvedValue([source]);
    prisma.source.count.mockResolvedValue(45);

    const result = await service.findAll({
      page: 2,
      limit: 20,
      sortBy: 'createdAt',
      order: 'desc',
    });

    expect(prisma.source.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skip: 20,
        take: 20,
      }),
    );

    expect(result.meta).toEqual({
      page: 2,
      limit: 20,
      total: 45,
      totalPages: 3,
    });
  });

  // 2. Original not-found test

  it('throws NotFoundException when the source does not exist', async () => {
    prisma.source.findUnique.mockResolvedValue(null);

    await expect(service.findOne(source.id)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  // 3. Original foreign-key protection test

  it('refuses to delete a source that is still referenced', async () => {
    prisma.source.findUnique.mockResolvedValue(source);

    prisma.source.delete.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('FK violation', {
        code: 'P2003',
        clientVersion: 'test',
      }),
    );

    await expect(service.remove(source.id, actorId)).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  // 4. Create source + audit

  it('creates a pending source and records an audit log', async () => {
    prisma.source.create.mockResolvedValue(source);

    const result = await service.create(
      {
        title: source.title,
        type: SourceType.BOOK,
      },
      actorId,
    );

    expect(result.status).toBe(VerificationStatus.PENDING);

    expect(prisma.source.create).toHaveBeenCalledWith({
      data: {
        title: source.title,
        type: SourceType.BOOK,
        status: VerificationStatus.PENDING,
      },
    });

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId,
        action: AuditAction.CREATE,
        entityType: 'Source',
        entityId: source.id,
        after: source,
      }),
    });
  });

  // 5. Public reading protection

  it('hides pending sources from public readers', async () => {
    prisma.source.findUnique.mockResolvedValue(source);

    await expect(service.findOne(source.id, true)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  // 6. Update source + audit

  it('returns an updated source to pending and records changes', async () => {
    const before = {
      ...source,
      status: VerificationStatus.VERIFIED,
    };

    const after = {
      ...source,
      title: 'Updated Census',
    };

    prisma.source.findUnique.mockResolvedValue(before);
    prisma.source.update.mockResolvedValue(after);

    const result = await service.update(
      source.id,
      { title: after.title },
      actorId,
    );

    expect(result).toEqual(after);

    expect(prisma.source.update).toHaveBeenCalledWith({
      where: { id: source.id },
      data: {
        title: after.title,
        status: VerificationStatus.PENDING,
      },
    });

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId,
        action: AuditAction.UPDATE,
        before,
        after,
      }),
    });
  });

  // 7. Verify source

  it('verifies a pending source and records an audit log', async () => {
    const verified = {
      ...source,
      status: VerificationStatus.VERIFIED,
    };

    prisma.source.findUnique.mockResolvedValue(source);
    prisma.source.updateMany.mockResolvedValue({
      count: 1,
    });

    prisma.source.findUniqueOrThrow.mockResolvedValue(verified);

    const result = await service.verify(
      source.id,
      actorId,
      'Checked successfully',
    );

    expect(result.status).toBe(VerificationStatus.VERIFIED);

    expect(prisma.source.updateMany).toHaveBeenCalledWith({
      where: {
        id: source.id,
        status: VerificationStatus.PENDING,
      },
      data: {
        status: VerificationStatus.VERIFIED,
      },
    });

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId,
        action: AuditAction.VERIFY,
        entityId: source.id,
        before: source,
        after: {
          ...verified,
          reviewNote: 'Checked successfully',
        },
      }),
    });
  });

  // 8. Reject source

  it('rejects a pending source with a review note', async () => {
    const rejected = {
      ...source,
      status: VerificationStatus.REJECTED,
    };

    prisma.source.findUnique.mockResolvedValue(source);
    prisma.source.updateMany.mockResolvedValue({
      count: 1,
    });

    prisma.source.findUniqueOrThrow.mockResolvedValue(rejected);

    const result = await service.reject(
      source.id,
      actorId,
      'Invalid reference',
    );

    expect(result.status).toBe(VerificationStatus.REJECTED);

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId,
        action: AuditAction.REJECT,
        after: {
          ...rejected,
          reviewNote: 'Invalid reference',
        },
      }),
    });
  });

  // 9. Prevent repeated review

  it('refuses to review an already reviewed source', async () => {
    prisma.source.findUnique.mockResolvedValue({
      ...source,
      status: VerificationStatus.VERIFIED,
    });

    prisma.source.updateMany.mockResolvedValue({
      count: 0,
    });

    await expect(service.verify(source.id, actorId)).rejects.toBeInstanceOf(
      ConflictException,
    );

    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  // 10. Delete source + audit

  it('deletes an unreferenced source and records an audit log', async () => {
    prisma.source.findUnique.mockResolvedValue(source);
    prisma.source.delete.mockResolvedValue(source);

    await service.remove(source.id, actorId);

    expect(prisma.source.delete).toHaveBeenCalledWith({
      where: { id: source.id },
    });

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId,
        action: AuditAction.DELETE,
        entityType: 'Source',
        entityId: source.id,
        before: source,
      }),
    });
  });
  // Four-eyes and stale-review protection

  it('does not let the creator or last editor of a source review it', async () => {
    prisma.source.findUnique.mockResolvedValue(source);
    prisma.auditLog.findFirst.mockResolvedValue({ id: 'audit-create' });

    await expect(service.verify(source.id, actorId)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.source.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a review when the source changed after the reviewer loaded it', async () => {
    const loadedAt = '2026-11-26T10:00:00.000Z';
    prisma.source.findUnique.mockResolvedValue(source); // still PENDING
    prisma.source.updateMany.mockResolvedValue({ count: 0 });

    await expect(service.reject(source.id, actorId, 'Unreliable', loadedAt)).rejects.toThrow(
      /changed after you loaded it/,
    );
    expect(prisma.source.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: source.id, status: VerificationStatus.PENDING, updatedAt: new Date(loadedAt) },
      }),
    );
  });
});

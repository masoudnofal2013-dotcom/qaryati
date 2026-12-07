import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuditAction, VerificationStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { HistoryService } from './history.service';

const VILLAGE_ID = '11111111-1111-4111-8111-111111111111';
const SOURCE_ID = '22222222-2222-4222-8222-222222222222';
const EVENT_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '44444444-4444-4444-8444-444444444444';
const EDITOR_ID = '55555555-5555-4555-8555-555555555555';

describe('HistoryService', () => {
  let service: HistoryService;

  const prisma = {
    village: { findUnique: jest.fn() },
    source: { findUnique: jest.fn() },
    historicalEvent: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    auditLog: { create: jest.fn(), findFirst: jest.fn() },
    $transaction: jest.fn(),
  };

  const pendingEvent = {
    id: EVENT_ID,
    villageId: VILLAGE_ID,
    sourceId: SOURCE_ID,
    title: 'Founding of the school',
    description: 'The first school opened in the village.',
    year: 1950,
    date: null,
    status: VerificationStatus.PENDING,
  };

  const baseDto = {
    sourceId: SOURCE_ID,
    title: 'Founding of the school',
    description: 'The first school opened in the village.',
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.auditLog.findFirst.mockResolvedValue(null); // reviewer is not the author by default
    // Supports both forms: interactive callback and an array of queries.
    prisma.$transaction.mockImplementation((arg: unknown) =>
      Array.isArray(arg) ? Promise.all(arg) : (arg as (tx: typeof prisma) => unknown)(prisma),
    );
    prisma.village.findUnique.mockResolvedValue({ id: VILLAGE_ID });
    prisma.source.findUnique.mockResolvedValue({ status: VerificationStatus.VERIFIED });

    const moduleRef = await Test.createTestingModule({
      providers: [HistoryService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(HistoryService);
  });

  describe('create', () => {
    it('derives the year from the date and writes an audit entry', async () => {
      prisma.historicalEvent.create.mockResolvedValue(pendingEvent);

      await service.create(VILLAGE_ID, { ...baseDto, date: '1950-09-01' }, USER_ID);

      expect(prisma.historicalEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ year: 1950 }) }),
      );
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: AuditAction.CREATE, actorId: USER_ID }),
      });
    });

    it('rejects a year that does not match the date', async () => {
      await expect(
        service.create(VILLAGE_ID, { ...baseDto, year: 1948, date: '1950-09-01' }, USER_ID),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects an unknown village', async () => {
      prisma.village.findUnique.mockResolvedValue(null);
      await expect(service.create(VILLAGE_ID, baseDto, USER_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('refuses to cite a rejected source', async () => {
      prisma.source.findUnique.mockResolvedValue({ status: VerificationStatus.REJECTED });
      await expect(service.create(VILLAGE_ID, baseDto, USER_ID)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
    });
  });

  describe('resolveDating', () => {
    it('rejects a date in the future', () => {
      const nextYear = new Date().getFullYear() + 1;
      expect(() => service.resolveDating(undefined, `${nextYear}-01-01`)).toThrow(
        BadRequestException,
      );
    });

    it('accepts an undated event', () => {
      expect(service.resolveDating()).toEqual({ year: undefined });
    });
  });

  describe('public visibility', () => {
    it('returns 404 to visitors for a village that is not verified', async () => {
      prisma.village.findUnique.mockResolvedValue(null);

      await expect(
        service.getTimeline(VILLAGE_ID, { status: VerificationStatus.VERIFIED, page: 1, limit: 50 }, true),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.village.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ status: VerificationStatus.VERIFIED }),
        }),
      );
    });

    it('only returns verified events with a verified source and a public village', async () => {
      prisma.historicalEvent.findMany.mockResolvedValue([]);
      prisma.historicalEvent.count.mockResolvedValue(0);

      await service.getTimeline(VILLAGE_ID, { status: VerificationStatus.PENDING, page: 1, limit: 50 }, true);

      expect(prisma.historicalEvent.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: VerificationStatus.VERIFIED,
            source: { is: { status: VerificationStatus.VERIFIED } },
            village: { is: expect.objectContaining({ status: VerificationStatus.VERIFIED }) },
          }),
        }),
      );
    });
  });

  describe('getTimeline', () => {
    it('returns events with pagination metadata', async () => {
      prisma.historicalEvent.findMany.mockResolvedValue([pendingEvent]);
      prisma.historicalEvent.count.mockResolvedValue(1);

      const result = await service.getTimeline(VILLAGE_ID, {
        status: VerificationStatus.VERIFIED,
        page: 1,
        limit: 50,
      });

      expect(result.meta).toEqual({ page: 1, limit: 50, total: 1, totalPages: 1 });
    });
  });

  describe('review', () => {
    it('does not allow editing an event that was already reviewed', async () => {
      prisma.historicalEvent.findUnique.mockResolvedValue({
        ...pendingEvent,
        status: VerificationStatus.VERIFIED,
      });
      await expect(service.update(EVENT_ID, { title: 'x' }, USER_ID)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('does not change the event if it was reviewed while being edited (race)', async () => {
      prisma.historicalEvent.findUnique.mockResolvedValue(pendingEvent);
      prisma.historicalEvent.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.update(EVENT_ID, { title: 'New title' }, EDITOR_ID)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(prisma.historicalEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: EVENT_ID, status: VerificationStatus.PENDING } }),
      );
      expect(prisma.historicalEvent.update).not.toHaveBeenCalled();
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('does not let the author of an event verify it (four-eyes via audit log)', async () => {
      prisma.historicalEvent.findUnique.mockResolvedValue(pendingEvent);
      prisma.auditLog.findFirst.mockResolvedValue({ id: 'audit-create-by-user' });

      await expect(service.verify(EVENT_ID, USER_ID)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.historicalEvent.updateMany).not.toHaveBeenCalled();
    });

    it('refuses a review when the event changed after the reviewer loaded it', async () => {
      const loadedAt = '2026-11-26T10:00:00.000Z';
      prisma.historicalEvent.findUnique.mockResolvedValue(pendingEvent);
      prisma.historicalEvent.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.verify(EVENT_ID, EDITOR_ID, undefined, loadedAt)).rejects.toThrow(
        /changed after you loaded it/,
      );
      expect(prisma.historicalEvent.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: EVENT_ID, status: VerificationStatus.PENDING, updatedAt: new Date(loadedAt) },
        }),
      );
    });

    it('verifies a pending event reviewed by someone else and audits it', async () => {
      prisma.historicalEvent.findUnique.mockResolvedValue(pendingEvent);
      prisma.historicalEvent.updateMany.mockResolvedValue({ count: 1 });
      prisma.historicalEvent.findUniqueOrThrow.mockResolvedValue({
        ...pendingEvent,
        status: VerificationStatus.VERIFIED,
      });

      await service.verify(EVENT_ID, EDITOR_ID, 'checked');

      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: AuditAction.VERIFY, actorId: EDITOR_ID }),
      });
    });

    it('returns 409 when the event is no longer pending', async () => {
      prisma.historicalEvent.findUnique.mockResolvedValue(pendingEvent);
      prisma.historicalEvent.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.verify(EVENT_ID, EDITOR_ID)).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });
  });
});

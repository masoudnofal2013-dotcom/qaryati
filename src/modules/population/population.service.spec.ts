import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuditAction, VerificationStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { PopulationService } from './population.service';

const VILLAGE_ID = '11111111-1111-4111-8111-111111111111';
const SOURCE_ID = '22222222-2222-4222-8222-222222222222';
const RECORD_ID = '33333333-3333-4333-8333-333333333333';
const SUBMITTER_ID = '44444444-4444-4444-8444-444444444444';
const EDITOR_ID = '55555555-5555-4555-8555-555555555555';

describe('PopulationService', () => {
  let service: PopulationService;

  const prisma = {
    village: { findUnique: jest.fn() },
    source: { findUnique: jest.fn() },
    populationRecord: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    auditLog: { create: jest.fn(), findFirst: jest.fn() },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  };

  const pendingRecord = {
    id: RECORD_ID,
    villageId: VILLAGE_ID,
    sourceId: SOURCE_ID,
    population: 2500,
    year: 2017,
    status: VerificationStatus.PENDING,
    submittedById: SUBMITTER_ID,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.auditLog.findFirst.mockResolvedValue(null); // reviewer is not the author by default
    // Run the transaction callback against the same mock so tx.* calls are recorded.
    prisma.$transaction.mockImplementation((callback: (tx: typeof prisma) => unknown) =>
      callback(prisma),
    );
    const moduleRef = await Test.createTestingModule({
      providers: [PopulationService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(PopulationService);
  });

  describe('create', () => {
    const dto = { sourceId: SOURCE_ID, population: 2500, year: 2017 };

    it('creates a pending record and writes an audit entry in the same transaction', async () => {
      prisma.village.findUnique.mockResolvedValue({ id: VILLAGE_ID });
      prisma.source.findUnique.mockResolvedValue({ status: VerificationStatus.VERIFIED });
      prisma.populationRecord.create.mockResolvedValue(pendingRecord);

      await service.create(VILLAGE_ID, dto, SUBMITTER_ID);

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: AuditAction.CREATE, actorId: SUBMITTER_ID }),
      });
    });

    it('rejects an unknown village', async () => {
      prisma.village.findUnique.mockResolvedValue(null);
      await expect(service.create(VILLAGE_ID, dto, SUBMITTER_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('refuses to cite a rejected source', async () => {
      prisma.village.findUnique.mockResolvedValue({ id: VILLAGE_ID });
      prisma.source.findUnique.mockResolvedValue({ status: VerificationStatus.REJECTED });
      await expect(service.create(VILLAGE_ID, dto, SUBMITTER_ID)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
    });
  });

  describe('public visibility', () => {
    it('returns 404 to visitors for a village that is not verified', async () => {
      prisma.village.findUnique.mockResolvedValue(null);

      await expect(
        service.getHistory(VILLAGE_ID, { status: VerificationStatus.VERIFIED }, true),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.village.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: VILLAGE_ID, status: VerificationStatus.VERIFIED }),
        }),
      );
      expect(prisma.populationRecord.findMany).not.toHaveBeenCalled();
    });

    it('only returns verified records with a verified source and a public village', async () => {
      prisma.village.findUnique.mockResolvedValue({ id: VILLAGE_ID });
      prisma.populationRecord.findMany.mockResolvedValue([]);

      // Even if a visitor asks for PENDING, the public filter wins.
      await service.getHistory(VILLAGE_ID, { status: VerificationStatus.PENDING }, true);

      expect(prisma.populationRecord.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: VerificationStatus.VERIFIED,
            source: { is: { status: VerificationStatus.VERIFIED } },
            village: { is: expect.objectContaining({ status: VerificationStatus.VERIFIED }) },
          }),
        }),
      );
    });

    it('hides a single record from visitors unless it is public', async () => {
      prisma.populationRecord.findUnique.mockResolvedValue(null);

      await expect(service.findOne(RECORD_ID, true)).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.populationRecord.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: RECORD_ID,
            status: VerificationStatus.VERIFIED,
            source: { is: { status: VerificationStatus.VERIFIED } },
          }),
        }),
      );
    });

    it('lets editors filter the review queue by status', async () => {
      prisma.village.findUnique.mockResolvedValue({ id: VILLAGE_ID });
      prisma.populationRecord.findMany.mockResolvedValue([]);

      await service.getHistory(VILLAGE_ID, { status: VerificationStatus.PENDING }, false);

      const where = prisma.populationRecord.findMany.mock.calls[0][0].where;
      expect(where.status).toBe(VerificationStatus.PENDING);
      expect(where.source).toBeUndefined();
    });
  });

  describe('populationByGovernorate (raw SQL)', () => {
    it('reports conflicts and a min/max range instead of picking one value silently', async () => {
      prisma.$queryRaw.mockResolvedValue([]);

      await service.populationByGovernorate();

      const sql = (prisma.$queryRaw.mock.calls[0][0] as string[]).join('?');
      expect(sql).toContain('"villagesWithConflict"');
      expect(sql).toContain('"totalPopulationMin"');
      expect(sql).toContain('"totalPopulationMax"');
      // Only public data is counted.
      expect(sql).toMatch(/pr\."status" = 'VERIFIED'/);
      expect(sql).toMatch(/s\."status" = 'VERIFIED'/);
      expect(sql).toMatch(/v\."status" = 'VERIFIED'/);
    });
  });

  describe('getHistory', () => {
    it('groups records by year and flags years where sources disagree', async () => {
      prisma.village.findUnique.mockResolvedValue({ id: VILLAGE_ID });
      prisma.populationRecord.findMany.mockResolvedValue([
        { ...pendingRecord, id: 'a', year: 2007, population: 2000 },
        { ...pendingRecord, id: 'b', year: 2017, population: 2500 },
        { ...pendingRecord, id: 'c', year: 2017, population: 2700 },
      ]);

      const result = await service.getHistory(VILLAGE_ID, { status: VerificationStatus.VERIFIED });

      expect(result.years).toHaveLength(2);
      expect(result.years[0]).toMatchObject({ year: 2007, hasConflict: false });
      expect(result.years[1]).toMatchObject({ year: 2017, hasConflict: true });
      expect(result.years[1].records).toHaveLength(2);
    });
  });

  describe('update', () => {
    it('does not change the record if it was reviewed while being edited (race)', async () => {
      // Read sees PENDING, but a reviewer commits first: the conditional write updates 0 rows.
      prisma.populationRecord.findUnique.mockResolvedValue(pendingRecord);
      prisma.populationRecord.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.update(RECORD_ID, { population: 2600 }, EDITOR_ID)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(prisma.populationRecord.updateMany).toHaveBeenCalledWith({
        where: { id: RECORD_ID, status: VerificationStatus.PENDING },
        data: { population: 2600 },
      });
      expect(prisma.populationRecord.update).not.toHaveBeenCalled();
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('updates a pending record and audits before/after', async () => {
      prisma.populationRecord.findUnique.mockResolvedValue(pendingRecord);
      prisma.populationRecord.updateMany.mockResolvedValue({ count: 1 });
      prisma.populationRecord.findUniqueOrThrow.mockResolvedValue({ ...pendingRecord, population: 2600 });

      const result = await service.update(RECORD_ID, { population: 2600 }, EDITOR_ID);

      expect(result.population).toBe(2600);
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: AuditAction.UPDATE, actorId: EDITOR_ID }),
      });
    });

    it('does not allow editing a record that was already reviewed', async () => {
      prisma.populationRecord.findUnique.mockResolvedValue({
        ...pendingRecord,
        status: VerificationStatus.VERIFIED,
      });
      await expect(service.update(RECORD_ID, { population: 1 }, SUBMITTER_ID)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('review', () => {
    it('verifies a pending record and audits the decision', async () => {
      prisma.populationRecord.findUnique.mockResolvedValue(pendingRecord);
      prisma.populationRecord.updateMany.mockResolvedValue({ count: 1 });
      prisma.populationRecord.findUniqueOrThrow.mockResolvedValue({
        ...pendingRecord,
        status: VerificationStatus.VERIFIED,
      });

      const result = await service.verify(RECORD_ID, EDITOR_ID);

      expect(result.status).toBe(VerificationStatus.VERIFIED);
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: AuditAction.VERIFY, actorId: EDITOR_ID }),
      });
    });

    it('does not let users review their own submission', async () => {
      prisma.populationRecord.findUnique.mockResolvedValue(pendingRecord);
      await expect(service.verify(RECORD_ID, SUBMITTER_ID)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('does not let an editor approve a record they edited (audit-based four-eyes)', async () => {
      prisma.populationRecord.findUnique.mockResolvedValue(pendingRecord);
      prisma.auditLog.findFirst.mockResolvedValue({ id: 'audit-update-by-editor' });

      await expect(service.verify(RECORD_ID, EDITOR_ID)).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.auditLog.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ entityType: 'PopulationRecord', actorId: EDITOR_ID }),
        }),
      );
      expect(prisma.populationRecord.updateMany).not.toHaveBeenCalled();
    });

    it('refuses a review when the record changed after the reviewer loaded it', async () => {
      const loadedAt = '2026-11-26T10:00:00.000Z';
      prisma.populationRecord.findUnique.mockResolvedValue(pendingRecord); // still pending
      prisma.populationRecord.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.verify(RECORD_ID, EDITOR_ID, undefined, loadedAt),
      ).rejects.toThrow(/changed after you loaded it/);
      expect(prisma.populationRecord.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: RECORD_ID, status: VerificationStatus.PENDING, updatedAt: new Date(loadedAt) },
        }),
      );
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });

    it('returns 409 when the record is no longer pending', async () => {
      prisma.populationRecord.findUnique.mockResolvedValue(pendingRecord);
      prisma.populationRecord.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.reject(RECORD_ID, EDITOR_ID, 'Wrong year')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(prisma.auditLog.create).not.toHaveBeenCalled();
    });
  });
});

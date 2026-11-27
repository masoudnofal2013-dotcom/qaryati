import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  PUBLIC_NEARBY_WHERE,
  PUBLIC_VILLAGE_WHERE,
} from '../../common/public-content-filters';
import { PrismaService } from '../../database/prisma.service';
import { AuditAction, VerificationStatus } from '../../generated/prisma/client';
import { distanceKm } from './distance';
import { NearbyPlacesService } from './nearby-places.service';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

describe('NearbyPlacesService', () => {
  let service: NearbyPlacesService;

  const prisma = {
    village: { findUnique: jest.fn() },
    nearbyPlace: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
    auditLog: { create: jest.fn(), findFirst: jest.fn() },
    $transaction: jest.fn(),
  };

  const villageA = { id: A, nameAr: 'بيتين', nameEn: 'Beitin', latitude: 31.927, longitude: 35.24 };
  const villageB = { id: B, nameAr: 'دير دبوان', nameEn: 'Deir Dibwan', latitude: 31.912, longitude: 35.268 };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation((cb: (tx: typeof prisma) => unknown) => cb(prisma));
    prisma.village.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
      Promise.resolve(where.id === A ? villageA : where.id === B ? villageB : null),
    );
    prisma.nearbyPlace.create.mockImplementation(({ data }: { data: unknown }) =>
      Promise.resolve({ id: 'new', ...(data as object) }),
    );

    const moduleRef = await Test.createTestingModule({
      providers: [NearbyPlacesService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = moduleRef.get(NearbyPlacesService);
  });

  it('calculates the distance and copies the name from the related village', async () => {
    prisma.nearbyPlace.findFirst.mockResolvedValue(null);

    const place = await service.add(A, { relatedVillageId: B }, USER_ID);

    expect(place).toMatchObject({ nameAr: 'دير دبوان', distanceKm: distanceKm(villageA, villageB) });
    expect(prisma.auditLog.create).toHaveBeenCalled();
  });

  it('rejects a village being nearby to itself', async () => {
    await expect(service.add(A, { relatedVillageId: A }, USER_ID)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects the same related village twice', async () => {
    prisma.nearbyPlace.findFirst.mockResolvedValue({ id: 'existing' });
    await expect(service.add(A, { relatedVillageId: B }, USER_ID)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('requires a name for places that are not villages in the system', async () => {
    await expect(service.add(A, { type: 'CITY' }, USER_ID)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  describe('list', () => {
    it('returns 404 to a visitor when the village is not public', async () => {
      prisma.village.findUnique.mockResolvedValueOnce(null);

      await expect(service.list(A, true)).rejects.toBeInstanceOf(NotFoundException);

      expect(prisma.village.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: A, ...PUBLIC_VILLAGE_WHERE } }),
      );
      expect(prisma.nearbyPlace.findMany).not.toHaveBeenCalled();
    });

    it('a visitor only gets verified places that point to public villages', async () => {
      prisma.nearbyPlace.findMany.mockResolvedValue([]);

      await service.list(A, true);

      expect(prisma.nearbyPlace.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ villageId: A, ...PUBLIC_NEARBY_WHERE }),
        }),
      );
    });
  });

  describe('review', () => {
    const PLACE_ID = '44444444-4444-4444-8444-444444444444';

    beforeEach(() => {
      prisma.auditLog.findFirst.mockResolvedValue(null);
    });

    it('verifies a pending place of this village and audits it', async () => {
      prisma.nearbyPlace.findFirst.mockResolvedValue({ id: PLACE_ID, status: 'PENDING' });
      prisma.nearbyPlace.updateMany.mockResolvedValue({ count: 1 });
      prisma.nearbyPlace.findUniqueOrThrow.mockResolvedValue({ id: PLACE_ID, status: 'VERIFIED' });

      await service.review(A, PLACE_ID, VerificationStatus.VERIFIED, USER_ID, {});

      expect(prisma.nearbyPlace.updateMany).toHaveBeenCalledWith({
        where: { id: PLACE_ID, villageId: A, status: VerificationStatus.PENDING },
        data: { status: VerificationStatus.VERIFIED },
      });
      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: AuditAction.VERIFY,
          entityType: 'NearbyPlace',
          entityId: PLACE_ID,
        }),
      });
    });

    it('returns 404 for a place that belongs to another village', async () => {
      prisma.nearbyPlace.findFirst.mockResolvedValue(null);

      await expect(
        service.review(B, PLACE_ID, VerificationStatus.REJECTED, USER_ID, { note: 'x' }),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(prisma.nearbyPlace.findFirst).toHaveBeenCalledWith({
        where: { id: PLACE_ID, villageId: B },
      });
      expect(prisma.nearbyPlace.updateMany).not.toHaveBeenCalled();
    });

    it('the person who added the place cannot verify it', async () => {
      prisma.nearbyPlace.findFirst.mockResolvedValue({ id: PLACE_ID, status: 'PENDING' });
      prisma.auditLog.findFirst.mockResolvedValue({ id: 'create-entry' });

      await expect(
        service.review(A, PLACE_ID, VerificationStatus.VERIFIED, USER_ID, {}),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.nearbyPlace.updateMany).not.toHaveBeenCalled();
    });
  });
});

describe('distanceKm', () => {
  it('returns about 111 km for one degree of latitude', () => {
    expect(distanceKm({ latitude: 31, longitude: 35 }, { latitude: 32, longitude: 35 })).toBeCloseTo(111.2, 0);
  });
});

import { BadRequestException, ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../../database/prisma.service';
import { distanceKm } from './distance';
import { NearbyPlacesService } from './nearby-places.service';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';

describe('NearbyPlacesService', () => {
  let service: NearbyPlacesService;

  const prisma = {
    village: { findUnique: jest.fn() },
    nearbyPlace: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), delete: jest.fn() },
    auditLog: { create: jest.fn() },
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
});

describe('distanceKm', () => {
  it('returns about 111 km for one degree of latitude', () => {
    expect(distanceKm({ latitude: 31, longitude: 35 }, { latitude: 32, longitude: 35 })).toBeCloseTo(111.2, 0);
  });
});

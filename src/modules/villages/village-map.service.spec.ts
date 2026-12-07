import { text } from 'node:stream/consumers';

import { PrismaService } from '../../database/prisma.service';
import { VerificationStatus } from '../../generated/prisma/client';
import { MAP_BATCH_SIZE, VillageMapService } from './village-map.service';

const village = (i: number) => ({
  id: `id-${String(i).padStart(6, '0')}`,
  nameAr: `قرية "${i}"`,
  nameEn: null,
  latitude: 32,
  longitude: 35,
  elevationMeters: null,
  status: VerificationStatus.VERIFIED,
  governorate: { id: 'g', nameAr: 'نابلس', nameEn: 'Nablus' },
});

describe('VillageMapService', () => {
  const prisma = { village: { findMany: jest.fn() } };
  const service = new VillageMapService(prisma as unknown as PrismaService);

  /** Serves `total` villages through keyset pagination, like the database. */
  const database = (total: number) => {
    const all = Array.from({ length: total }, (_, i) => village(i));
    prisma.village.findMany.mockImplementation(async ({ where, take }) =>
      all.filter((v) => !where.id || v.id > where.id.gt).slice(0, take),
    );
  };

  beforeEach(() => jest.resetAllMocks());

  const read = async (verifiedOnly = true, query = {}) =>
    JSON.parse(await text(await service.openFeatureCollection(query, verifiedOnly)));

  it.each([0, 1, MAP_BATCH_SIZE, MAP_BATCH_SIZE + 1, MAP_BATCH_SIZE * 3])(
    'writes valid GeoJSON with each of %i villages exactly once',
    async (total) => {
      database(total);

      const body = await read();

      expect(body.type).toBe('FeatureCollection');
      expect(body.features).toHaveLength(total);
      expect(new Set(body.features.map((f: { id: string }) => f.id)).size).toBe(total);
    },
  );

  it('puts longitude first and keeps the id out of the properties', async () => {
    database(1);

    const [feature] = (await read()).features;

    expect(feature).toEqual({
      type: 'Feature',
      id: 'id-000000',
      geometry: { type: 'Point', coordinates: [35, 32] },
      properties: {
        nameAr: 'قرية "0"', nameEn: null, elevationMeters: null, status: 'VERIFIED',
        governorate: { id: 'g', nameAr: 'نابلس', nameEn: 'Nablus' },
      },
    });
  });

  it('applies the public rule to every batch for visitors, whatever status they ask for', async () => {
    database(MAP_BATCH_SIZE + 1);

    await read(true, { status: VerificationStatus.PENDING });

    expect(prisma.village.findMany).toHaveBeenCalledTimes(2);
    for (const [{ where, take }] of prisma.village.findMany.mock.calls) {
      expect(where.status).toBe(VerificationStatus.VERIFIED);
      expect(where.OR).toBeDefined();
      expect(where.latitude).toEqual({ not: null });
      expect(take).toBe(MAP_BATCH_SIZE);
    }
  });

  it('lets editors filter by status', async () => {
    database(0);

    await read(false, { status: VerificationStatus.PENDING });

    expect(prisma.village.findMany.mock.calls[0][0].where.status).toBe(VerificationStatus.PENDING);
  });

  it('fails before the response starts when the first batch cannot be read', async () => {
    prisma.village.findMany.mockRejectedValue(new Error('database down'));

    await expect(service.openFeatureCollection({}, true)).rejects.toThrow('database down');
  });

  it('breaks the stream, never closing the JSON, when a later batch fails', async () => {
    prisma.village.findMany
      .mockResolvedValueOnce(Array.from({ length: MAP_BATCH_SIZE }, (_, i) => village(i)))
      .mockRejectedValue(new Error('connection lost'));

    await expect(text(await service.openFeatureCollection({}, true))).rejects.toThrow('connection lost');
  });

  it('reads the next batch only when the reader is ready for it', async () => {
    database(MAP_BATCH_SIZE * 20);

    const stream = await service.openFeatureCollection({}, true);
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(prisma.village.findMany.mock.calls.length).toBeLessThan(5);
    stream.destroy();
  });
});

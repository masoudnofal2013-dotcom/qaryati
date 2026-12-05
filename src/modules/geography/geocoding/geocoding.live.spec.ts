import { ServiceUnavailableException } from '@nestjs/common';
import Redis from 'ioredis';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { PrismaService } from '../../../database/prisma.service';
import { AuditAction, VerificationStatus } from '../../../generated/prisma/client';
import { VillagesService } from '../../villages/villages.service';
import { GeocodingService } from './geocoding.service';
import { GeocodingCache } from './geocoding.types';
import { NominatimGeocodingProvider } from './nominatim.provider';
import { RedisGeocodingCache } from './redis-geocoding.cache';

/**
 * Live checks against the real Nominatim API and a real Redis.
 * Skipped by default so the normal test run never depends on the internet.
 *
 *   npm run test:geocoding:live
 *
 * Needs internet access and Redis on REDIS_URL. When REDIS_URL is not set, the tests use
 * redis://localhost:6379/1, the logical database reserved for tests (`docker compose up -d redis`).
 */
const live = process.env.GEOCODING_LIVE_TEST === '1';
const describeLive = live ? describe : describe.skip;

// Sebastia, Nablus governorate (checked by hand on openstreetmap.org).
const SEBASTIA = { latitude: 32.2758, longitude: 35.1952 };
const UNKNOWN = 'Qaryati-no-such-village-xyz';
const cacheKey = (query: string) => `geocode:v1:${query.trim().toLowerCase()}`;

const VILLAGE_ID = '44444444-4444-4444-8444-444444444444';
const USER_ID = '55555555-5555-4555-8555-555555555555';

const noCache = {
  get: async () => null,
  set: async () => undefined,
} as GeocodingCache;

/** VillagesService with the database mocked, so the real geocoding path can be exercised. */
function villagesServiceWith(geocoding: GeocodingService) {
  const village = {
    id: VILLAGE_ID,
    nameAr: 'سبسطية',
    nameEn: 'Sebastia',
    nameOrigin: null,
    governorateId: '11111111-1111-4111-8111-111111111111',
    localAuthorityId: null,
    elevationMeters: null,
    areaKm2: null,
    locationDescription: null,
    historicalOverview: null,
    historySourceId: null,
    createdAt: new Date('2026-11-26T10:00:00.000Z'),
    updatedAt: new Date('2026-11-26T10:00:00.000Z'),
    latitude: null,
    longitude: null,
    status: VerificationStatus.VERIFIED,
    governorate: { nameAr: 'نابلس', nameEn: 'Nablus' },
  };
  const tx = {
    village: {
      update: jest.fn(async ({ data }: { data: object }) => ({ ...village, ...data })),
    },
    auditLog: { create: jest.fn(async () => ({})) },
  };
  const prisma = {
    village: { findUnique: jest.fn(async () => village) },
    $transaction: jest.fn((run: (client: typeof tx) => unknown) => run(tx)),
  };
  const service = new VillagesService(prisma as unknown as PrismaService, geocoding);
  return { service, tx };
}

describeLive('Geocoding (live: Nominatim + Redis)', () => {
  jest.setTimeout(30000);

  // One provider for the whole suite, so its 1.1 s spacing also applies between tests
  // (Nominatim's usage policy allows at most 1 request per second).
  const nominatim = new NominatimGeocodingProvider();

  afterEach(() => jest.restoreAllMocks());

  describe('Nominatim', () => {
    it.each(['Sebastia', 'سبسطية'])('finds Sebastia by the name %p', async (query) => {
      const result = await nominatim.geocode(query);

      expect(result).not.toBeNull();
      expect(result!.latitude).toBeCloseTo(SEBASTIA.latitude, 1);
      expect(result!.longitude).toBeCloseTo(SEBASTIA.longitude, 1);
      expect(result!.provider).toBe('nominatim');
    });

    it('returns null for a name that does not exist', async () => {
      await expect(nominatim.geocode(UNKNOWN)).resolves.toBeNull();
    });
  });

  describe('POST /villages/:id/geocode path (VillagesService with the database mocked)', () => {
    it('finds Sebastia with the query forms the endpoint uses and saves it as PENDING with an audit entry', async () => {
      const providerCall = jest.spyOn(nominatim, 'geocode');
      const { service, tx } = villagesServiceWith(new GeocodingService(nominatim, noCache));

      const result = await service.geocode(VILLAGE_ID, false, USER_ID);

      expect(result.geocoding.latitude).toBeCloseTo(SEBASTIA.latitude, 1);
      expect(result.geocoding.longitude).toBeCloseTo(SEBASTIA.longitude, 1);
      expect(result.village.status).toBe(VerificationStatus.PENDING);
      expect(tx.village.update).toHaveBeenCalledTimes(1);
      expect(tx.village.update).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: VILLAGE_ID, updatedAt: new Date('2026-11-26T10:00:00.000Z') },
        data: expect.objectContaining({ updatedAt: expect.any(Date) }),
      }));
      expect(result.village.updatedAt.getTime()).toBeGreaterThan(
        new Date('2026-11-26T10:00:00.000Z').getTime(),
      );
      expect(tx.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: AuditAction.UPDATE,
          entityType: 'Village',
          before: expect.objectContaining({ nameAr: 'سبسطية', latitude: null }),
          after: expect.objectContaining({
            nameAr: 'سبسطية',
            latitude: result.geocoding.latitude,
            longitude: result.geocoding.longitude,
            status: VerificationStatus.PENDING,
            geocodedFrom: result.geocoding.displayName,
          }),
        }),
      });
      // Printed so the result can be checked by hand and quoted in the docs.
      console.log(
        `queries sent: ${providerCall.mock.calls.map(([q]) => `"${q}"`).join(', ')} -> ` +
          `${result.geocoding.latitude}, ${result.geocoding.longitude} (${result.geocoding.displayName})`,
      );
    });
  });

  describe('a provider that never answers (real HTTP to a local server)', () => {
    let server: Server;
    let attempts = 0;
    const savedEnv = {
      NOMINATIM_BASE_URL: process.env.NOMINATIM_BASE_URL,
      GEOCODING_TIMEOUT_MS: process.env.GEOCODING_TIMEOUT_MS,
    };

    beforeAll(async () => {
      server = createServer(() => {
        attempts++; // never respond: the client must give up on its own
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      process.env.NOMINATIM_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      process.env.GEOCODING_TIMEOUT_MS = '500';
    });

    afterAll(async () => {
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    });

    it('is aborted by the timeout, tried 3 times, and the endpoint answers 503 without changing the village', async () => {
      const hanging = new NominatimGeocodingProvider(); // reads the env above
      const { service, tx } = villagesServiceWith(new GeocodingService(hanging, noCache));

      const started = Date.now();
      await expect(service.geocode(VILLAGE_ID, false, USER_ID)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      const elapsedMs = Date.now() - started;

      expect(attempts).toBe(3);
      // 3 x 0.5 s timeout + 0.5 s and 1 s backoff, well below a hanging request.
      expect(elapsedMs).toBeLessThan(6000);
      expect(tx.village.update).not.toHaveBeenCalled();
      expect(tx.auditLog.create).not.toHaveBeenCalled();
      console.log(`hanging provider: ${attempts} attempts, 503 after ${elapsedMs} ms`);
    });
  });

  describe('with Redis', () => {
    // Tests use logical database 1, like the e2e tests (see .env.test.example).
    process.env.REDIS_URL ??= 'redis://localhost:6379/1';
    let admin: Redis;
    let cache: RedisGeocodingCache;

    beforeAll(async () => {
      admin = new Redis(process.env.REDIS_URL!, { lazyConnect: true, maxRetriesPerRequest: 1 });
      await admin.connect();
      // Start from an empty cache for the queries used here.
      await admin.del(cacheKey('Sebastia'), cacheKey(UNKNOWN));
      cache = new RedisGeocodingCache(); // reads the same REDIS_URL
    });

    afterAll(async () => {
      await cache?.onModuleDestroy();
      admin?.disconnect();
    });

    it('the second lookup is served from Redis without calling Nominatim (cached 7 days)', async () => {
      const providerCall = jest.spyOn(nominatim, 'geocode');
      const service = new GeocodingService(nominatim, cache);

      const t1 = Date.now();
      const first = await service.geocode('Sebastia');
      const firstMs = Date.now() - t1;

      const t2 = Date.now();
      const second = await service.geocode('  SEBASTIA ');
      const secondMs = Date.now() - t2;

      expect(second).toEqual(first);
      expect(providerCall).toHaveBeenCalledTimes(1);
      expect(await admin.ttl(cacheKey('Sebastia'))).toBeGreaterThan(6 * 24 * 60 * 60);
      // Printed so the numbers can be copied into the docs / performance report.
      console.log(`geocode "Sebastia": provider ${firstMs} ms, Redis cache ${secondMs} ms`);
    });

    it('"not found" is cached for 1 day, so an unknown name reaches Nominatim only once', async () => {
      const providerCall = jest.spyOn(nominatim, 'geocode');
      const service = new GeocodingService(nominatim, cache);

      await expect(service.geocode(UNKNOWN)).resolves.toBeNull();
      await expect(service.geocode(UNKNOWN)).resolves.toBeNull();

      expect(providerCall).toHaveBeenCalledTimes(1);
      const ttl = await admin.ttl(cacheKey(UNKNOWN));
      expect(ttl).toBeGreaterThan(23 * 60 * 60);
      expect(ttl).toBeLessThanOrEqual(24 * 60 * 60);
    });
  });
});

import Redis from 'ioredis';
import { GeocodingService } from './geocoding.service';
import { NominatimGeocodingProvider } from './nominatim.provider';
import { RedisGeocodingCache } from './redis-geocoding.cache';

/**
 * Live checks against the real Nominatim API and a real Redis.
 * Skipped by default so the normal test run never depends on the internet.
 *
 *   PowerShell:  $env:GEOCODING_LIVE_TEST = "1"; npm test -- geocoding.live
 *   (Redis part: start Redis first, e.g. `docker compose up -d redis`, and set REDIS_URL if not localhost)
 */
const live = process.env.GEOCODING_LIVE_TEST === '1';
const describeLive = live ? describe : describe.skip;

// Sebastia, Nablus governorate (checked by hand on openstreetmap.org).
const SEBASTIA = { latitude: 32.2758, longitude: 35.1952 };
const QUERY = 'Sebastia';
const CACHE_KEY = `geocode:v1:${QUERY.toLowerCase()}`;

describeLive('Geocoding (live: Nominatim + Redis)', () => {
  jest.setTimeout(20000);

  it('Nominatim finds Sebastia at the expected coordinates', async () => {
    const result = await new NominatimGeocodingProvider().geocode(QUERY);

    expect(result).not.toBeNull();
    expect(result!.latitude).toBeCloseTo(SEBASTIA.latitude, 1);
    expect(result!.longitude).toBeCloseTo(SEBASTIA.longitude, 1);
  });

  it('Nominatim returns null for a name that does not exist', async () => {
    await expect(
      new NominatimGeocodingProvider().geocode('Qaryati-no-such-village-xyz'),
    ).resolves.toBeNull();
  });

  describe('with Redis', () => {
    const redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
    let admin: Redis;
    let cache: RedisGeocodingCache;

    beforeAll(async () => {
      admin = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
      await admin.connect();
      await admin.del(CACHE_KEY); // start from an empty cache for this query
      cache = new RedisGeocodingCache();
    });

    afterAll(async () => {
      await cache?.onModuleDestroy();
      admin?.disconnect();
    });

    it('the second lookup is served from Redis without calling Nominatim', async () => {
      const provider = new NominatimGeocodingProvider();
      const providerCall = jest.spyOn(provider, 'geocode');
      const service = new GeocodingService(provider, cache);

      const t1 = Date.now();
      const first = await service.geocode(QUERY);
      const firstMs = Date.now() - t1;

      const t2 = Date.now();
      const second = await service.geocode(QUERY);
      const secondMs = Date.now() - t2;

      expect(second).toEqual(first);
      expect(providerCall).toHaveBeenCalledTimes(1);
      expect(await admin.ttl(CACHE_KEY)).toBeGreaterThan(6 * 24 * 60 * 60);
      // Printed so the numbers can be copied into the docs / performance report.
      console.log(`geocode "${QUERY}": provider ${firstMs} ms, Redis cache ${secondMs} ms`);
    });
  });
});

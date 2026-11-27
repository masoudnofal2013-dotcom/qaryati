import { RedisGeocodingCache } from './redis-geocoding.cache';

/** Minimal stand-in for the ioredis client, so the cache logic is tested without a Redis server. */
function fakeRedis() {
  const store = new Map<string, string>();
  const client = {
    status: 'wait' as string,
    connect: jest.fn(async () => {
      await new Promise((resolve) => setImmediate(resolve));
      client.status = 'ready';
    }),
    get: jest.fn(async (key: string) => store.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    disconnect: jest.fn(),
  };
  return client;
}

function cacheWith(client: ReturnType<typeof fakeRedis>) {
  const cache = new RedisGeocodingCache();
  (cache as unknown as { client: unknown }).client = client;
  return cache;
}

describe('RedisGeocodingCache', () => {
  it('stores values with an expiry (EX seconds) and reads them back', async () => {
    const client = fakeRedis();
    const cache = cacheWith(client);

    await cache.set('geocode:v1:sebastia', '{"latitude":32.2758}', 604800);

    expect(client.set).toHaveBeenCalledWith('geocode:v1:sebastia', '{"latitude":32.2758}', 'EX', 604800);
    await expect(cache.get('geocode:v1:sebastia')).resolves.toBe('{"latitude":32.2758}');
    await expect(cache.get('geocode:v1:unknown')).resolves.toBeNull();
  });

  it('connects lazily, only once, even when the first requests arrive together', async () => {
    const client = fakeRedis();
    const cache = cacheWith(client);
    expect(client.connect).not.toHaveBeenCalled();

    await Promise.all([cache.get('a'), cache.get('b'), cache.set('c', '1', 60)]);
    await cache.get('d');

    expect(client.connect).toHaveBeenCalledTimes(1);
    expect(client.get).toHaveBeenCalledTimes(3);
  });

  it('closes the connection when the app shuts down', async () => {
    const client = fakeRedis();
    await cacheWith(client).onModuleDestroy();
    expect(client.disconnect).toHaveBeenCalled();
  });

  describe('with a real ioredis client and no Redis server', () => {
    const originalUrl = process.env.REDIS_URL;
    let cache: RedisGeocodingCache;

    beforeEach(() => {
      // Nothing listens on port 1, so the connection is refused.
      process.env.REDIS_URL = 'redis://127.0.0.1:1';
      cache = new RedisGeocodingCache();
    });

    afterEach(async () => {
      await cache.onModuleDestroy();
      process.env.REDIS_URL = originalUrl;
    });

    it('fails fast instead of hanging, so geocoding can fall back to the provider', async () => {
      const started = Date.now();
      await expect(cache.get('geocode:v1:sebastia')).rejects.toThrow();
      // connectTimeout is 1 s; allow some slack for slow CI machines.
      expect(Date.now() - started).toBeLessThan(3000);
    });
  });
});

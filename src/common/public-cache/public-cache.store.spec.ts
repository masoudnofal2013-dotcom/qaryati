
import { ConfigService } from '@nestjs/config';
import { PublicCacheStore } from './public-cache.store';

/** In-memory stand-in for ioredis implementing the commands the store uses. */
function fakeRedis() {
  const data = new Map<string, string>();
  const client = {
    data,
    failing: false,
    eval: jest.fn(async (_script: string, _n: number, versionKey: string, prefix: string, suffix: string) => {
      if (client.failing) throw new Error('redis down');
      const version = data.get(versionKey) ?? '0';
      return [version, data.get(`${prefix}${version}${suffix}`) ?? null];
    }),
    set: jest.fn(async (key: string, value: string, _ex: string, _ttl: number) => {
      if (client.failing) throw new Error('redis down');
      data.set(key, value);
      return 'OK';
    }),
    multi: jest.fn(() => {
      const keys: string[] = [];
      const tx = {
        incr: (key: string) => {
          keys.push(key);
          return tx;
        },
        exec: async () => {
          if (client.failing) throw new Error('redis down');
          for (const key of keys) data.set(key, String(Number(data.get(key) ?? '0') + 1));
          return [];
        },
      };
      return tx;
    }),
    connect: jest.fn(),
    disconnect: jest.fn(),
    on: jest.fn(),
  };
  return client;
}

function storeWith(env: Record<string, string> = {}) {
  const store = new PublicCacheStore(
    new ConfigService({
      REDIS_URL: 'redis://localhost:6379/1',
      NODE_ENV: 'development',
      ...env,
    }),
  );
  const client = fakeRedis();
  (store as unknown as { redis: unknown }).redis = client;
  return { store, client };
}

describe('PublicCacheStore', () => {
  it('misses, saves under the current version, then hits', async () => {
    const { store, client } = storeWith({
      PUBLIC_CACHE_ENABLED: 'true',
    });

    const first = await store.lookup('villages', '/api/v1/villages?page=1');
    expect(first).toEqual({ hit: false, version: '0' });

    await store.save('villages', '0', '/api/v1/villages?page=1', '{"data":[]}');
    expect(client.set).toHaveBeenCalledWith(
      'qaryati:public-cache:villages:0:/api/v1/villages?page=1',
      '{"data":[]}',
      'EX',
      60,
    );
    await expect(store.lookup('villages', '/api/v1/villages?page=1')).resolves.toEqual({
      hit: true,
      body: '{"data":[]}',
    });
  });

  it('invalidating a tag hides its old entries without touching other tags', async () => {
    const { store } = storeWith({
      PUBLIC_CACHE_ENABLED: 'true',
    });

    await store.save('villages', '0', '/v', 'old villages');
    await store.save('population', '0', '/p', 'population');

    await store.invalidate(['villages']);

    await expect(store.lookup('villages', '/v')).resolves.toEqual({
      hit: false,
      version: '1',
    });

    await expect(store.lookup('population', '/p')).resolves.toEqual({
      hit: true,
      body: 'population',
    });
  });

  it('a response computed during a write is saved under the old version and never served', async () => {
    const { store } = storeWith({
      PUBLIC_CACHE_ENABLED: 'true',
    });

    // Read the version before the database query.
    const before = await store.lookup('population', '/p');

    // A write commits and increments the version.
    await store.invalidate(['population']);

    await store.save(
      'population',
      (before as { version: string }).version,
      '/p',
      'stale body',
    );

    await expect(store.lookup('population', '/p')).resolves.toEqual({
      hit: false,
      version: '1',
    });
  });

  it('fails open when Redis is down: misses without a version and never throws', async () => {
    const { store, client } = storeWith({
      PUBLIC_CACHE_ENABLED: 'true',
    });

    client.failing = true;

    await expect(store.lookup('sources', '/s')).resolves.toEqual({
      hit: false,
      version: null,
    });

    await expect(
      store.save('sources', '0', '/s', 'x'),
    ).resolves.toBeUndefined();

    await expect(
      store.invalidate(['sources']),
    ).resolves.toBeUndefined();
  });

  it('is off by default in tests and can be configured', () => {
    expect(
      storeWith({ NODE_ENV: 'test' }).store.enabled,
    ).toBe(false);

    expect(
      storeWith({
        NODE_ENV: 'test',
        PUBLIC_CACHE_ENABLED: 'true',
      }).store.enabled,
    ).toBe(true);

    expect(
      storeWith({ PUBLIC_CACHE_ENABLED: 'false' }).store.enabled,
    ).toBe(false);

    expect(
      storeWith({ PUBLIC_CACHE_TTL_SECONDS: '300' }).store.ttlSeconds,
    ).toBe(300);

    expect(
      storeWith({ PUBLIC_CACHE_TTL_SECONDS: 'abc' }).store.ttlSeconds,
    ).toBe(60);
  });

  it('disables public caching by default', () => {
    expect(
      storeWith({ NODE_ENV: 'development' }).store.enabled,
    ).toBe(false);

    expect(
      storeWith({ NODE_ENV: 'production' }).store.enabled,
    ).toBe(false);
  });
});

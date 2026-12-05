// Imported first by public-cache.e2e-spec.ts: turns the public cache on for that test only
// (it is off by default when NODE_ENV=test), on the isolated Redis database /1.
process.env.PUBLIC_CACHE_ENABLED = 'true';

const redisUrl = new URL(process.env.REDIS_URL ?? '');
if (redisUrl.pathname !== '/1') {
  throw new Error('Public cache tests require Redis database /1');
}

export {};

// Enable live geocoding tests using the isolated Redis database.
process.env.REDIS_URL ??= 'redis://localhost:6379/1';

const redisUrl = new URL(process.env.REDIS_URL);

if (redisUrl.protocol !== 'redis:' || redisUrl.pathname !== '/1') {
  throw new Error('Live geocoding tests require Redis database /1');
}

process.env.GEOCODING_LIVE_TEST = '1';
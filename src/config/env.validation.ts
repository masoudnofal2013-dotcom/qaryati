export function validateEnv(config: Record<string, unknown>) {
  const nodeEnv = String(config.NODE_ENV ?? 'development');
  const port = Number(config.PORT ?? 3000);

  if (!['development', 'production', 'test'].includes(nodeEnv)) {
    throw new Error('Invalid NODE_ENV');
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid PORT');
  }

  const databaseUrl = String(config.DATABASE_URL ?? '');
  const redisUrl = String(config.REDIS_URL ?? '');

  if (!databaseUrl.startsWith('postgresql://')) {
    throw new Error('Invalid DATABASE_URL');
  }

  if (!redisUrl.startsWith('redis://')) {
    throw new Error('Invalid REDIS_URL');
  }

  const database = new URL(databaseUrl);
  const redis = new URL(redisUrl);

  if (nodeEnv === 'test') {
    if (database.pathname !== '/qaryati_test') {
      throw new Error('Tests must use qaryati_test database');
    }

    if (redis.pathname !== '/1') {
      throw new Error('Tests must use Redis database 1');
    }
  }

  const jwtSecret = String(config.JWT_SECRET ?? '');

  if (!/^[a-f0-9]{64}$/i.test(jwtSecret)) {
    throw new Error('Invalid JWT_SECRET');
  }

  const publicCacheEnabled = String(config.PUBLIC_CACHE_ENABLED ?? 'false');
  if (!['true', 'false'].includes(publicCacheEnabled)) {
    throw new Error('Invalid PUBLIC_CACHE_ENABLED');
  }

  const publicCacheTtl = Number(config.PUBLIC_CACHE_TTL_SECONDS ?? 60);
  if (!Number.isInteger(publicCacheTtl) || publicCacheTtl < 1 || publicCacheTtl > 3600) {
    throw new Error('Invalid PUBLIC_CACHE_TTL_SECONDS');
  }

  return {
    ...config,
    NODE_ENV: nodeEnv,
    PORT: port,
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    JWT_SECRET: jwtSecret,
    PUBLIC_CACHE_ENABLED: publicCacheEnabled,
    PUBLIC_CACHE_TTL_SECONDS: String(publicCacheTtl),
  };
}

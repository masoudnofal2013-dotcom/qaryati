import { validateEnv } from './env.validation';

const base = {
  NODE_ENV: 'test',
  PORT: '3001',
  DATABASE_URL: 'postgresql://qaryati:test@localhost:5432/qaryati_test?schema=public',
  REDIS_URL: 'redis://localhost:6379/1',
  JWT_SECRET: 'a'.repeat(64),
};

describe('Environment validation', () => {
  it('disables public caching by default and uses a 60-second TTL', () => {
    expect(validateEnv(base)).toMatchObject({
      PUBLIC_CACHE_ENABLED: 'false',
      PUBLIC_CACHE_TTL_SECONDS: '60',
    });
  });

  it('accepts explicit cache opt-in and a valid TTL', () => {
    expect(validateEnv({ ...base, PUBLIC_CACHE_ENABLED: 'true', PUBLIC_CACHE_TTL_SECONDS: '120' }))
      .toMatchObject({ PUBLIC_CACHE_ENABLED: 'true', PUBLIC_CACHE_TTL_SECONDS: '120' });
  });

  it('rejects invalid cache flags', () => {
    expect(() => validateEnv({ ...base, PUBLIC_CACHE_ENABLED: 'yes' }))
      .toThrow('Invalid PUBLIC_CACHE_ENABLED');
  });

  it.each(['0', '3601', '1.5', 'abc', ''])('rejects invalid cache TTL %p', (ttl) => {
    expect(() => validateEnv({ ...base, PUBLIC_CACHE_TTL_SECONDS: ttl }))
      .toThrow('Invalid PUBLIC_CACHE_TTL_SECONDS');
  });

  it('retains database and Redis test isolation checks', () => {
    expect(() => validateEnv({ ...base, DATABASE_URL: 'postgresql://localhost/qaryati' }))
      .toThrow('Tests must use qaryati_test database');
    expect(() => validateEnv({ ...base, REDIS_URL: 'redis://localhost:6379/0' }))
      .toThrow('Tests must use Redis database 1');
  });
});

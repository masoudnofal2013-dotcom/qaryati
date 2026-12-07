import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Redis } from 'ioredis';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { setupApp } from '../src/config/setup-app';

describe('Rate Limiting and CORS (e2e)', () => {
  let app: INestApplication;
  let redis: Redis;

  const base = '/api/v1';

  const authKey = 'qaryati:rate-limit:auth:127.0.0.1';

  const generalKey = 'qaryati:rate-limit:general:127.0.0.1';

  beforeAll(async () => {
    const redisUrl = process.env.REDIS_URL ?? '';

    if (
      process.env.NODE_ENV !== 'test' ||
      new URL(redisUrl).pathname !== '/1'
    ) {
      throw new Error('Rate limit tests require Redis test database /1');
    }

    redis = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
      commandTimeout: 1000,
    });

    await redis.connect();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();

    setupApp(app, {
      enableRateLimit: true,
    });

    await app.listen(0, '127.0.0.1');
  });

  beforeEach(async () => {
    await redis.del(authKey, generalKey);
  });

  afterAll(async () => {
    try {
      if (redis?.status === 'ready') {
        await redis.del(authKey, generalKey);
      }
    } finally {
      redis?.disconnect();

      if (app) {
        await app.close();
      }
    }
  });

  it('limits login and register to 10 requests per minute', async () => {
    for (let i = 0; i < 10; i++) {
      const endpoint = i % 2 === 0 ? 'login' : 'register';

      await request(app.getHttpServer())
        .post(`${base}/auth/${endpoint}`)
        .send({})
        .expect(400);
    }

    const response = await request(app.getHttpServer())
      .post(`${base}/auth/login`)
      .send({})
      .expect(429);

    expect(response.body.code).toBe('TOO_MANY_REQUESTS');

    expect(response.body.requestId).toBe(response.headers['x-request-id']);

    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);

    expect(Number(response.headers['retry-after'])).toBeLessThanOrEqual(60);

    const ttl = await redis.ttl(authKey);

    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60);

    // General requests have a separate counter.
    await request(app.getHttpServer()).get(base).expect(200);
  });

  it('enforces the general API request limit', async () => {
    await redis.set(generalKey, '1200', 'EX', 60);

    const response = await request(app.getHttpServer()).get(base).expect(429);

    expect(response.body.code).toBe('TOO_MANY_REQUESTS');

    expect(response.headers['retry-after']).toBeDefined();
  });

  it('allows requests after the rate limit expires', async () => {
    await redis.set(authKey, '10', 'PX', 1000);

    await request(app.getHttpServer())
      .post(`${base}/auth/login`)
      .send({})
      .expect(429);

    // Wait for the test key to expire.
    for (let i = 0; i < 40; i++) {
      if ((await redis.exists(authKey)) === 0) {
        break;
      }

      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    expect(await redis.exists(authKey)).toBe(0);

    await request(app.getHttpServer())
      .post(`${base}/auth/login`)
      .send({})
      .expect(400);
  });

  it('allows configured CORS origins', async () => {
    const response = await request(app.getHttpServer())
      .get(base)
      .set('Origin', 'http://localhost:5173')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    );

    expect(response.headers['access-control-expose-headers']).toContain(
      'X-Request-ID',
    );
  });

  it('does not allow untrusted CORS origins', async () => {
    const response = await request(app.getHttpServer())
      .get(base)
      .set('Origin', 'https://unknown.example')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('handles CORS preflight without consuming rate limits', async () => {
    const response = await request(app.getHttpServer())
      .options(`${base}/auth/login`)
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,authorization')
      .expect(204);

    expect(response.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    );

    expect(await redis.exists(authKey)).toBe(0);
    expect(await redis.exists(generalKey)).toBe(0);
  });
});

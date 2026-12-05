import './enable-public-cache';

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/config/setup-app';
import { PrismaService } from '../src/database/prisma.service';
import { Role, SourceType, VerificationStatus } from '../src/generated/prisma/client';

/**
 * Public API cache with the real application, PostgreSQL (qaryati_test) and Redis (/1):
 * repeated public reads are served from Redis, editors bypass the cache, and a write
 * invalidates the cache before its response returns (no stale data after an edit).
 */
describe('Public API cache (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let editorToken: string;
  const base = '/api/v1';
  const suffix = randomUUID();
  const email = `cache-editor-${suffix}@test.local`;
  const password = 'CacheTest@1234567';
  const governorateId = randomUUID();
  const sourceId = randomUUID();
  const villageId = randomUUID();

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    if (
      process.env.NODE_ENV !== 'test' ||
      new URL(process.env.DATABASE_URL ?? '').pathname !== '/qaryati_test'
    ) {
      throw new Error('Public cache tests require qaryati_test');
    }
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    await http().post(`${base}/auth/register`).send({ name: 'Cache Editor', email, password }).expect(201);
    await prisma.user.update({ where: { email }, data: { role: Role.EDITOR } });
    const login = await http().post(`${base}/auth/login`).send({ email, password });
    expect(login.body.accessToken).toBeTruthy();
    editorToken = `Bearer ${login.body.accessToken}`;

    await prisma.governorate.create({ data: { id: governorateId, nameAr: `Cache ${suffix}` } });
    await prisma.source.create({
      data: { id: sourceId, title: `Cache ${suffix}`, type: SourceType.BOOK, status: VerificationStatus.VERIFIED },
    });
    await prisma.village.create({
      data: { id: villageId, nameAr: `قرية ${suffix}`, governorateId, status: VerificationStatus.VERIFIED },
    });
  });

  afterAll(async () => {
    try {
      if (prisma) {
        const users = await prisma.user.findMany({ where: { email }, select: { id: true } });
        await prisma.$transaction(async (tx) => {
          await tx.auditLog.deleteMany({ where: { actorId: { in: users.map((user) => user.id) } } });
          await tx.village.deleteMany({ where: { id: villageId } });
          await tx.source.deleteMany({ where: { id: sourceId } });
          await tx.governorate.deleteMany({ where: { id: governorateId } });
          await tx.user.deleteMany({ where: { email } });
        });
      }
    } finally {
      if (app) await app.close();
      delete process.env.PUBLIC_CACHE_ENABLED;
    }
  }, 30000);

  it('serves the second public read from Redis (MISS then HIT, same body)', async () => {
    const first = await http().get(`${base}/villages/${villageId}`).expect(200);
    const second = await http().get(`${base}/villages/${villageId}`).expect(200);

    expect(first.headers['x-cache']).toBe('MISS');
    expect(second.headers['x-cache']).toBe('HIT');
    expect(second.body).toEqual(first.body);
  });

  it('caches other public endpoints too (population history)', async () => {
    await http().get(`${base}/villages/${villageId}/population`).expect(200);
    const again = await http().get(`${base}/villages/${villageId}/population`).expect(200);
    expect(again.headers['x-cache']).toBe('HIT');
  });

  it('editors bypass the cache (they can see unverified data)', async () => {
    const res = await http()
      .get(`${base}/villages/${villageId}`)
      .set('Authorization', editorToken)
      .expect(200);
    expect(res.headers['x-cache']).toBe('BYPASS');
  });

  it('an edit invalidates the cache before it returns: visitors never get the old cached village', async () => {
    // Editing an approved village sends it back to PENDING (not public anymore).
    await http()
      .patch(`${base}/villages/${villageId}`)
      .set('Authorization', editorToken)
      .send({ nameEn: `Edited ${suffix}` })
      .expect(200);

    const afterEdit = await http().get(`${base}/villages/${villageId}`);
    expect(afterEdit.status).toBe(404);
    expect(afterEdit.headers['x-cache']).toBe('MISS');

    // The 404 is not cached either.
    const again = await http().get(`${base}/villages/${villageId}`);
    expect(again.status).toBe(404);
    expect(again.headers['x-cache']).toBe('MISS');
  });

  it('the population history is invalidated too (a village change affects all its content)', async () => {
    const res = await http().get(`${base}/villages/${villageId}/population`);
    expect(res.status).toBe(404);
    expect(res.headers['x-cache']).toBe('MISS');
  });
});

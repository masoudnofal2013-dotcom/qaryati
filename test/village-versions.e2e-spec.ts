import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/config/setup-app';
import { GeocodingService } from '../src/modules/geography/geocoding/geocoding.service';
import { PrismaService } from '../src/database/prisma.service';
import { AuditAction, Role, VerificationStatus } from '../src/generated/prisma/client';

// Use only the test database and remove only fixtures created by this suite.
describe('Village version history (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const suffix = randomUUID();
  const governorateId = randomUUID();
  const villageIds: string[] = [];
  const password = 'VersionTest@123456';
  const accounts = [
    { key: 'admin', role: Role.ADMIN },
    { key: 'editor', role: Role.EDITOR },
    { key: 'contributor', role: Role.CONTRIBUTOR },
    { key: 'reviewer', role: Role.EDITOR },
  ] as const;
  type Account = (typeof accounts)[number]['key'];
  const emails = accounts.map(a => `versions-${a.key}-${suffix}@test.local`);
  const tokens = new Map<Account, string>();
  const userIds = new Map<Account, string>();
  const base = '/api/v1/villages';
  let id: string;
  let originalVersionId: string;
  let editedVersionId: string;
  let updatedAt: string;
  const location = { latitude: 32.2758, longitude: 35.1952, displayName: 'Test location' };
  let geocodeHandler: (query: string) => Promise<typeof location>;


  function auth(req: ReturnType<ReturnType<typeof request>['get']>, account: Account) {
    return req.set('Authorization', `Bearer ${tokens.get(account)}`);
  }

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test' || new URL(process.env.DATABASE_URL ?? '').pathname !== '/qaryati_test') {
      throw new Error('Village version tests require qaryati_test');
    }
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GeocodingService)
      .useValue({ geocode: (query: string) => geocodeHandler(query) })
      .compile();
    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    for (const [i, account] of accounts.entries()) {
      const email = emails[i];
      await request(app.getHttpServer()).post('/api/v1/auth/register')
        .send({ name: `Version ${account.key}`, email, password }).expect(201);
      const user = await prisma.user.update({ where: { email }, data: { role: account.role } });
      userIds.set(account.key, user.id);
      const login = await request(app.getHttpServer()).post('/api/v1/auth/login')
        .send({ email, password });
      expect(login.body.accessToken).toBeTruthy();
      tokens.set(account.key, login.body.accessToken);
    }
    await prisma.governorate.create({ data: { id: governorateId, nameAr: `Version test ${suffix}` } });
  }, 30000);

  beforeEach(async () => {
    geocodeHandler = async () => location;
    const created = await auth(request(app.getHttpServer()).post(base), 'editor')
      .send({ nameAr: `Test ${randomUUID()}`, nameEn: 'Original', governorateId }).expect(201);
    id = created.body.id;
    villageIds.push(id);
    const original = await prisma.auditLog.findFirstOrThrow({
      where: { entityType: 'Village', entityId: id, action: AuditAction.CREATE },
    });
    originalVersionId = original.id;
    const edited = await auth(request(app.getHttpServer()).patch(`${base}/${id}`), 'editor')
      .send({ nameEn: 'Edited', locationDescription: 'New description' }).expect(200);
    updatedAt = edited.body.updatedAt;
    const edit = await prisma.auditLog.findFirstOrThrow({
      where: { entityType: 'Village', entityId: id, action: AuditAction.UPDATE },
    });
    editedVersionId = edit.id;
  });

  function restore(versionId = originalVersionId, account: Account = 'admin', expectedUpdatedAt = updatedAt) {
    return auth(request(app.getHttpServer()).post(`${base}/${id}/versions/${versionId}/restore`), account)
      .send({ reason: 'Correct a mistaken edit', expectedUpdatedAt });
  }

  it('lists and compares snapshots for staff only', async () => {
    const path = `${base}/${id}/versions`;
    await request(app.getHttpServer()).get(path).expect(401);
    await auth(request(app.getHttpServer()).get(path), 'contributor').expect(403);
    const list = await auth(request(app.getHttpServer()).get(path), 'editor').expect(200);
    expect(list.body.meta.total).toBe(2);
    const detail = await auth(request(app.getHttpServer()).get(`${path}/${originalVersionId}`), 'admin').expect(200);
    expect(detail.body.snapshot.nameEn).toBe('Original');
    expect(detail.body.snapshot).not.toHaveProperty('status');
    const comparison = await auth(request(app.getHttpServer()).get(`${path}/compare`), 'editor')
      .query({ fromVersionId: originalVersionId, toVersionId: editedVersionId }).expect(200);
    expect(comparison.body.changes).toEqual(expect.arrayContaining([
      { field: 'nameEn', before: 'Original', after: 'Edited' },
      { field: 'locationDescription', before: null, after: 'New description' },
    ]));
  });

  it('restores an older snapshot as a new pending edit and requires another reviewer', async () => {
    // Verify before restore so the test proves that an old approval is not retained.
    const verified = await auth(request(app.getHttpServer()).patch(`${base}/${id}/verify`), 'reviewer')
      .send({ expectedUpdatedAt: updatedAt }).expect(200);
    await request(app.getHttpServer()).get(`${base}/${id}`).expect(200);
    const restored = await restore(originalVersionId, 'admin', verified.body.updatedAt).expect(200);
    expect(restored.body.village).toMatchObject({ id, nameEn: 'Original', locationDescription: null, status: VerificationStatus.PENDING });
    expect(restored.body.versionId).not.toBe(originalVersionId);
    expect(restored.body.restoredFromVersionId).toBe(originalVersionId);
    const audit = await prisma.auditLog.findUniqueOrThrow({ where: { id: restored.body.versionId } });
    expect(audit.actorId).toBe(userIds.get('admin'));
    expect(audit.action).toBe(AuditAction.UPDATE);
    expect(audit.before).toMatchObject({ nameEn: 'Edited', status: VerificationStatus.VERIFIED });
    expect(audit.after).toMatchObject({ nameEn: 'Original', status: VerificationStatus.PENDING, restoredFromVersionId: originalVersionId, restoreReason: 'Correct a mistaken edit' });
    expect(await prisma.auditLog.count({ where: { entityType: 'Village', entityId: id } })).toBe(4);
    await request(app.getHttpServer()).get(`${base}/${id}`).expect(404);
    const reviewBody = { expectedUpdatedAt: restored.body.village.updatedAt };
    await auth(request(app.getHttpServer()).patch(`${base}/${id}/verify`), 'admin').send(reviewBody).expect(403);
    await auth(request(app.getHttpServer()).patch(`${base}/${id}/verify`), 'reviewer').send(reviewBody).expect(200);
    await request(app.getHttpServer()).get(`${base}/${id}`).expect(200);
  });

  it('rejects unauthorized restores and invalid input', async () => {
    await restore(originalVersionId, 'editor').expect(403);
    await restore(originalVersionId, 'contributor').expect(403);
    const path = `${base}/${id}/versions/${originalVersionId}/restore`;
    await request(app.getHttpServer()).post(path).send({ reason: 'Test', expectedUpdatedAt: updatedAt }).expect(401);
    await auth(request(app.getHttpServer()).post(path), 'admin').send({ reason: '   ', expectedUpdatedAt: updatedAt }).expect(400);
    await auth(request(app.getHttpServer()).post(path), 'admin').send({ reason: 'Test' }).expect(400);
    await auth(request(app.getHttpServer()).post(path), 'admin').send({ reason: 'Test', expectedUpdatedAt: updatedAt, status: 'VERIFIED' }).expect(400);
    expect((await prisma.village.findUniqueOrThrow({ where: { id } })).nameEn).toBe('Edited');
  });

  it('rejects a version belonging to a different village', async () => {
    const other = await auth(request(app.getHttpServer()).post(base), 'editor')
      .send({ nameAr: `Other ${randomUUID()}`, governorateId }).expect(201);
    villageIds.push(other.body.id);
    const otherVersion = await prisma.auditLog.findFirstOrThrow({ where: { entityType: 'Village', entityId: other.body.id } });
    await restore(otherVersion.id).expect(404);
    await auth(request(app.getHttpServer()).get(`${base}/${id}/versions/${otherVersion.id}`), 'admin').expect(404);
  });

  it('rejects incomplete historical snapshots without changing the village', async () => {
    const incomplete = await prisma.auditLog.create({ data: {
      actorId: userIds.get('editor')!, entityType: 'Village', entityId: id, action: AuditAction.UPDATE,
      after: { latitude: 32, longitude: 35, status: VerificationStatus.PENDING },
    } });
    await restore(incomplete.id).expect(409);
    const current = await prisma.village.findUniqueOrThrow({ where: { id } });
    expect(current.nameEn).toBe('Edited');
    expect(current.updatedAt.toISOString()).toBe(updatedAt);
  });

  it('rejects a stale expectedUpdatedAt and permits only one concurrent restore', async () => {
    await restore(originalVersionId, 'admin', '2000-01-01T00:00:00.000Z').expect(409);
    const responses = await Promise.all([restore(), restore()]);
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.auditLog.count({ where: { entityType: 'Village', entityId: id } })).toBe(3);
  });

  it('records a complete geocoding snapshot and can restore its coordinates', async () => {
    const result = await auth(request(app.getHttpServer()).post(`${base}/${id}/geocode`), 'editor').expect(201);
    // Select by geocoding metadata rather than timestamps if several entries share a millisecond.
    const rows = await prisma.auditLog.findMany({ where: { entityType: 'Village', entityId: id } });
    const geo = rows.find(row => (row.after as { geocodedFrom?: string } | null)?.geocodedFrom === location.displayName);
    expect(geo).toBeDefined();
    expect(geo!.before).toMatchObject({ id, nameEn: 'Edited', latitude: null, longitude: null });
    expect(geo!.after).toMatchObject({ id, nameEn: 'Edited', latitude: location.latitude, longitude: location.longitude });
    const detail = await auth(request(app.getHttpServer()).get(`${base}/${id}/versions/${geo!.id}`), 'admin').expect(200);
    expect(detail.body.hasFullSnapshot).toBe(true);
    await restore(originalVersionId, 'admin', result.body.village.updatedAt).expect(200);
    const current = await prisma.village.findUniqueOrThrow({ where: { id } });
    const restored = await restore(geo!.id, 'admin', current.updatedAt.toISOString()).expect(200);
    expect(restored.body.village).toMatchObject({ latitude: location.latitude, longitude: location.longitude, status: VerificationStatus.PENDING });
  });

  it('rejects a geocoding result when the village changes during the lookup', async () => {
    geocodeHandler = async () => {
      await auth(request(app.getHttpServer()).patch(`${base}/${id}`), 'editor')
        .send({ nameEn: 'Concurrent edit' }).expect(200);
      return location;
    };
    await auth(request(app.getHttpServer()).post(`${base}/${id}/geocode`), 'editor').expect(409);
    const current = await prisma.village.findUniqueOrThrow({ where: { id } });
    expect(current).toMatchObject({ nameEn: 'Concurrent edit', latitude: null, longitude: null });
    expect(await prisma.auditLog.count({ where: { entityType: 'Village', entityId: id } })).toBe(3);
  });

  it('does not let a concurrent review approve an unseen restore', async () => {
    const [restored, reviewed] = await Promise.all([
      restore(),
      auth(request(app.getHttpServer()).patch(`${base}/${id}/verify`), 'admin').send({}),
    ]);
    const current = await prisma.village.findUniqueOrThrow({ where: { id } });
    if (restored.status === 200) {
      expect([403, 409]).toContain(reviewed.status);
      expect(current).toMatchObject({ nameEn: 'Original', status: VerificationStatus.PENDING });
    } else {
      expect(restored.status).toBe(409);
      expect(reviewed.status).toBe(200);
      expect(current).toMatchObject({ nameEn: 'Edited', status: VerificationStatus.VERIFIED });
    }
  });

  // Opt-in local benchmark, using the same isolated fixtures and cleanup as the E2E suite.
  (process.env.VERSION_HISTORY_BENCHMARK === '1' ? it : it.skip)(
    'measures version history endpoints with 1000 synthetic snapshots', async () => {
      const snapshot = await prisma.village.findUniqueOrThrow({ where: { id } });
      const payload = JSON.parse(JSON.stringify(snapshot));
      await prisma.auditLog.createMany({ data: Array.from({ length: 1000 }, (_, index) => ({
        actorId: userIds.get('editor')!, action: AuditAction.UPDATE,
        entityType: 'Village', entityId: id,
        before: payload, after: { ...payload, nameEn: `Synthetic ${index}` },
      })) });
      const basePath = `${base}/${id}/versions`;
      const list = () => auth(request(app.getHttpServer()).get(basePath), 'editor').query({ page: 1, limit: 20 }).expect(200);
      const detail = () => auth(request(app.getHttpServer()).get(`${basePath}/${originalVersionId}`), 'editor').expect(200);
      const compare = () => auth(request(app.getHttpServer()).get(`${basePath}/compare`), 'editor')
        .query({ fromVersionId: originalVersionId, toVersionId: editedVersionId }).expect(200);
      let currentUpdatedAt = updatedAt;
      const restoreOne = async () => {
        const response = await restore(originalVersionId, 'admin', currentUpdatedAt).expect(200);
        currentUpdatedAt = response.body.village.updatedAt;
      };
      const historyCount = await prisma.auditLog.count({ where: { entityType: 'Village', entityId: id } });
      const results = [];
      for (const [operation, run] of [
        ['list', list], ['detail', detail], ['compare', compare], ['restore', restoreOne],
      ] as const) {
        for (let i = 0; i < 5; i++) await run();
        const durations: number[] = [];
        for (let i = 0; i < 30; i++) {
          const start = performance.now();
          await run();
          durations.push(performance.now() - start);
        }
        durations.sort((a, b) => a - b);
        results.push({ operation, samples: durations.length,
          p50Ms: Number(durations[Math.ceil(durations.length * 0.5) - 1].toFixed(2)),
          p95Ms: Number(durations[Math.ceil(durations.length * 0.95) - 1].toFixed(2)),
          meanMs: Number((durations.reduce((a, b) => a + b, 0) / durations.length).toFixed(2)),
        });
      }
      console.log('VERSION_HISTORY_BENCHMARK ' + JSON.stringify({ historyCount, results }));
    }, 60000,
  );

  afterAll(async () => {
    try {
      if (prisma) {
        const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
        const ids = users.map(user => user.id);
        await prisma.$transaction(async tx => {
          await tx.auditLog.deleteMany({ where: { actorId: { in: ids } } });
          await tx.village.deleteMany({ where: { id: { in: villageIds } } });
          await tx.governorate.deleteMany({ where: { id: governorateId } });
          await tx.user.deleteMany({ where: { id: { in: ids } } });
        });
      }
    } finally {
      await app?.close();
    }
  }, 30000);
});

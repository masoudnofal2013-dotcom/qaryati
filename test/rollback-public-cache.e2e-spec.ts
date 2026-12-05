import { randomUUID } from 'node:crypto';
import { Role, AuditAction, VerificationStatus, NotificationType } from '../src/generated/prisma/client';
import { NotificationDispatcher } from '../src/modules/notifications/notification-dispatcher';
import { createE2eApp, E2eContext } from './support/e2e-app';

// Exercises the real Redis cache and the existing public visibility rules together.
describe('Rollback and public cache integration (e2e)', () => {
  let ctx: E2eContext;
  let villageId: string | undefined;
  const previousCacheFlag = process.env.PUBLIC_CACHE_ENABLED;
  const base = '/api/v1/villages';

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test' ||
        new URL(process.env.DATABASE_URL ?? '').pathname !== '/qaryati_test' ||
        new URL(process.env.REDIS_URL ?? '').pathname !== '/1') {
      throw new Error('Rollback cache tests require qaryati_test and Redis DB 1');
    }
    process.env.PUBLIC_CACHE_ENABLED = 'true';
    ctx = await createE2eApp();
  }, 30000);

  afterAll(async () => {
    try {
      if (ctx) {
        try {
          // Wait for asynchronous observers before removing the test fixtures.
          await ctx.app.get(NotificationDispatcher).idle();
          if (villageId) {
            await ctx.prisma.notification.deleteMany({ where: { entityType: 'Village', entityId: villageId } });
          }
        } finally {
          await ctx.close();
        }
      }
    } finally {
      if (previousCacheFlag === undefined) delete process.env.PUBLIC_CACHE_ENABLED;
      else process.env.PUBLIC_CACHE_ENABLED = previousCacheFlag;
    }
  }, 30000);

  async function warm(path: string) {
    const first = await ctx.http().get(path).expect(200);
    expect(first.headers['x-cache']).toBe('MISS');
    // Cache fills are asynchronous; wait for the Redis write, not a fixed delay.
    for (let attempt = 0; attempt < 20; attempt++) {
      const next = await ctx.http().get(path).expect(200);
      if (next.headers['x-cache'] === 'HIT') {
        expect(next.body).toEqual(first.body);
        return next;
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error(`Expected cache HIT for ${path}`);
  }

  function map(governorateId: string) {
    return ctx.http().get(`${base}/geojson`).query({ governorateId })
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => {
          try { done(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
          catch (error) { done(error as Error); }
        });
      });
  }

  it('invalidates cached public data on restore and keeps GeoJSON uncached', async () => {
    const editor = await ctx.createUser(Role.EDITOR);
    const admin = await ctx.createUser(Role.ADMIN);
    const reviewer = await ctx.createUser(Role.EDITOR);
    const governorate = await ctx.createGovernorate();
    const created = await ctx.http().post(base).set('Authorization', editor.auth)
      .send({ nameAr: `Rollback cache ${randomUUID()}`, nameEn: 'Original',
        governorateId: governorate.id, latitude: 32.2, longitude: 35.2 }).expect(201);
    villageId = created.body.id;
    const id = created.body.id as string;
    const original = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { entityType: 'Village', entityId: id, action: AuditAction.CREATE },
    });
    const edited = await ctx.http().patch(`${base}/${id}`).set('Authorization', editor.auth)
      .send({ nameEn: 'Edited' }).expect(200);
    const verified = await ctx.http().patch(`${base}/${id}/verify`).set('Authorization', admin.auth)
      .send({ expectedUpdatedAt: edited.body.updatedAt }).expect(200);

    const detail = `${base}/${id}`;
    const population = `${detail}/population`;
    const list = `${base}?governorateId=${governorate.id}`;
    expect((await warm(detail)).body.nameEn).toBe('Edited');
    await warm(population);
    expect((await warm(list)).body.data).toEqual(expect.arrayContaining([expect.objectContaining({ id })]));

    for (let i = 0; i < 2; i++) {
      const geo = await map(governorate.id).expect(200);
      expect(geo.headers['content-type']).toContain('application/geo+json');
      expect(geo.headers['x-cache']).toBeUndefined();
      expect(geo.body.features).toEqual([expect.objectContaining({ id })]);
    }

    const restored = await ctx.http().post(`${detail}/versions/${original.id}/restore`)
      .set('Authorization', admin.auth)
      .send({ reason: 'Regression test', expectedUpdatedAt: verified.body.updatedAt }).expect(200);
    expect(restored.body.village).toMatchObject({ nameEn: 'Original', status: VerificationStatus.PENDING });

    // The dispatcher runs asynchronously after commit; wait before inspecting notifications.
    await ctx.app.get(NotificationDispatcher).idle();
    const pendingNotifications = await ctx.prisma.notification.findMany({
      where: { auditLogId: restored.body.versionId, type: NotificationType.SUBMISSION_PENDING },
    });
    expect(pendingNotifications).toEqual(expect.arrayContaining([
      expect.objectContaining({ recipientId: reviewer.id, entityId: id }),
    ]));
    expect(pendingNotifications.some(n => n.recipientId === admin.id)).toBe(false);

    // A request started after restore completes must not receive the previous cached version.
    const hidden = await ctx.http().get(detail).expect(404);
    expect(hidden.headers['x-cache']).toBe('MISS');
    const hiddenPopulation = await ctx.http().get(population).expect(404);
    expect(hiddenPopulation.headers['x-cache']).toBe('MISS');
    const hiddenList = await ctx.http().get(list).expect(200);
    expect(hiddenList.headers['x-cache']).toBe('MISS');
    expect(hiddenList.body.data).toEqual([]);
    expect((await map(governorate.id).expect(200)).body.features).toEqual([]);

    const staff = await ctx.http().get(detail).set('Authorization', admin.auth).expect(200);
    expect(staff.headers['x-cache']).toBe('BYPASS');
    expect(staff.body.nameEn).toBe('Original');
    // The restore author cannot approve the restored version.
    const review = { expectedUpdatedAt: restored.body.village.updatedAt };
    await ctx.http().patch(`${detail}/verify`).set('Authorization', admin.auth).send(review).expect(403);
    await ctx.http().patch(`${detail}/verify`).set('Authorization', reviewer.auth).send(review).expect(200);
    expect((await warm(detail)).body.nameEn).toBe('Original');
    expect((await map(governorate.id).expect(200)).body.features).toEqual([expect.objectContaining({ id })]);
  }, 30000);
});

import { randomUUID } from 'node:crypto';

import { writeAudit } from '../src/modules/audit/audit.service';
import { CHANGES_COMMITTED, ChangesCommittedEvent } from '../src/common/events/committed-changes';
import { Role, VerificationStatus } from '../src/generated/prisma/client';
import { NotificationDispatcher } from '../src/modules/notifications/notification-dispatcher';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { createE2eApp, E2eContext, E2eUser } from './support/e2e-app';

const BASE = '/api/v1';

describe('Notifications (e2e)', () => {
  let ctx: E2eContext;
  let author: E2eUser;
  let reviewer: E2eUser;
  let contributor: E2eUser;
  let bystander: E2eUser;
  let governorateId: string;
  let villageId: string;
  let sourceId: string;
  const events: ChangesCommittedEvent[] = [];

  const dispatcher = () => ctx.app.get(NotificationDispatcher, { strict: false });
  const post = (path: string, user: E2eUser, body: object = {}) =>
    ctx.http().post(BASE + path).set('Authorization', user.auth).send(body);
  const patch = (path: string, user: E2eUser, body: object = {}) =>
    ctx.http().patch(BASE + path).set('Authorization', user.auth).send(body);
  const get = (path: string, user: E2eUser) => ctx.http().get(BASE + path).set('Authorization', user.auth);

  /** Everything stored for a user, once pending deliveries are done. */
  const inbox = async (user: E2eUser) => {
    await dispatcher().idle();
    return ctx.prisma.notification.findMany({ where: { recipientId: user.id }, orderBy: { createdAt: 'asc' } });
  };
  const clearInboxes = async () => {
    await dispatcher().idle();
    await ctx.prisma.notification.deleteMany({
      where: { recipientId: { in: [author, reviewer, contributor, bystander].map((u) => u.id) } },
    });
    events.length = 0;
  };

  beforeAll(async () => {
    ctx = await createE2eApp();
    author = await ctx.createUser(Role.EDITOR);
    reviewer = await ctx.createUser(Role.EDITOR);
    contributor = await ctx.createUser(Role.CONTRIBUTOR);
    bystander = await ctx.createUser(Role.CONTRIBUTOR);
    governorateId = (await ctx.createGovernorate()).id;
    sourceId = (await ctx.createSource()).id;
    villageId = (
      await ctx.prisma.village.create({
        data: { nameAr: 'قرية الإشعارات', governorateId, status: VerificationStatus.VERIFIED },
      })
    ).id;
    ctx.app.get(EventEmitter2, { strict: false }).on(CHANGES_COMMITTED, (event) => events.push(event));
  }, 30000);

  afterAll(() => ctx?.close(), 30000);

  beforeEach(clearInboxes);

  /** Every kind of reviewable content: how it is created and where it is reviewed. */
  const KINDS: Array<[string, () => { create: string; body: object; review: (id: string) => string }]> = [
    ['Village', () => ({ create: '/villages', body: { nameAr: 'جديدة', governorateId }, review: (id) => `/villages/${id}` })],
    ['VillageName', () => ({ create: `/villages/${villageId}/names`, body: { name: randomUUID(), type: 'ALTERNATIVE' }, review: (id) => `/villages/${villageId}/names/${id}` })],
    ['NearbyPlace', () => ({ create: `/villages/${villageId}/nearby`, body: { nameAr: 'مكان' }, review: (id) => `/villages/${villageId}/nearby/${id}` })],
    ['Landmark', () => ({ create: `/villages/${villageId}/landmarks`, body: { name: 'عين', type: 'SPRING' }, review: (id) => `/landmarks/${id}` })],
    ['HeritageItem', () => ({ create: `/villages/${villageId}/heritage-items`, body: { name: 'تطريز', type: 'CRAFT' }, review: (id) => `/heritage-items/${id}` })],
    ['EconomicActivity', () => ({ create: `/villages/${villageId}/economic-activities`, body: { name: 'زيتون', type: 'CROP' }, review: (id) => `/economic-activities/${id}` })],
    ['PublicFacility', () => ({ create: `/villages/${villageId}/facilities`, body: { name: 'مدرسة', type: 'SCHOOL' }, review: (id) => `/facilities/${id}` })],
    ['PopulationRecord', () => ({ create: `/villages/${villageId}/population`, body: { sourceId, population: 1234, year: 2007 }, review: (id) => `/population/${id}` })],
    ['HistoricalEvent', () => ({ create: `/villages/${villageId}/events`, body: { sourceId, title: 'حدث', description: 'وصف', year: 1900 }, review: (id) => `/events/${id}` })],
    ['Source', () => ({ create: '/sources', body: { title: `E2E source ${randomUUID()}`, type: 'BOOK' }, review: (id) => `/sources/${id}` })],
  ];

  describe.each(KINDS)('%s', (entityType, kind) => {
    it('notifies editors of the submission, then the author of the rejection and its reason', async () => {
      const { create, body, review } = kind();
      const { id } = (await post(create, author, body).expect(201)).body;
      if (entityType === 'Source') ctx.trackSource(id);

      expect(await inbox(reviewer)).toMatchObject([{ type: 'SUBMISSION_PENDING', entityType, entityId: id }]);
      expect(await inbox(author)).toEqual([]);
      await clearInboxes();

      await patch(`${review(id)}/reject`, reviewer, { note: 'ينقصه مصدر' }).expect(200);

      expect(await inbox(author)).toMatchObject([
        { type: 'CONTENT_REJECTED', entityType, entityId: id, reason: 'ينقصه مصدر', readAt: null },
      ]);
      expect(await inbox(reviewer)).toEqual([]);
      expect(await inbox(bystander)).toEqual([]);
    });
  });

  const newLandmark = async (user: E2eUser = contributor) =>
    (await post(`/villages/${villageId}/landmarks`, user, { name: 'برج', type: 'VIEWPOINT' }).expect(201)).body.id as string;

  it('tells a contributor that their submission was verified', async () => {
    const id = await newLandmark();
    await patch(`/landmarks/${id}/verify`, reviewer).expect(200);

    expect(await inbox(contributor)).toMatchObject([
      { type: 'CONTENT_VERIFIED', message: 'Your landmark "برج" was verified', villageId, reason: null },
    ]);
  });

  it('sends exactly one outcome when two editors review at the same time', async () => {
    const id = await newLandmark();

    const results = await Promise.all([
      patch(`/landmarks/${id}/verify`, reviewer),
      patch(`/landmarks/${id}/reject`, author, { note: 'مكرر' }),
    ]);

    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(await inbox(contributor)).toHaveLength(1);
  });

  it('sends nothing when a review is refused', async () => {
    const id = await newLandmark(author);
    await clearInboxes();

    await patch(`/landmarks/${id}/verify`, author).expect(403);

    expect(await inbox(author)).toEqual([]);
    expect(events).toEqual([]);
  });

  it('sends one message per editor for a batch of villages', async () => {
    const villages = Array.from({ length: 25 }, (_, i) => ({ nameAr: `دفعة ${i}`, governorateId }));

    await post('/villages/bulk', author, { villages }).expect(201);

    expect(await inbox(reviewer)).toMatchObject([{ itemCount: 25, message: '25 new village submissions are waiting for review' }]);
    expect(events).toHaveLength(1);
    expect(events[0].changes).toHaveLength(25);
  });

  describe('events and delivery', () => {
    const audit = (entityId: string) => ({
      actorId: author.id, action: 'CREATE' as const, entityType: 'Landmark', entityId, after: { name: 'x' },
    });

    it('publishes one event per committed transaction, after the commit', async () => {
      const entityId = randomUUID();
      await ctx.prisma.$transaction(async (tx) => {
        await writeAudit(tx, audit(entityId));
        await writeAudit(tx, audit(entityId));
        expect(events).toHaveLength(0);
      });

      expect(events).toHaveLength(1);
      expect(events[0].changes).toHaveLength(2);
    });

    it('publishes nothing when the transaction rolls back', async () => {
      await expect(
        ctx.prisma.$transaction(async (tx) => {
          await writeAudit(tx, audit(randomUUID()));
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');

      expect(events).toEqual([]);
      expect(await inbox(reviewer)).toEqual([]);
    });

    it('keeps concurrent transactions apart', async () => {
      const ids = Array.from({ length: 10 }, () => randomUUID());

      await Promise.all(ids.map((id) => ctx.prisma.$transaction((tx) => writeAudit(tx, audit(id)))));

      expect(events.map((e) => e.changes.map((c) => c.entityId))).toEqual(expect.arrayContaining(ids.map((id) => [id])));
      expect(await inbox(reviewer)).toHaveLength(10);
    });

    it('loses no notification under 50 concurrent reviews, and duplicates none', async () => {
      const ids: string[] = [];
      for (let i = 0; i < 50; i++) ids.push(await newLandmark());
      await clearInboxes();

      await Promise.all(ids.map((id) => patch(`/landmarks/${id}/verify`, reviewer).expect(200)));

      const received = await inbox(contributor);
      expect(received.map((n) => n.entityId).sort()).toEqual([...ids].sort());
    }, 30000);

    it('stores nothing twice when the same event is delivered again', async () => {
      await newLandmark();
      await dispatcher().idle();
      const [event] = events;

      await dispatcher().deliver(event.changes);
      await dispatcher().deliver(event.changes);

      expect(await inbox(reviewer)).toHaveLength(1);
    });
  });

  it('delivers pending notifications before a normal shutdown closes the database', async () => {
    const second = await createE2eApp();
    const villages = [{ nameAr: 'قبل الإغلاق', governorateId }];

    await second.http().post(`${BASE}/villages/bulk`).set('Authorization', author.auth).send({ villages }).expect(201);
    await second.close(); // no waiting in between

    expect(await ctx.prisma.notification.count({ where: { recipientId: reviewer.id } })).toBe(1);
  }, 30000);

  describe('API: each user manages only their own', () => {
    let mine: string[];

    beforeEach(async () => {
      for (let i = 0; i < 3; i++) await patch(`/landmarks/${await newLandmark()}/verify`, reviewer).expect(200);
      mine = (await inbox(contributor)).map((n) => n.id);
    });

    it('lists newest first with pagination, without internal fields', async () => {
      const { body } = await get('/notifications?limit=2', contributor).expect(200);

      expect(body.meta).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
      expect(body.data.map((n: { id: string }) => n.id)).toEqual([mine[2], mine[1]]);
      expect(Object.keys(body.data[0])).not.toEqual(expect.arrayContaining(['recipientId']));
      expect(body.data[0]).not.toHaveProperty('auditLogId');
      expect((await get('/notifications', bystander).expect(200)).body.meta.total).toBe(0);
    });

    it('counts unread, marks one read (keeping the first read time), then all', async () => {
      const unread = async () => (await get('/notifications/unread-count', contributor).expect(200)).body.count;
      expect(await unread()).toBe(3);

      const first = (await patch(`/notifications/${mine[0]}/read`, contributor).expect(200)).body;
      const again = (await patch(`/notifications/${mine[0]}/read`, contributor).expect(200)).body;
      expect(again.readAt).toBe(first.readAt);
      expect(await unread()).toBe(2);
      expect((await get('/notifications?unreadOnly=true', contributor).expect(200)).body.meta.total).toBe(2);

      expect((await patch('/notifications/read-all', contributor).expect(200)).body).toEqual({ updated: 2 });
      expect(await unread()).toBe(0);
    });

    it('answers 404 for someone else\'s notification and leaves it untouched', async () => {
      for (const other of [bystander, reviewer]) {
        await patch(`/notifications/${mine[0]}/read`, other).expect(404);
        await ctx.http().delete(`${BASE}/notifications/${mine[0]}`).set('Authorization', other.auth).expect(404);
        await patch('/notifications/read-all', other).expect(200);
      }

      const stored = await ctx.prisma.notification.findUniqueOrThrow({ where: { id: mine[0] } });
      expect(stored.readAt).toBeNull();
    });

    it('deletes one', async () => {
      const remove = () => ctx.http().delete(`${BASE}/notifications/${mine[0]}`).set('Authorization', contributor.auth);

      await remove().expect(204);
      await remove().expect(404);
      expect((await get('/notifications', contributor).expect(200)).body.meta.total).toBe(2);
    });
  });
});

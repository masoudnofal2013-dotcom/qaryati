/**
 * Before/after measurements for the village profile, bulk creation and notifications.
 *
 *   npm run test:performance
 *
 * Real HTTP against the whole application and the test database. It is not part of the
 * normal test run; it prints numbers instead of asserting them (they depend on the machine).
 */
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { AddressInfo } from 'node:net';

import {
  EconomicType, FacilityType, HeritageType, LandmarkType, PlaceType, Role,
  VerificationStatus, VillageNameType,
} from '../../src/generated/prisma/client';
import { NotificationDispatcher } from '../../src/modules/notifications/notification-dispatcher';
import { createE2eApp, E2eContext, E2eUser } from '../support/e2e-app';

const { VERIFIED, PENDING } = VerificationStatus;

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};
const summary = (values: number[]) => ({
  runs: values.length,
  medianMs: Number(percentile(values, 50).toFixed(1)),
  p95Ms: Number(percentile(values, 95).toFixed(1)),
});
const time = async (run: () => Promise<unknown>) => {
  const started = performance.now();
  await run();
  return performance.now() - started;
};
const report = (title: string, rows: Record<string, object>) => {
  process.stdout.write(`\n### ${title}\n${Object.entries(rows).map(([name, row]) => `${name}: ${JSON.stringify(row)}`).join('\n')}\n`);
};

describe('Performance of the bonus features', () => {
  jest.setTimeout(600000);

  let ctx: E2eContext;
  let editor: E2eUser;
  let reviewer: E2eUser;
  let base: string;
  let governorateId: string;
  let villageId: string;
  let dispatcher: NotificationDispatcher;

  const call = async (method: string, path: string, user?: E2eUser, body?: object) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(user ? { Authorization: user.auth } : {}), 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${await res.text()}`);
    return res.json();
  };

  /** Number of SQL statements sent while `run` executes. */
  const countQueries = async (run: () => Promise<unknown>) => {
    const spy = jest.spyOn(Client.prototype, 'query');
    try {
      await run();
      await dispatcher.idle();
      return spy.mock.calls.length;
    } finally {
      spy.mockRestore();
    }
  };

  beforeAll(async () => {
    ctx = await createE2eApp();
    await ctx.app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${(ctx.app.getHttpServer().address() as AddressInfo).port}/api/v1`;
    dispatcher = ctx.app.get(NotificationDispatcher, { strict: false });
    editor = await ctx.createUser(Role.EDITOR);
    reviewer = await ctx.createUser(Role.EDITOR);
    governorateId = (await ctx.createGovernorate()).id;
    const source = await ctx.createSource(VERIFIED);
    const { prisma } = ctx;
    villageId = (await prisma.village.create({ data: { nameAr: 'قرية القياس', governorateId, status: VERIFIED } })).id;

    const items = Array.from({ length: 30 }, (_, i) => i);
    const common = { villageId, sourceId: source.id, status: VERIFIED };
    await prisma.landmark.createMany({ data: items.map((i) => ({ ...common, name: `معلم ${i}`, type: LandmarkType.SPRING })) });
    await prisma.heritageItem.createMany({ data: items.map((i) => ({ ...common, name: `تراث ${i}`, type: HeritageType.CRAFT })) });
    await prisma.economicActivity.createMany({ data: items.map((i) => ({ ...common, name: `اقتصاد ${i}`, type: EconomicType.CROP })) });
    await prisma.publicFacility.createMany({ data: items.map((i) => ({ ...common, name: `مرفق ${i}`, type: FacilityType.SCHOOL })) });
    await prisma.historicalEvent.createMany({ data: items.map((i) => ({ ...common, title: `حدث ${i}`, description: 'وصف', year: 1900 + i })) });
    await prisma.populationRecord.createMany({ data: items.map((i) => ({ ...common, population: 1000 + i, year: 1950 + i, submittedById: editor.id })) });
    await prisma.villageName.createMany({ data: items.slice(0, 5).map((i) => ({ ...common, name: `اسم ${i}`, type: VillageNameType.ALTERNATIVE })) });
    await prisma.nearbyPlace.createMany({ data: items.slice(0, 5).map((i) => ({ villageId, nameAr: `مكان ${i}`, type: PlaceType.TOWN, status: VERIFIED })) });
  });

  afterAll(() => ctx?.close());

  it('village page: 7 requests against 1 profile request', async () => {
    const v = `/villages/${villageId}`;
    const seven = [v, `${v}/population`, `${v}/events?limit=10`, `${v}/landmarks?limit=10`,
      `${v}/heritage-items?limit=10`, `${v}/economic-activities?limit=10`, `${v}/facilities?limit=10`];

    for (const [who, user] of [['visitor', undefined], ['editor (token)', editor]] as const) {
      const variants = {
        '7 requests, one after another': async () => { for (const path of seven) await call('GET', path, user); },
        '7 requests, in parallel': () => Promise.all(seven.map((path) => call('GET', path, user))),
        '1 profile request': () => call('GET', `${v}/profile`, user),
      };
      const times: Record<string, number[]> = {};
      for (let i = -20; i < 200; i++) {
        for (const [name, run] of Object.entries(variants)) {
          const ms = await time(run);
          if (i >= 0) (times[name] ??= []).push(ms);
        }
      }
      const rows: Record<string, object> = {};
      for (const [name, run] of Object.entries(variants)) {
        rows[name] = { ...summary(times[name]), sqlStatements: await countQueries(run) };
      }
      report(`Village page, ${who}`, rows);
    }
  });

  it('creating 200 villages: one by one against one bulk request', async () => {
    const villages = Array.from({ length: 200 }, (_, i) => ({ nameAr: `دفعة ${i}`, governorateId, latitude: 32, longitude: 35 }));
    const variants = {
      '200 POST /villages': async () => { for (const village of villages) await call('POST', '/villages', editor, village); },
      '1 POST /villages/bulk': () => call('POST', '/villages/bulk', editor, { villages }),
    };
    const clean = async () => {
      await dispatcher.idle();
      await ctx.prisma.village.deleteMany({ where: { governorateId, id: { not: villageId } } });
      await ctx.prisma.auditLog.deleteMany({ where: { actorId: editor.id } });
      await ctx.prisma.notification.deleteMany({ where: { recipientId: { in: [editor.id, reviewer.id] } } });
    };

    const times: Record<string, number[]> = {};
    for (let round = 0; round < 6; round++) {
      for (const [name, run] of Object.entries(variants)) {
        await clean();
        const ms = await time(run);
        if (round > 0) (times[name] ??= []).push(ms); // round 0 is the warm-up
      }
    }
    const rows: Record<string, object> = {};
    for (const [name, run] of Object.entries(variants)) {
      await clean();
      // Statements of the write itself, then including the notifications it causes.
      const silent = jest.spyOn(dispatcher, 'deliver').mockResolvedValue();
      const sqlStatements = await countQueries(run);
      silent.mockRestore();
      await clean();
      rows[name] = { ...summary(times[name]), sqlStatements, sqlWithNotifications: await countQueries(run) };
    }
    await clean();
    report('Creating 200 villages', rows);
  });

  it('notifications: cost for the approval request and time to deliver', async () => {
    // 20 editors, so a submission has 20 recipients besides the reviewer.
    for (let i = 0; i < 19; i++) await ctx.createUser(Role.EDITOR);
    const pending = async (count: number) => {
      const rows = Array.from({ length: count }, () => ({ id: randomUUID(), villageId, name: 'معلم للمراجعة', type: LandmarkType.OTHER, status: PENDING }));
      await ctx.prisma.landmark.createMany({ data: rows });
      await ctx.prisma.auditLog.createMany({
        data: rows.map((row) => ({ actorId: editor.id, action: 'CREATE' as const, entityType: 'Landmark', entityId: row.id })),
      });
      return rows.map((row) => row.id);
    };
    const verify = (id: string) => call('PATCH', `/landmarks/${id}/verify`, reviewer, {});

    const latency: Record<string, number[]> = { 'notifications off': [], 'notifications on': [] };
    for (const id of await pending(30)) await verify(id); // warm-up
    for (let block = 0; block < 12; block++) {
      const on = block % 2 === 0;
      const silent = on ? undefined : jest.spyOn(dispatcher, 'deliver').mockResolvedValue();
      for (const id of await pending(25)) {
        latency[on ? 'notifications on' : 'notifications off'].push(await time(() => verify(id)));
        await dispatcher.idle();
      }
      silent?.mockRestore();
    }
    report('PATCH /landmarks/:id/verify', {
      'notifications off': summary(latency['notifications off']),
      'notifications on': summary(latency['notifications on']),
    });

    const delivery: Record<string, number[]> = { review: [], submission: [] };
    const original = dispatcher.deliver.bind(dispatcher);
    let kind = 'review';
    const spy = jest.spyOn(dispatcher, 'deliver').mockImplementation(async (changes) => {
      const ms = await time(() => original(changes));
      delivery[kind].push(ms);
    });
    for (const id of await pending(100)) { await verify(id); await dispatcher.idle(); }
    kind = 'submission';
    for (let i = 0; i < 100; i++) {
      await call('POST', `/villages/${villageId}/landmarks`, editor, { name: 'جديد', type: 'OTHER' });
      await dispatcher.idle();
    }
    spy.mockRestore();
    report('Time to store the notifications, after the response', {
      'review (1 recipient)': summary(delivery.review),
      'submission (20 recipients)': summary(delivery.submission),
    });
  });
});

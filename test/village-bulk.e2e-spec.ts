import { randomUUID } from 'node:crypto';

import { Role, VerificationStatus } from '../src/generated/prisma/client';
import { VillageBulkService } from '../src/modules/villages/village-bulk.service';
import { createE2eApp, E2eContext, E2eUser } from './support/e2e-app';

const URL = '/api/v1/villages/bulk';

describe('POST /villages/bulk (e2e)', () => {
  let ctx: E2eContext;
  let editor: E2eUser;
  let otherEditor: E2eUser;
  let contributor: E2eUser;
  let governorateId: string;

  const post = (villages: unknown, user: E2eUser | undefined = editor) => {
    const req = ctx.http().post(URL);
    return (user ? req.set('Authorization', user.auth) : req).send({ villages });
  };
  const village = (nameAr: string, extra: object = {}) => ({ nameAr, governorateId, ...extra });
  const count = () => ctx.prisma.village.count({ where: { governorateId } });

  beforeAll(async () => {
    ctx = await createE2eApp();
    editor = await ctx.createUser(Role.EDITOR);
    otherEditor = await ctx.createUser(Role.EDITOR);
    contributor = await ctx.createUser(Role.CONTRIBUTOR);
    governorateId = (await ctx.createGovernorate()).id;
  }, 30000);

  afterAll(() => ctx?.close(), 30000);

  beforeEach(async () => {
    await ctx.prisma.village.deleteMany({ where: { governorateId } });
  });

  it('creates every village as PENDING, in request order, each with its audit entry', async () => {
    const names = ['ج', 'أ', 'ب'];
    const { body } = await post(names.map((n) => village(n, { latitude: 32.1, longitude: 35.2 }))).expect(201);

    expect(body.count).toBe(3);
    expect(body.data.map((v: { nameAr: string }) => v.nameAr)).toEqual(names);
    expect(body.data.every((v: { status: string }) => v.status === VerificationStatus.PENDING)).toBe(true);
    expect(body.data[0].governorate.id).toBe(governorateId);
    const audits = await ctx.prisma.auditLog.findMany({
      where: { entityType: 'Village', entityId: { in: body.data.map((v: { id: string }) => v.id) } },
    });
    expect(audits).toHaveLength(3);
    expect(audits.every((a) => a.action === 'CREATE' && a.actorId === editor.id && a.requestId)).toBe(true);
  });

  it('keeps the four-eyes rule: the author cannot verify, another editor can', async () => {
    const { body } = await post([village('أربع عيون')]).expect(201);
    const verify = (user: E2eUser) =>
      ctx.http().patch(`/api/v1/villages/${body.data[0].id}/verify`).set('Authorization', user.auth).send({});

    await verify(editor).expect(403);
    await verify(otherEditor).expect(200);
  });

  it('creates nothing when one reference is wrong, and says which rows', async () => {
    const { body } = await post([
      village('سليمة'),
      village('خاطئة', { governorateId: randomUUID() }),
      village('نصف إحداثيات', { latitude: 32 }),
    ]).expect(422);

    expect(body.code).toBe('BULK_VALIDATION_FAILED');
    expect(body.details.map((d: { index: number }) => d.index)).toEqual([1, 2]);
    expect(await count()).toBe(0);
  });

  it('creates nothing when one field is invalid or unknown', async () => {
    const invalid = await post([village('سليمة'), village('', { status: 'VERIFIED' })]).expect(400);

    expect(JSON.stringify(invalid.body.details)).toContain('villages.1.nameAr');
    expect(JSON.stringify(invalid.body.details)).toContain('villages.1.property status should not exist');
    expect(await count()).toBe(0);
  });

  it.each([
    ['an empty list', []],
    ['201 villages', Array.from({ length: 201 }, (_, i) => ({ nameAr: `${i}`, governorateId: randomUUID() }))],
    ['a nested array', [[{}]]],
    ['not a list', 'villages'],
  ])('rejects %s with 400', async (_label, villages) => {
    await post(villages).expect(400);
  });

  it('accepts 200 villages with long descriptions (more than the default 100 KB body limit)', async () => {
    const rows = Array.from({ length: 200 }, (_, i) => village(`قرية ${i}`, { historicalOverview: 'ت'.repeat(1000) }));
    expect(Buffer.byteLength(JSON.stringify(rows))).toBeGreaterThan(300 * 1024);

    await post(rows).expect(201);
    expect(await count()).toBe(200);
  }, 30000);

  it('answers 413 above 1 MB', async () => {
    const rows = Array.from({ length: 200 }, (_, i) => village(`قرية ${i}`, { historicalOverview: 'ت'.repeat(4000) }));

    await post(rows).expect(413);
    expect(await count()).toBe(0);
  });

  it('rolls the villages back when the audit entries cannot be written', async () => {
    // A user that does not exist breaks the audit foreign key after the villages were inserted.
    const service = ctx.app.get(VillageBulkService, { strict: false });

    await expect(service.createMany([village('تراجع')], randomUUID())).rejects.toThrow();
    expect(await count()).toBe(0);
  });

  it('leaves JSON bodies of the other routes parsed', async () => {
    const { body } = await ctx.http().post('/api/v1/villages').set('Authorization', editor.auth)
      .send(village('مسار عادي')).expect(201);

    expect(body.nameAr).toBe('مسار عادي');
  });

  it('is for editors and admins only', async () => {
    await post([village('x')], contributor).expect(403);
    await ctx.http().post(URL).send({ villages: [village('x')] }).expect(401);
    expect(await count()).toBe(0);
  });
});

import { randomUUID } from 'node:crypto';

import { Role, VerificationStatus } from '../src/generated/prisma/client';
import { createE2eApp, E2eContext, E2eUser } from './support/e2e-app';

const { VERIFIED, PENDING } = VerificationStatus;
const URL = '/api/v1/villages/geojson';

describe('GET /villages/geojson (e2e)', () => {
  let ctx: E2eContext;
  let editor: E2eUser;
  let governorateId: string;

  const get = (query: object = {}, user?: E2eUser) => {
    const req = ctx.http().get(URL).query({ governorateId, ...query })
      // supertest does not parse application/geo+json by itself.
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => done(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))));
      });
    return user ? req.set('Authorization', user.auth) : req;
  };

  beforeAll(async () => {
    ctx = await createE2eApp();
    editor = await ctx.createUser(Role.EDITOR);
    governorateId = (await ctx.createGovernorate()).id;
    const pendingSource = await ctx.createSource(PENDING);
    const at = { latitude: 32.2, longitude: 35.2 };

    // 1203 public villages: three database batches.
    await ctx.prisma.village.createMany({
      data: Array.from({ length: 1203 }, (_, i) => ({ id: randomUUID(), nameAr: `قرية ${i}`, governorateId, status: VERIFIED, ...at })),
    });
    await ctx.prisma.village.createMany({
      data: [
        { nameAr: 'بدون إحداثيات', governorateId, status: VERIFIED },
        { nameAr: 'معلقة', governorateId, status: PENDING, ...at },
        { nameAr: 'تاريخها غير موثق', governorateId, status: VERIFIED, historySourceId: pendingSource.id, ...at },
      ],
    });
  }, 30000);

  afterAll(() => ctx?.close(), 30000);

  it('streams every public village with coordinates to a visitor', async () => {
    const res = await get().expect(200);

    expect(res.headers['content-type']).toBe('application/geo+json; charset=utf-8');
    expect(res.headers['transfer-encoding']).toBe('chunked');
    expect(res.headers['content-length']).toBeUndefined();
    expect(res.body.type).toBe('FeatureCollection');
    expect(res.body.features).toHaveLength(1203);
    expect(new Set(res.body.features.map((f: { id: string }) => f.id)).size).toBe(1203);
    expect(res.body.features[0].geometry.coordinates).toEqual([35.2, 32.2]);
    expect(JSON.stringify(res.body)).not.toMatch(/PENDING|بدون إحداثيات|تاريخها غير موثق/);
  });

  it('ignores a status filter from a visitor', async () => {
    const res = await get({ status: PENDING }).expect(200);

    expect(res.body.features).toHaveLength(1203);
  });

  it('gives editors every status and the status filter', async () => {
    expect((await get({}, editor).expect(200)).body.features).toHaveLength(1205);

    const pending = await get({ status: PENDING }, editor).expect(200);
    expect(pending.body.features.map((f: { properties: { nameAr: string } }) => f.properties.nameAr)).toEqual(['معلقة']);
  });

  it('returns an empty collection, and 400 for a bad query', async () => {
    const empty = await get({ governorateId: randomUUID() }).expect(200);
    expect(empty.body).toEqual({ type: 'FeatureCollection', features: [] });

    await ctx.http().get(`${URL}?governorateId=x`).expect(400);
    await ctx.http().get(`${URL}?limit=10`).expect(400);
  });
});

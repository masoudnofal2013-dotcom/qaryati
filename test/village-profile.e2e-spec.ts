import { randomUUID } from 'node:crypto';

import {
  EconomicType, FacilityType, HeritageType, LandmarkType, Role, VerificationStatus,
} from '../src/generated/prisma/client';
import { createE2eApp, E2eContext, E2eUser } from './support/e2e-app';

const { VERIFIED, PENDING } = VerificationStatus;

describe('GET /villages/:id/profile (e2e)', () => {
  let ctx: E2eContext;
  let editor: E2eUser;
  let contributor: E2eUser;
  const villageId = randomUUID();
  const hiddenVillageId = randomUUID();

  const profile = (id: string, user?: E2eUser) => {
    const req = ctx.http().get(`/api/v1/villages/${id}/profile`);
    return user ? req.set('Authorization', user.auth) : req;
  };

  beforeAll(async () => {
    ctx = await createE2eApp();
    editor = await ctx.createUser(Role.EDITOR);
    contributor = await ctx.createUser(Role.CONTRIBUTOR);
    const governorate = await ctx.createGovernorate();
    const source = await ctx.createSource(VERIFIED);
    const pendingSource = await ctx.createSource(PENDING);
    const { prisma } = ctx;

    await prisma.village.create({
      data: { id: villageId, nameAr: 'قرية الملف', governorateId: governorate.id, status: VERIFIED },
    });
    await prisma.village.create({
      data: { id: hiddenVillageId, nameAr: 'قرية معلقة', governorateId: governorate.id, status: PENDING },
    });

    const base = { villageId, sourceId: source.id };
    // 11 public landmarks (more than one page), one pending, one with an unverified source.
    await prisma.landmark.createMany({
      data: [
        ...Array.from({ length: 11 }, (_, i) => ({
          ...base, name: `معلم ${String(i).padStart(2, '0')}`, type: LandmarkType.SPRING, status: VERIFIED,
        })),
        { ...base, name: 'pending landmark', type: LandmarkType.SPRING, status: PENDING },
        { ...base, sourceId: pendingSource.id, name: 'unsourced landmark', type: LandmarkType.SPRING, status: VERIFIED },
      ],
    });
    for (const status of [VERIFIED, PENDING]) {
      await prisma.heritageItem.create({ data: { ...base, status, name: `heritage ${status}`, type: HeritageType.CRAFT } });
      await prisma.economicActivity.create({ data: { ...base, status, name: `economy ${status}`, type: EconomicType.CROP } });
      await prisma.publicFacility.create({ data: { ...base, status, name: `facility ${status}`, type: FacilityType.SCHOOL } });
      await prisma.historicalEvent.create({ data: { ...base, status, title: `event ${status}`, description: 'x', year: 1900 } });
      await prisma.populationRecord.create({
        data: {
          ...base, status, year: status === VERIFIED ? 2007 : 2017, population: 100,
          submittedById: contributor.id,
          ...(status === VERIFIED ? { reviewedById: editor.id, reviewNote: 'checked', reviewedAt: new Date() } : {}),
        },
      });
    }
  }, 30000);

  afterAll(() => ctx?.close(), 30000);

  const sections = ['historicalEvents', 'heritageItems', 'economicActivities', 'publicFacilities'] as const;

  it.each(['visitor', 'contributor'])('gives a %s only public data, 10 per section with the total', async (who) => {
    const { body } = await profile(villageId, who === 'contributor' ? contributor : undefined).expect(200);

    expect(body.village.id).toBe(villageId);
    expect(body.landmarks.total).toBe(11);
    expect(body.landmarks.data).toHaveLength(10);
    for (const section of sections) {
      expect({ section, total: body[section].total }).toEqual({ section, total: 1 });
    }
    expect(body.population.total).toBe(1);
    expect(body.population.data[0].year).toBe(2007);
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/PENDING|submittedById|reviewedById|reviewNote|unsourced landmark/);
  });

  it('gives an editor every status, including review fields', async () => {
    const { body } = await profile(villageId, editor).expect(200);

    expect(body.landmarks.total).toBe(13);
    for (const section of sections) {
      expect({ section, total: body[section].total }).toEqual({ section, total: 2 });
    }
    expect(body.population.data.map((y: { year: number }) => y.year)).toEqual([2017, 2007]);
    expect(body.population.data[1].records[0].reviewNote).toBe('checked');
  });

  it('matches what the single-resource endpoints return to a visitor', async () => {
    const { body } = await profile(villageId).expect(200);
    const get = async (path: string) => (await ctx.http().get(`/api/v1${path}`).expect(200)).body;

    expect(body.village).toEqual(await get(`/villages/${villageId}`));
    expect(body.landmarks.data).toEqual((await get(`/villages/${villageId}/landmarks?limit=10`)).data);
    expect(body.heritageItems.data).toEqual((await get(`/villages/${villageId}/heritage-items?limit=10`)).data);
    expect(body.historicalEvents.data).toEqual((await get(`/villages/${villageId}/events?limit=10`)).data);
    expect(body.population.data).toEqual((await get(`/villages/${villageId}/population`)).years.reverse());
  });

  it('is 404 for a village that is not public, but not for an editor', async () => {
    await profile(hiddenVillageId).expect(404);
    await profile(hiddenVillageId, contributor).expect(404);
    await profile(hiddenVillageId, editor).expect(200);
    await profile(randomUUID(), editor).expect(404);
  });
});

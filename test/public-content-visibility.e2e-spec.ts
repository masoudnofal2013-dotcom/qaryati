import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/config/setup-app';
import { PrismaService } from '../src/database/prisma.service';
import {
  EconomicType, FacilityType, HeritageType, LandmarkType, Role,
  SourceType, VerificationStatus,
} from '../src/generated/prisma/client';

describe('Public content visibility (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const base = '/api/v1';
  const suffix = randomUUID();
  const villageId = randomUUID();
  const governorateId = randomUUID();
  const sourceId = randomUUID();
  const contentSourceId = randomUUID();
  const password = 'VisibilityTest@123456';
  const roles = [Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR] as const;
  const emails = roles.map(role => `${role.toLowerCase()}-${suffix}@test.local`);
  const tokens = new Map<Role, string>();
  const entries = [
    { route: 'landmarks', id: randomUUID() },
    { route: 'heritage-items', id: randomUUID() },
    { route: 'economic-activities', id: randomUUID() },
    { route: 'facilities', id: randomUUID() },
  ];

  beforeAll(async () => {
    if (process.env.NODE_ENV !== 'test' ||
        new URL(process.env.DATABASE_URL ?? '').pathname !== '/qaryati_test') {
      throw new Error('Visibility tests require qaryati_test');
    }
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    setupApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    for (const [i, role] of roles.entries()) {
      const email = emails[i];
      await request(app.getHttpServer()).post(`${base}/auth/register`)
        .send({ name: `Visibility Test ${role}`, email, password }).expect(201);
      await prisma.user.update({ where: { email }, data: { role } });
      const login = await request(app.getHttpServer()).post(`${base}/auth/login`)
        .send({ email, password });
      expect(login.body.accessToken).toBeTruthy();
      tokens.set(role, login.body.accessToken);
    }

    await prisma.governorate.create({ data: { id: governorateId, nameAr: `Test ${suffix}` } });
    await prisma.source.createMany({ data: [
      { id: sourceId, title: `History ${suffix}`, type: SourceType.BOOK, status: VerificationStatus.VERIFIED },
      { id: contentSourceId, title: `Content ${suffix}`, type: SourceType.BOOK, status: VerificationStatus.VERIFIED },
    ] });
    await prisma.village.create({ data: {
      id: villageId, nameAr: `Village ${suffix}`, governorateId,
      historySourceId: sourceId, historicalOverview: 'Test overview',
      status: VerificationStatus.VERIFIED,
    } });
    const common = { villageId, sourceId: contentSourceId, status: VerificationStatus.VERIFIED };
    await prisma.landmark.create({ data: { ...common, id: entries[0].id, name: 'Test landmark', type: LandmarkType.SPRING } });
    await prisma.heritageItem.create({ data: { ...common, id: entries[1].id, name: 'Test heritage', type: HeritageType.CRAFT } });
    await prisma.economicActivity.create({ data: { ...common, id: entries[2].id, name: 'Test economy', type: EconomicType.CROP } });
    await prisma.publicFacility.create({ data: { ...common, id: entries[3].id, name: 'Test facility', type: FacilityType.SCHOOL } });
  }, 30000);

  async function assertVisibility(publicVisible: boolean) {
    for (const role of [undefined, ...roles]) {
      const visible = publicVisible || role === Role.ADMIN || role === Role.EDITOR;
      const get = (path: string) => {
        const req = request(app.getHttpServer()).get(`${base}${path}`);
        return role ? req.set('Authorization', `Bearer ${tokens.get(role)}`) : req;
      };
      await get(`/villages/${villageId}`).expect(visible ? 200 : 404);
      for (const { route, id } of entries) {
        const list = await get(`/villages/${villageId}/${route}`).expect(200);
        expect(list.body.meta.total).toBe(visible ? 1 : 0);
        const detail = await get(`/${route}/${id}`).expect(visible ? 200 : 404);
        if (visible) expect(detail.body.id).toBe(id);
      }
    }
  }

  it('hides verified child content when the village history source becomes pending, and restores it when verified', async () => {
    await assertVisibility(true);
    await request(app.getHttpServer()).patch(`${base}/sources/${sourceId}`)
      .set('Authorization', `Bearer ${tokens.get(Role.ADMIN)}`)
      .send({ title: `Edited history ${suffix}` }).expect(200);
    const updated = await prisma.source.findUniqueOrThrow({ where: { id: sourceId } });
    expect(updated.status).toBe(VerificationStatus.PENDING);
    await assertVisibility(false);

    // Restore fixture status directly: the review endpoint itself is outside this test's scope.
    await prisma.source.update({ where: { id: sourceId }, data: { status: VerificationStatus.VERIFIED } });
    await assertVisibility(true);
  }, 30000);

  afterAll(async () => {
    try {
      if (prisma) {
        const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
        await prisma.$transaction(async tx => {
          await tx.auditLog.deleteMany({ where: { actorId: { in: users.map(user => user.id) } } });
          await tx.landmark.deleteMany({ where: { id: entries[0].id } });
          await tx.heritageItem.deleteMany({ where: { id: entries[1].id } });
          await tx.economicActivity.deleteMany({ where: { id: entries[2].id } });
          await tx.publicFacility.deleteMany({ where: { id: entries[3].id } });
          await tx.village.deleteMany({ where: { id: villageId } });
          await tx.source.deleteMany({ where: { id: { in: [sourceId, contentSourceId] } } });
          await tx.governorate.deleteMany({ where: { id: governorateId } });
          await tx.user.deleteMany({ where: { email: { in: emails } } });
        });
      }
    } finally {
      if (app) await app.close();
    }
  }, 30000);
});

import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

import { AppModule } from '../../src/app.module';
import { RateLimitService } from '../../src/common/rate-limit/rate-limit.service';
import { setupApp } from '../../src/config/setup-app';
import { PrismaService } from '../../src/database/prisma.service';
import { Role, SourceType, VerificationStatus } from '../../src/generated/prisma/client';

export interface E2eUser {
  id: string;
  role: Role;
  auth: string;
}

/**
 * The whole application on the real test database, for the feature e2e tests.
 *
 * The rate limiter is replaced because these tests do not exercise it (rate-limit.e2e-spec.ts
 * does), so they need PostgreSQL only. Everything else is the production wiring.
 */
export async function createE2eApp() {
  if (
    process.env.NODE_ENV !== 'test' ||
    new URL(process.env.DATABASE_URL ?? '').pathname !== '/qaryati_test'
  ) {
    throw new Error('These tests require the qaryati_test database');
  }

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(RateLimitService)
    .useValue({})
    .compile();
  const app: INestApplication = moduleRef.createNestApplication();
  setupApp(app);
  await app.init();

  const prisma = app.get(PrismaService);
  const jwt = app.get(JwtService, { strict: false });
  const userIds: string[] = [];
  const governorateIds: string[] = [];
  const sourceIds: string[] = [];

  return {
    app,
    prisma,
    http: () => request(app.getHttpServer()),

    async createUser(role: Role): Promise<E2eUser> {
      const id = randomUUID();
      await prisma.user.create({
        data: { id, role, name: `E2E ${role}`, email: `${id}@test.local`, passwordHash: 'not-used' },
      });
      userIds.push(id);
      return { id, role, auth: `Bearer ${jwt.sign({ sub: id })}` };
    },

    async createGovernorate() {
      const id = randomUUID();
      governorateIds.push(id);
      return prisma.governorate.create({ data: { id, nameAr: `محافظة ${id}`, nameEn: `Governorate ${id}` } });
    },

    /** For sources a test creates through the API. */
    trackSource(id: string) {
      sourceIds.push(id);
    },

    async createSource(status: VerificationStatus = VerificationStatus.VERIFIED) {
      const source = await prisma.source.create({
        data: { title: `E2E source ${randomUUID()}`, type: SourceType.BOOK, status },
      });
      sourceIds.push(source.id);
      return source;
    },

    /** Deletes only what this app instance created (directly or through the API). */
    async close() {
      try {
        const village = { governorateId: { in: governorateIds } };
        const child = { village };
        await prisma.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
        await prisma.populationRecord.deleteMany({ where: child });
        await prisma.historicalEvent.deleteMany({ where: child });
        await prisma.landmark.deleteMany({ where: child });
        await prisma.heritageItem.deleteMany({ where: child });
        await prisma.economicActivity.deleteMany({ where: child });
        await prisma.publicFacility.deleteMany({ where: child });
        await prisma.villageName.deleteMany({ where: child });
        await prisma.nearbyPlace.deleteMany({ where: child });
        await prisma.village.deleteMany({ where: village });
        await prisma.source.deleteMany({ where: { id: { in: sourceIds } } });
        await prisma.governorate.deleteMany({ where: { id: { in: governorateIds } } });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      } finally {
        await app.close();
      }
    },
  };
}

export type E2eContext = Awaited<ReturnType<typeof createE2eApp>>;

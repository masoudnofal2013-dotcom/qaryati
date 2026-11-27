import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { setupApp } from '../src/config/setup-app';
import { PrismaService } from '../src/database/prisma.service';
import { Role } from '../src/generated/prisma/client';

describe('Security (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  let adminId: string;
  let contributorId: string;

  let adminToken: string;
  let contributorToken: string;

  const suffix = randomUUID();

  const adminEmail = `admin-${suffix}@test.local`;
  const contributorEmail = `user-${suffix}@test.local`;

  const password = 'SecurityTest@123456';
  const base = '/api/v1';

  beforeAll(async () => {
    // Protect the development database.
    if (
      process.env.NODE_ENV !== 'test' ||
      new URL(process.env.DATABASE_URL ?? '').pathname !== '/qaryati_test'
    ) {
      throw new Error('Security tests require qaryati_test');
    }

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();

    setupApp(app);

    await app.init();

    prisma = app.get(PrismaService);

    await request(app.getHttpServer())
      .post(`${base}/auth/register`)
      .send({
        name: 'Security Test Admin',
        email: adminEmail,
        password,
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`${base}/auth/register`)
      .send({
        name: 'Security Test Contributor',
        email: contributorEmail,
        password,
      })
      .expect(201);

    const admin = await prisma.user.update({
      where: { email: adminEmail },
      data: { role: Role.ADMIN },
    });

    const contributor = await prisma.user.findUniqueOrThrow({
      where: { email: contributorEmail },
    });

    adminId = admin.id;
    contributorId = contributor.id;

    const adminLogin = await request(app.getHttpServer())
      .post(`${base}/auth/login`)
      .send({ email: adminEmail, password });

    const contributorLogin = await request(app.getHttpServer())
      .post(`${base}/auth/login`)
      .send({ email: contributorEmail, password });

    adminToken = adminLogin.body.accessToken;
    contributorToken = contributorLogin.body.accessToken;

    expect(adminToken).toBeTruthy();
    expect(contributorToken).toBeTruthy();
  });

  afterAll(async () => {
    try {
      if (prisma) {
        const users = await prisma.user.findMany({
          where: {
            email: {
              in: [adminEmail, contributorEmail],
            },
          },
          select: { id: true },
        });

        const ids = users.map((user) => user.id);

        await prisma.$transaction(async (tx) => {
          await tx.auditLog.deleteMany({
            where: {
              OR: [
                { actorId: { in: ids } },
                {
                  entityType: 'User',
                  entityId: { in: ids },
                },
              ],
            },
          });

          await tx.user.deleteMany({
            where: { id: { in: ids } },
          });
        });
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  it('stores hashed passwords and assigns CONTRIBUTOR by default', async () => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: contributorId },
    });

    expect(user.role).toBe(Role.CONTRIBUTOR);
    expect(user.passwordHash).not.toBe(password);
    expect(user.passwordHash).toMatch(/^\$2[aby]\$/);
  });

  it('rejects duplicate registration', async () => {
    await request(app.getHttpServer())
      .post(`${base}/auth/register`)
      .send({
        name: 'Duplicate User',
        email: contributorEmail,
        password,
      })
      .expect(409);
  });

  it('rejects attempts to register as ADMIN', async () => {
    await request(app.getHttpServer())
      .post(`${base}/auth/register`)
      .send({
        name: 'Invalid Admin',
        email: contributorEmail,
        password,
        role: 'ADMIN',
      })
      .expect(400);
  });

  it('rejects incorrect passwords', async () => {
    await request(app.getHttpServer())
      .post(`${base}/auth/login`)
      .send({
        email: contributorEmail,
        password: 'IncorrectPassword',
      })
      .expect(401);
  });

  it('rejects requests without a token', async () => {
    await request(app.getHttpServer()).get(`${base}/auth/me`).expect(401);
  });

  it('rejects invalid JWT tokens', async () => {
    await request(app.getHttpServer())
      .get(`${base}/auth/me`)
      .set('Authorization', 'Bearer invalid-token')
      .expect(401);
  });

  it('rejects spoofed user identity headers', async () => {
    await request(app.getHttpServer())
      .get(`${base}/users`)
      .set('X-User-ID', adminId)
      .expect(401);
  });

  it('returns the authenticated user without passwordHash', async () => {
    const response = await request(app.getHttpServer())
      .get(`${base}/auth/me`)
      .set('Authorization', `Bearer ${contributorToken}`)
      .expect(200);

    expect(response.body.id).toBe(contributorId);
    expect(response.body.role).toBe(Role.CONTRIBUTOR);
    expect(response.body.passwordHash).toBeUndefined();
    expect(response.body.password).toBeUndefined();
  });

  it('denies contributor access to user management', async () => {
    await request(app.getHttpServer())
      .get(`${base}/users`)
      .set('Authorization', `Bearer ${contributorToken}`)
      .expect(403);
  });

  it('allows ADMIN to access user management', async () => {
    const response = await request(app.getHttpServer())
      .get(`${base}/users/${contributorId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(response.body.id).toBe(contributorId);
    expect(response.body.passwordHash).toBeUndefined();
  });

  it('returns standardized errors with matching Request IDs', async () => {
    const response = await request(app.getHttpServer())
      .get(`${base}/users`)
      .set('X-Request-ID', 'fake-id')
      .expect(401);

    expect(response.body.code).toBe('UNAUTHORIZED');
    expect(response.body.statusCode).toBe(401);

    expect(response.body.requestId).toBe(response.headers['x-request-id']);

    expect(response.body.requestId).not.toBe('fake-id');
  });

  it('enforces updated roles and rejects disabled accounts', async () => {
    try {
      await prisma.user.update({
        where: { id: contributorId },
        data: { role: Role.EDITOR },
      });

      const response = await request(app.getHttpServer())
        .get(`${base}/auth/me`)
        .set('Authorization', `Bearer ${contributorToken}`)
        .expect(200);

      expect(response.body.role).toBe(Role.EDITOR);

      await prisma.user.update({
        where: { id: contributorId },
        data: { isActive: false },
      });

      await request(app.getHttpServer())
        .get(`${base}/auth/me`)
        .set('Authorization', `Bearer ${contributorToken}`)
        .expect(401);

      await request(app.getHttpServer())
        .post(`${base}/auth/login`)
        .send({ email: contributorEmail, password })
        .expect(401);
    } finally {
      await prisma.user.update({
        where: { id: contributorId },
        data: {
          role: Role.CONTRIBUTOR,
          isActive: true,
        },
      });
    }
  });
  it('prevents contributors from changing user roles', async () => {
    await request(app.getHttpServer())
      .patch(`${base}/users/${contributorId}/role`)
      .set('Authorization', `Bearer ${contributorToken}`)
      .send({ role: Role.ADMIN })
      .expect(403);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: contributorId },
    });

    expect(user.role).toBe(Role.CONTRIBUTOR);
  });

  it('prevents admins from changing their own role or status', async () => {
    try {
      await request(app.getHttpServer())
        .patch(`${base}/users/${adminId}/role`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: Role.CONTRIBUTOR })
        .expect(403);

      await request(app.getHttpServer())
        .patch(`${base}/users/${adminId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(403);
    } finally {
      await prisma.user.update({
        where: { id: adminId },
        data: {
          role: Role.ADMIN,
          isActive: true,
        },
      });
    }
  });

  it('allows admins to change roles and records an audit log', async () => {
    try {
      const response = await request(app.getHttpServer())
        .patch(`${base}/users/${contributorId}/role`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ role: Role.EDITOR })
        .expect(200);

      expect(response.body.role).toBe(Role.EDITOR);
      expect(response.body.passwordHash).toBeUndefined();

      const audit = await prisma.auditLog.findFirst({
        where: {
          actorId: adminId,
          entityType: 'User',
          entityId: contributorId,
          action: 'UPDATE',
          requestId: response.headers['x-request-id'],
        },
      });

      expect(audit).not.toBeNull();

      expect(audit?.before).toMatchObject({
        role: Role.CONTRIBUTOR,
      });

      expect(audit?.after).toMatchObject({
        role: Role.EDITOR,
      });

      expect(audit?.requestId).toBe(response.headers['x-request-id']);

      expect(JSON.stringify(audit)).not.toContain(password);
    } finally {
      await prisma.user.update({
        where: { id: contributorId },
        data: { role: Role.CONTRIBUTOR },
      });
    }
  });

  it('allows admins to disable users and records an audit log', async () => {
    try {
      const response = await request(app.getHttpServer())
        .patch(`${base}/users/${contributorId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false })
        .expect(200);

      expect(response.body.isActive).toBe(false);

      await request(app.getHttpServer())
        .get(`${base}/auth/me`)
        .set('Authorization', `Bearer ${contributorToken}`)
        .expect(401);

      const audit = await prisma.auditLog.findFirst({
        where: {
          actorId: adminId,
          entityType: 'User',
          entityId: contributorId,
          action: 'UPDATE',
          requestId: response.headers['x-request-id'],
        },
      });

      expect(audit).not.toBeNull();

      expect(audit?.before).toMatchObject({
        isActive: true,
      });

      expect(audit?.after).toMatchObject({
        isActive: false,
      });
    } finally {
      await prisma.user.update({
        where: { id: contributorId },
        data: { isActive: true },
      });
    }
  });
});

import { INestApplication, Type } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';

import { setupApp } from '../../config/setup-app';
import { PrismaService } from '../../database/prisma.service';
import { Role } from '../../generated/prisma/client';
import { JwtAuthGuard } from '../guards/jwt-auth.guard';
import { RolesGuard } from '../guards/roles.guard';

/**
 * Test helper for permission tests (used only by *.permissions.spec.ts).
 *
 * Boots one controller over HTTP with the real global guards (JwtAuthGuard + RolesGuard),
 * the real ValidationPipe and /api/v1 prefix, and a mocked service. Only the user lookup
 * in PrismaService is faked, so the tests check the actual access rules end to end.
 */
export const TEST_USERS = {
  admin: { id: 'aaaaaaaa-0000-4000-8000-000000000001', role: Role.ADMIN, isActive: true },
  editor: { id: 'aaaaaaaa-0000-4000-8000-000000000002', role: Role.EDITOR, isActive: true },
  contributor: {
    id: 'aaaaaaaa-0000-4000-8000-000000000003',
    role: Role.CONTRIBUTOR,
    isActive: true,
  },
  disabledEditor: {
    id: 'aaaaaaaa-0000-4000-8000-000000000004',
    role: Role.EDITOR,
    isActive: false,
  },
} as const;

export type TestUser = keyof typeof TEST_USERS;

export interface PermissionTestApp {
  app: INestApplication;
  /** Authorization header value for a test user. */
  bearer: (user: TestUser) => string;
}

export async function createPermissionTestApp(
  controller: Type<unknown>,
  serviceToken: Type<unknown>,
  service: object,
): Promise<PermissionTestApp> {
  const users = Object.values(TEST_USERS);
  const prisma = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const user = users.find((u) => u.id === where.id);
        return user ? { ...user, name: 'Test user', email: `${user.id}@test.local` } : null;
      },
    },
  };

  const moduleRef = await Test.createTestingModule({
    imports: [
      JwtModule.register({
        secret: 'permission-tests-only-secret',
        signOptions: { expiresIn: 300 },
      }),
    ],
    controllers: [controller],
    providers: [
      { provide: serviceToken, useValue: service },
      { provide: PrismaService, useValue: prisma },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
      { provide: APP_GUARD, useClass: RolesGuard },
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  setupApp(app);
  await app.init();

  const jwt = moduleRef.get(JwtService);
  const bearer = (user: TestUser) => `Bearer ${jwt.sign({ sub: TEST_USERS[user].id })}`;

  return { app, bearer };
}

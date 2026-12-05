import { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { createPermissionTestApp, TestUser } from '../../common/testing/permission-test-app';
import { VillageProfileController } from './village-profile.controller';
import { VillageProfileService } from './village-profile.service';

const VILLAGE_ID = '44444444-4444-4444-8444-444444444444';
const URL = `/api/v1/villages/${VILLAGE_ID}/profile`;

describe('VillageProfileController permissions', () => {
  let app: INestApplication;
  let bearer: (user: TestUser) => string;
  const service = { getProfile: jest.fn() };

  beforeAll(async () => {
    ({ app, bearer } = await createPermissionTestApp(VillageProfileController, VillageProfileService, service));
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    service.getProfile.mockResolvedValue({});
  });

  const get = (user?: TestUser, url = URL) => {
    const req = request(app.getHttpServer()).get(url);
    return user ? req.set('Authorization', bearer(user)) : req;
  };

  it.each([undefined, 'contributor'] as const)('%s only gets public data', async (user) => {
    await get(user).expect(200);
    expect(service.getProfile).toHaveBeenCalledWith(VILLAGE_ID, true);
  });

  it.each(['editor', 'admin'] as const)('an %s sees every status', async (user) => {
    await get(user).expect(200);
    expect(service.getProfile).toHaveBeenCalledWith(VILLAGE_ID, false);
  });

  it('rejects a disabled account and a malformed id', async () => {
    await get('disabledEditor').expect(401);
    await get(undefined, '/api/v1/villages/not-a-uuid/profile').expect(400);
    expect(service.getProfile).not.toHaveBeenCalled();
  });
});

import { INestApplication } from '@nestjs/common';
import request from 'supertest';

import {
  createPermissionTestApp,
  TEST_USERS,
  TestUser,
} from '../../common/testing/permission-test-app';
import { NearbyPlacesController } from './nearby-places.controller';
import { NearbyPlacesService } from './nearby-places.service';

const VILLAGE_ID = '44444444-4444-4444-8444-444444444444';
const PLACE_ID = '77777777-7777-4777-8777-777777777777';
const BASE = `/api/v1/villages/${VILLAGE_ID}/nearby`;

describe('NearbyPlacesController permissions', () => {
  let app: INestApplication;
  let bearer: (user: TestUser) => string;

  const service = {
    list: jest.fn(),
    add: jest.fn(),
    review: jest.fn(),
    remove: jest.fn(),
  };

  beforeAll(async () => {
    ({ app, bearer } = await createPermissionTestApp(
      NearbyPlacesController,
      NearbyPlacesService,
      service,
    ));
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    service.list.mockResolvedValue([]);
    service.add.mockResolvedValue({ id: PLACE_ID });
    service.review.mockResolvedValue({ id: PLACE_ID });
    service.remove.mockResolvedValue(undefined);
  });

  const http = () => request(app.getHttpServer());
  const as = (req: request.Test, user?: TestUser) =>
    user ? req.set('Authorization', bearer(user)) : req;

  it.each([
    ['a visitor', undefined, true],
    ['a contributor', 'contributor', true],
    ['an editor', 'editor', false],
  ] as const)('%s listing nearby places -> verifiedOnly=%s', async (_label, user, verifiedOnly) => {
    await as(http().get(BASE), user).expect(200);
    expect(service.list).toHaveBeenCalledWith(VILLAGE_ID, verifiedOnly);
  });

  it.each([
    [`/${PLACE_ID}/verify`, {}],
    [`/${PLACE_ID}/reject`, { note: 'wrong distance' }],
  ])('contributor PATCH %s -> 403, anonymous -> 401', async (path, body) => {
    await http().patch(BASE + path).send(body).expect(401);
    await as(http().patch(BASE + path), 'contributor').send(body).expect(403);
    expect(service.review).not.toHaveBeenCalled();
  });

  it('an editor can verify a nearby place; the reviewer id comes from the JWT', async () => {
    await as(http().patch(`${BASE}/${PLACE_ID}/verify`), 'editor').send({}).expect(200);
    expect(service.review).toHaveBeenCalledWith(
      VILLAGE_ID,
      PLACE_ID,
      'VERIFIED',
      TEST_USERS.editor.id,
      {},
    );
  });

  it('an admin can reject a nearby place with a reason', async () => {
    await as(http().patch(`${BASE}/${PLACE_ID}/reject`), 'admin')
      .send({ note: 'wrong distance' })
      .expect(200);
    expect(service.review).toHaveBeenCalledWith(
      VILLAGE_ID,
      PLACE_ID,
      'REJECTED',
      TEST_USERS.admin.id,
      { note: 'wrong distance' },
    );
  });

  it('rejecting without a reason -> 400', async () => {
    await as(http().patch(`${BASE}/${PLACE_ID}/reject`), 'editor').send({}).expect(400);
    expect(service.review).not.toHaveBeenCalled();
  });

  it('a contributor cannot add nearby places; an editor can', async () => {
    const body = { nameAr: 'نابلس', type: 'CITY' };
    await as(http().post(BASE), 'contributor').send(body).expect(403);
    await as(http().post(BASE), 'editor').send(body).expect(201);
    expect(service.add).toHaveBeenCalledWith(VILLAGE_ID, body, TEST_USERS.editor.id);
  });

  it('only an admin can delete a nearby place', async () => {
    await as(http().delete(`${BASE}/${PLACE_ID}`), 'editor').expect(403);
    await as(http().delete(`${BASE}/${PLACE_ID}`), 'admin').expect(204);
    expect(service.remove).toHaveBeenCalledWith(VILLAGE_ID, PLACE_ID, TEST_USERS.admin.id);
  });
});

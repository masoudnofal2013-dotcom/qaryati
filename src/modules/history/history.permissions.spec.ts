import { INestApplication } from '@nestjs/common';
import request from 'supertest';

import {
  createPermissionTestApp,
  TEST_USERS,
  TestUser,
} from '../../common/testing/permission-test-app';
import { HistoryController } from './history.controller';
import { HistoryService } from './history.service';

const VILLAGE_ID = '11111111-1111-4111-8111-111111111111';
const EVENT_ID = '33333333-3333-4333-8333-333333333333';
const SOURCE_ID = '22222222-2222-4222-8222-222222222222';
const BASE = '/api/v1';

describe('HistoryController permissions', () => {
  let app: INestApplication;
  let bearer: (user: TestUser) => string;

  const service = {
    create: jest.fn(),
    getTimeline: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    verify: jest.fn(),
    reject: jest.fn(),
  };

  beforeAll(async () => {
    ({ app, bearer } = await createPermissionTestApp(HistoryController, HistoryService, service));
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    for (const fn of Object.values(service)) {
      fn.mockResolvedValue({ id: EVENT_ID });
    }
    service.getTimeline.mockResolvedValue({ data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 0 } });
  });

  const http = () => request(app.getHttpServer());
  const validEvent = {
    sourceId: SOURCE_ID,
    title: 'First school opened',
    description: 'The first school opened in the village.',
    year: 1950,
  };

  it.each([
    ['POST', `/villages/${VILLAGE_ID}/events`],
    ['PATCH', `/events/${EVENT_ID}`],
    ['PATCH', `/events/${EVENT_ID}/verify`],
    ['PATCH', `/events/${EVENT_ID}/reject`],
  ])('%s %s without a token -> 401', async (method, path) => {
    const req = method === 'POST' ? http().post(BASE + path) : http().patch(BASE + path);
    await req.send({}).expect(401);
  });

  it('ignores the old x-user-id header', async () => {
    await http()
      .post(`${BASE}/villages/${VILLAGE_ID}/events`)
      .set('x-user-id', TEST_USERS.admin.id)
      .send(validEvent)
      .expect(401);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('lets a contributor add an event, using the id from the JWT', async () => {
    await http()
      .post(`${BASE}/villages/${VILLAGE_ID}/events`)
      .set('Authorization', bearer('contributor'))
      .send(validEvent)
      .expect(201);
    expect(service.create).toHaveBeenCalledWith(VILLAGE_ID, validEvent, TEST_USERS.contributor.id);
  });

  it.each([
    [`/events/${EVENT_ID}`, { title: 'x' }],
    [`/events/${EVENT_ID}/verify`, {}],
    [`/events/${EVENT_ID}/reject`, { note: 'wrong' }],
  ])('contributor cannot PATCH %s -> 403', async (path, body) => {
    await http().patch(BASE + path).set('Authorization', bearer('contributor')).send(body).expect(403);
    expect(service.update).not.toHaveBeenCalled();
    expect(service.verify).not.toHaveBeenCalled();
    expect(service.reject).not.toHaveBeenCalled();
  });

  it.each(['editor', 'admin'] as const)('%s can reject with a reason', async (user) => {
    await http()
      .patch(`${BASE}/events/${EVENT_ID}/reject`)
      .set('Authorization', bearer(user))
      .send({ note: 'No reliable source' })
      .expect(200);
    expect(service.reject).toHaveBeenCalledWith(
      EVENT_ID,
      TEST_USERS[user].id,
      'No reliable source',
      undefined,
    );
  });

  it('requires a reason to reject', async () => {
    await http()
      .patch(`${BASE}/events/${EVENT_ID}/reject`)
      .set('Authorization', bearer('editor'))
      .send({})
      .expect(400);
  });

  it('a disabled editor cannot verify', async () => {
    await http()
      .patch(`${BASE}/events/${EVENT_ID}/verify`)
      .set('Authorization', bearer('disabledEditor'))
      .send({})
      .expect(401);
  });

  it.each([
    ['a visitor', undefined, true],
    ['a contributor', 'contributor', true],
    ['an editor', 'editor', false],
    ['an admin', 'admin', false],
  ] as const)('%s reading the timeline -> verifiedOnly=%s', async (_label, user, verifiedOnly) => {
    const req = http().get(`${BASE}/villages/${VILLAGE_ID}/events`);
    if (user) req.set('Authorization', bearer(user));
    await req.expect(200);
    expect(service.getTimeline).toHaveBeenCalledWith(VILLAGE_ID, expect.anything(), verifiedOnly);
  });

  it('a visitor reading one event goes through the public filter', async () => {
    await http().get(`${BASE}/events/${EVENT_ID}`).expect(200);
    expect(service.findOne).toHaveBeenCalledWith(EVENT_ID, true);
  });
});

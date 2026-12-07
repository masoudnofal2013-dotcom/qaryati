import { INestApplication } from '@nestjs/common';
import request from 'supertest';

import {
  createPermissionTestApp,
  TEST_USERS,
  TestUser,
} from '../../common/testing/permission-test-app';
import { SourcesController } from './sources.controller';
import { SourcesService } from './sources.service';

const SOURCE_ID = '22222222-2222-4222-8222-222222222222';
const BASE = '/api/v1';

describe('SourcesController permissions', () => {
  let app: INestApplication;
  let bearer: (user: TestUser) => string;

  const service = {
    create: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    verify: jest.fn(),
    reject: jest.fn(),
    remove: jest.fn(),
  };

  beforeAll(async () => {
    ({ app, bearer } = await createPermissionTestApp(SourcesController, SourcesService, service));
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    for (const fn of Object.values(service)) {
      fn.mockResolvedValue({ id: SOURCE_ID });
    }
    service.remove.mockResolvedValue(undefined);
    service.findAll.mockResolvedValue({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } });
  });

  const http = () => request(app.getHttpServer());

  it('anonymous users cannot create sources', async () => {
    await http().post(`${BASE}/sources`).send({ title: 'Census', type: 'BOOK' }).expect(401);
    expect(service.create).not.toHaveBeenCalled();
  });

  it('a contributor can create a source, using the id from the JWT', async () => {
    await http()
      .post(`${BASE}/sources`)
      .set('Authorization', bearer('contributor'))
      .send({ title: 'Census', type: 'OFFICIAL_STATISTICS' })
      .expect(201);
    expect(service.create).toHaveBeenCalledWith(
      { title: 'Census', type: 'OFFICIAL_STATISTICS' },
      TEST_USERS.contributor.id,
    );
  });

  it.each([
    [`/sources/${SOURCE_ID}`, { title: 'x' }],
    [`/sources/${SOURCE_ID}/verify`, {}],
    [`/sources/${SOURCE_ID}/reject`, { note: 'unreliable' }],
  ])('contributor cannot PATCH %s -> 403', async (path, body) => {
    await http().patch(BASE + path).set('Authorization', bearer('contributor')).send(body).expect(403);
  });

  it('only an admin can delete a source', async () => {
    await http()
      .delete(`${BASE}/sources/${SOURCE_ID}`)
      .set('Authorization', bearer('editor'))
      .expect(403);
    expect(service.remove).not.toHaveBeenCalled();

    await http()
      .delete(`${BASE}/sources/${SOURCE_ID}`)
      .set('Authorization', bearer('admin'))
      .expect(204);
    expect(service.remove).toHaveBeenCalledWith(SOURCE_ID, TEST_USERS.admin.id);
  });

  it('an editor can verify; reviewer id comes from the JWT', async () => {
    await http()
      .patch(`${BASE}/sources/${SOURCE_ID}/verify`)
      .set('Authorization', bearer('editor'))
      .send({})
      .expect(200);
    expect(service.verify).toHaveBeenCalledWith(SOURCE_ID, TEST_USERS.editor.id, undefined, undefined);
  });

  it.each([
    ['a visitor', undefined],
    ['a contributor', 'contributor'],
  ] as const)('%s only lists verified sources, even when asking for PENDING', async (_label, user) => {
    const req = http().get(`${BASE}/sources?status=PENDING`);
    if (user) req.set('Authorization', bearer(user));
    await req.expect(200);
    expect(service.findAll).toHaveBeenCalledWith(expect.objectContaining({ status: 'VERIFIED' }));
  });

  it('an editor can list pending sources', async () => {
    await http()
      .get(`${BASE}/sources?status=PENDING`)
      .set('Authorization', bearer('editor'))
      .expect(200);
    expect(service.findAll).toHaveBeenCalledWith(expect.objectContaining({ status: 'PENDING' }));
  });

  it('a visitor reading one source goes through the public filter', async () => {
    await http().get(`${BASE}/sources/${SOURCE_ID}`).expect(200);
    expect(service.findOne).toHaveBeenCalledWith(SOURCE_ID, true);
  });
});

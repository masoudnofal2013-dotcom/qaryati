import { INestApplication } from '@nestjs/common';
import request from 'supertest';

import {
  createPermissionTestApp,
  TEST_USERS,
  TestUser,
} from '../../common/testing/permission-test-app';
import { VillagesController } from './villages.controller';
import { VillagesService } from './villages.service';

const VILLAGE_ID = '44444444-4444-4444-8444-444444444444';
const NAME_ID = '66666666-6666-4666-8666-666666666666';
const GOV_ID = '11111111-1111-4111-8111-111111111111';
const BASE = '/api/v1';

describe('VillagesController permissions', () => {
  let app: INestApplication;
  let bearer: (user: TestUser) => string;

  const service = {
    findAll: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    geocode: jest.fn(),
    review: jest.fn(),
    listNames: jest.fn(),
    addName: jest.fn(),
    reviewName: jest.fn(),
    removeName: jest.fn(),
  };

  beforeAll(async () => {
    ({ app, bearer } = await createPermissionTestApp(VillagesController, VillagesService, service));
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    for (const fn of Object.values(service)) {
      fn.mockResolvedValue({ id: VILLAGE_ID });
    }
    service.remove.mockResolvedValue(undefined);
    service.removeName.mockResolvedValue(undefined);
    service.listNames.mockResolvedValue([]);
    service.findAll.mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  const http = () => request(app.getHttpServer());
  const as = (req: request.Test, user?: TestUser) =>
    user ? req.set('Authorization', bearer(user)) : req;

  describe('reading', () => {
    it.each([
      ['a visitor', undefined],
      ['a contributor', 'contributor'],
    ] as const)(
      '%s searching (raw SQL path) only gets verified villages and names, even when asking for PENDING',
      async (_label, user) => {
        await as(http().get(`${BASE}/villages?search=Bethaven&status=PENDING`), user).expect(200);
        expect(service.findAll).toHaveBeenCalledWith(
          expect.objectContaining({ search: 'Bethaven', status: 'PENDING' }),
          true, // verifiedOnly: the service forces VERIFIED and filters VillageName too
        );
      },
    );

    it.each(['editor', 'admin'] as const)('an %s can search pending content', async (user) => {
      await as(http().get(`${BASE}/villages?search=Bethaven&status=PENDING`), user).expect(200);
      expect(service.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'PENDING' }),
        false,
      );
    });

    it.each([
      [`/villages/${VILLAGE_ID}`, 'findOne'],
      [`/villages/${VILLAGE_ID}/names`, 'listNames'],
    ] as const)('a visitor reading %s goes through the public filter', async (path, method) => {
      await http().get(BASE + path).expect(200);
      expect(service[method]).toHaveBeenCalledWith(VILLAGE_ID, true);
    });

    it('an editor reading a village sees pending content', async () => {
      await as(http().get(`${BASE}/villages/${VILLAGE_ID}`), 'editor').expect(200);
      expect(service.findOne).toHaveBeenCalledWith(VILLAGE_ID, false);
    });

    it('a disabled editor is refused even on public routes', async () => {
      await as(http().get(`${BASE}/villages`), 'disabledEditor').expect(401);
      expect(service.findAll).not.toHaveBeenCalled();
    });
  });

  describe('verify / reject', () => {
    const reviewRoutes = [
      [`/villages/${VILLAGE_ID}/verify`, {}],
      [`/villages/${VILLAGE_ID}/reject`, { note: 'wrong governorate' }],
      [`/villages/${VILLAGE_ID}/names/${NAME_ID}/verify`, {}],
      [`/villages/${VILLAGE_ID}/names/${NAME_ID}/reject`, { note: 'no source' }],
    ] as const;

    it.each(reviewRoutes)('anonymous PATCH %s -> 401', async (path, body) => {
      await http().patch(BASE + path).send(body).expect(401);
    });

    it.each(reviewRoutes)('contributor PATCH %s -> 403', async (path, body) => {
      await as(http().patch(BASE + path), 'contributor').send(body).expect(403);
      expect(service.review).not.toHaveBeenCalled();
      expect(service.reviewName).not.toHaveBeenCalled();
    });

    it.each(['editor', 'admin'] as const)(
      'an %s can verify a village; the reviewer id comes from the JWT',
      async (user) => {
        await as(http().patch(`${BASE}/villages/${VILLAGE_ID}/verify`), user)
          .send({ note: 'checked', expectedUpdatedAt: '2026-11-20T10:00:00.000Z' })
          .expect(200);
        expect(service.review).toHaveBeenCalledWith(VILLAGE_ID, 'VERIFIED', TEST_USERS[user].id, {
          note: 'checked',
          expectedUpdatedAt: '2026-11-20T10:00:00.000Z',
        });
      },
    );

    it('an editor can reject a village name', async () => {
      await as(http().patch(`${BASE}/villages/${VILLAGE_ID}/names/${NAME_ID}/reject`), 'editor')
        .send({ note: 'no source' })
        .expect(200);
      expect(service.reviewName).toHaveBeenCalledWith(
        VILLAGE_ID,
        NAME_ID,
        'REJECTED',
        TEST_USERS.editor.id,
        { note: 'no source' },
      );
    });

    it.each([
      [`/villages/${VILLAGE_ID}/reject`, {}, 'reject without a reason'],
      [`/villages/${VILLAGE_ID}/verify`, { expectedUpdatedAt: 'yesterday' }, 'a bad version stamp'],
      [`/villages/${VILLAGE_ID}/verify`, { reviewerId: TEST_USERS.admin.id }, 'a reviewer id in the body'],
      [`/villages/${VILLAGE_ID}/verify`, { status: 'VERIFIED' }, 'a status in the body'],
    ])('PATCH %s with %j -> 400 (%s)', async (path, body, _reason) => {
      await as(http().patch(BASE + path), 'editor').send(body).expect(400);
      expect(service.review).not.toHaveBeenCalled();
    });
  });

  describe('writing', () => {
    it('anonymous users cannot create villages', async () => {
      await http().post(`${BASE}/villages`).send({ nameAr: 'بيتين', governorateId: GOV_ID }).expect(401);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('a contributor cannot create, edit or geocode villages', async () => {
      await as(http().post(`${BASE}/villages`), 'contributor')
        .send({ nameAr: 'بيتين', governorateId: GOV_ID })
        .expect(403);
      await as(http().patch(`${BASE}/villages/${VILLAGE_ID}`), 'contributor')
        .send({ nameEn: 'Beitin' })
        .expect(403);
      await as(http().post(`${BASE}/villages/${VILLAGE_ID}/geocode`), 'contributor').expect(403);
      expect(service.create).not.toHaveBeenCalled();
      expect(service.update).not.toHaveBeenCalled();
      expect(service.geocode).not.toHaveBeenCalled();
    });

    it('an edit cannot set the status itself (it must go through verify)', async () => {
      await as(http().patch(`${BASE}/villages/${VILLAGE_ID}`), 'editor')
        .send({ nameEn: 'Beitin', status: 'VERIFIED' })
        .expect(400);
      expect(service.update).not.toHaveBeenCalled();
    });

    it('an editor can geocode a village', async () => {
      await as(http().post(`${BASE}/villages/${VILLAGE_ID}/geocode?overwrite=true`), 'editor').expect(201);
      expect(service.geocode).toHaveBeenCalledWith(VILLAGE_ID, true, TEST_USERS.editor.id);
    });

    it.each([`/villages/${VILLAGE_ID}`, `/villages/${VILLAGE_ID}/names/${NAME_ID}`])(
      'only an admin can DELETE %s',
      async (path) => {
        await as(http().delete(BASE + path), 'editor').expect(403);
        await as(http().delete(BASE + path), 'admin').expect(204);
      },
    );
  });
});

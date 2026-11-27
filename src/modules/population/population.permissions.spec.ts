import { INestApplication } from '@nestjs/common';
import request from 'supertest';

import {
  createPermissionTestApp,
  TEST_USERS,
  TestUser,
} from '../../common/testing/permission-test-app';
import { PopulationController } from './population.controller';
import { PopulationService } from './population.service';

const VILLAGE_ID = '11111111-1111-4111-8111-111111111111';
const RECORD_ID = '33333333-3333-4333-8333-333333333333';
const SOURCE_ID = '22222222-2222-4222-8222-222222222222';
const BASE = '/api/v1';

describe('PopulationController permissions', () => {
  let app: INestApplication;
  let bearer: (user: TestUser) => string;

  const service = {
    create: jest.fn(),
    getHistory: jest.fn(),
    populationByGovernorate: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    verify: jest.fn(),
    reject: jest.fn(),
  };

  const internalRecord = {
    id: RECORD_ID,
    population: 2500,
    year: 2017,
    status: 'VERIFIED',
    submittedById: TEST_USERS.contributor.id,
    reviewedById: TEST_USERS.editor.id,
    reviewNote: 'internal note',
  };

  beforeAll(async () => {
    ({ app, bearer } = await createPermissionTestApp(
      PopulationController,
      PopulationService,
      service,
    ));
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.resetAllMocks();
    for (const fn of Object.values(service)) {
      fn.mockResolvedValue({ id: RECORD_ID });
    }
    service.getHistory.mockResolvedValue({
      villageId: VILLAGE_ID,
      status: 'VERIFIED',
      years: [{ year: 2017, hasConflict: false, records: [internalRecord] }],
    });
    service.findOne.mockResolvedValue(internalRecord);
    service.populationByGovernorate.mockResolvedValue([]);
  });

  const http = () => request(app.getHttpServer());
  const validRecord = { sourceId: SOURCE_ID, population: 2500, year: 2017 };

  describe('writes require login', () => {
    it.each([
      ['POST', `/villages/${VILLAGE_ID}/population`],
      ['PATCH', `/population/${RECORD_ID}`],
      ['PATCH', `/population/${RECORD_ID}/verify`],
      ['PATCH', `/population/${RECORD_ID}/reject`],
    ])('%s %s without a token -> 401', async (method, path) => {
      const req = method === 'POST' ? http().post(BASE + path) : http().patch(BASE + path);
      await req.send({}).expect(401);
      expect(Object.values(service).some((fn) => fn.mock.calls.length > 0)).toBe(false);
    });

    it('ignores the old x-user-id header', async () => {
      await http()
        .post(`${BASE}/villages/${VILLAGE_ID}/population`)
        .set('x-user-id', TEST_USERS.editor.id)
        .send(validRecord)
        .expect(401);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('rejects a forged token', async () => {
      await http()
        .post(`${BASE}/villages/${VILLAGE_ID}/population`)
        .set('Authorization', 'Bearer not-a-real-token')
        .send(validRecord)
        .expect(401);
    });

    it('rejects a disabled account even with a valid token', async () => {
      await http()
        .patch(`${BASE}/population/${RECORD_ID}/verify`)
        .set('Authorization', bearer('disabledEditor'))
        .send({})
        .expect(401);
      expect(service.verify).not.toHaveBeenCalled();
    });
  });

  describe('roles', () => {
    it('lets a contributor submit, using the id from the JWT', async () => {
      await http()
        .post(`${BASE}/villages/${VILLAGE_ID}/population`)
        .set('Authorization', bearer('contributor'))
        .send(validRecord)
        .expect(201);
      expect(service.create).toHaveBeenCalledWith(
        VILLAGE_ID,
        validRecord,
        TEST_USERS.contributor.id,
      );
    });

    it.each([
      ['PATCH', `/population/${RECORD_ID}`, { population: 1 }],
      ['PATCH', `/population/${RECORD_ID}/verify`, {}],
      ['PATCH', `/population/${RECORD_ID}/reject`, { note: 'wrong' }],
    ])('contributor cannot %s %s -> 403', async (_method, path, body) => {
      await http()
        .patch(BASE + path)
        .set('Authorization', bearer('contributor'))
        .send(body)
        .expect(403);
      expect(service.update).not.toHaveBeenCalled();
      expect(service.verify).not.toHaveBeenCalled();
      expect(service.reject).not.toHaveBeenCalled();
    });

    it.each(['editor', 'admin'] as const)('%s can verify; reviewer id comes from the JWT', async (user) => {
      const loadedAt = '2026-11-26T10:00:00.000Z';
      await http()
        .patch(`${BASE}/population/${RECORD_ID}/verify`)
        .set('Authorization', bearer(user))
        .send({ note: 'checked', expectedUpdatedAt: loadedAt })
        .expect(200);
      expect(service.verify).toHaveBeenCalledWith(RECORD_ID, TEST_USERS[user].id, 'checked', loadedAt);
    });

    it('requires a reason to reject', async () => {
      await http()
        .patch(`${BASE}/population/${RECORD_ID}/reject`)
        .set('Authorization', bearer('editor'))
        .send({})
        .expect(400);
      expect(service.reject).not.toHaveBeenCalled();
    });

    it('rejects an invalid expectedUpdatedAt', async () => {
      await http()
        .patch(`${BASE}/population/${RECORD_ID}/verify`)
        .set('Authorization', bearer('editor'))
        .send({ expectedUpdatedAt: 'yesterday' })
        .expect(400);
    });
  });

  describe('public reads', () => {
    it.each([
      ['a visitor', undefined],
      ['a contributor', 'contributor'],
    ] as const)('%s only gets verified data, without internal review fields', async (_label, user) => {
      const req = http().get(`${BASE}/villages/${VILLAGE_ID}/population`);
      if (user) req.set('Authorization', bearer(user));
      const res = await req.expect(200);

      expect(service.getHistory).toHaveBeenCalledWith(VILLAGE_ID, expect.anything(), true);
      const record = res.body.years[0].records[0];
      expect(record).not.toHaveProperty('submittedById');
      expect(record).not.toHaveProperty('reviewedById');
      expect(record).not.toHaveProperty('reviewNote');
    });

    it('an editor sees unverified data and review fields', async () => {
      const res = await http()
        .get(`${BASE}/villages/${VILLAGE_ID}/population?status=PENDING`)
        .set('Authorization', bearer('editor'))
        .expect(200);

      expect(service.getHistory).toHaveBeenCalledWith(
        VILLAGE_ID,
        expect.objectContaining({ status: 'PENDING' }),
        false,
      );
      expect(res.body.years[0].records[0]).toHaveProperty('reviewNote');
    });

    it('a visitor reading one record goes through the public filter', async () => {
      const res = await http().get(`${BASE}/population/${RECORD_ID}`).expect(200);
      expect(service.findOne).toHaveBeenCalledWith(RECORD_ID, true);
      expect(res.body).not.toHaveProperty('submittedById');
    });

    it('the governorate report is public', async () => {
      await http().get(`${BASE}/population/stats/by-governorate`).expect(200);
      expect(service.populationByGovernorate).toHaveBeenCalled();
    });
  });
});

import { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { createPermissionTestApp, TEST_USERS, TestUser } from '../../common/testing/permission-test-app';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

const ID = '77777777-7777-4777-8777-777777777777';
const BASE = '/api/v1/notifications';

const ROUTES = [
  ['get', BASE, 'list', 200],
  ['get', `${BASE}/unread-count`, 'unreadCount', 200],
  ['patch', `${BASE}/read-all`, 'markAllRead', 200],
  ['patch', `${BASE}/${ID}/read`, 'markRead', 200],
  ['delete', `${BASE}/${ID}`, 'remove', 204],
] as const;

describe('NotificationsController permissions', () => {
  let app: INestApplication;
  let bearer: (user: TestUser) => string;
  const service = {
    list: jest.fn(), unreadCount: jest.fn(), markAllRead: jest.fn(), markRead: jest.fn(), remove: jest.fn(),
  };

  beforeAll(async () => {
    ({ app, bearer } = await createPermissionTestApp(NotificationsController, NotificationsService, service));
  });

  afterAll(() => app.close());

  beforeEach(() => jest.resetAllMocks());

  describe.each(ROUTES)('%s %s', (method, url, handler, status) => {
    it('needs a signed-in, active user', async () => {
      await request(app.getHttpServer())[method](url).expect(401);
      await request(app.getHttpServer())[method](url).set('Authorization', bearer('disabledEditor')).expect(401);
      expect(service[handler]).not.toHaveBeenCalled();
    });

    it.each(['admin', 'editor', 'contributor'] as const)('works for a %s on their own id only', async (user) => {
      await request(app.getHttpServer())[method](url).set('Authorization', bearer(user)).expect(status);
      expect(service[handler].mock.calls[0][0]).toBe(TEST_USERS[user].id);
    });
  });

  it.each([`${BASE}?recipientId=${ID}`, `${BASE}?unreadOnly=maybe`, `${BASE}?limit=101`])(
    'rejects %s',
    async (url) => {
      await request(app.getHttpServer()).get(url).set('Authorization', bearer('editor')).expect(400);
    },
  );

  it.each([['true', true], ['false', false]])('reads unreadOnly=%s as a boolean', async (value, expected) => {
    await request(app.getHttpServer()).get(`${BASE}?unreadOnly=${value}`).set('Authorization', bearer('editor')).expect(200);
    expect(service.list.mock.calls[0][1].unreadOnly).toBe(expected);
  });
});

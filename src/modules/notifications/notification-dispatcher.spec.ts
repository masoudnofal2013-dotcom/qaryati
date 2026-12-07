import { Logger } from '@nestjs/common';

import { Change } from '../../common/events/committed-changes';
import { PrismaService } from '../../database/prisma.service';
import { MAX_DELIVERY_ATTEMPTS, NotificationDispatcher } from './notification-dispatcher';

const changes = [{ auditId: 'audit-1' } as Change];

describe('NotificationDispatcher', () => {
  const prisma = { notification: { createMany: jest.fn() } };
  const first = { draft: jest.fn() };
  const second = { draft: jest.fn() };
  let dispatcher: NotificationDispatcher;
  let sleep: jest.SpyInstance;

  let logError: jest.SpyInstance;

  beforeEach(() => {
    jest.resetAllMocks();
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    first.draft.mockResolvedValue([{ recipientId: 'a' }]);
    second.draft.mockResolvedValue([]);
    prisma.notification.createMany.mockResolvedValue({ count: 1 });
    dispatcher = new NotificationDispatcher(prisma as unknown as PrismaService, [first, second]);
    sleep = jest.spyOn(dispatcher as unknown as { sleep: () => Promise<void> }, 'sleep').mockResolvedValue();
  });

  afterEach(() => jest.restoreAllMocks());

  it('stores the drafts of every rule, skipping ones already stored', async () => {
    await dispatcher.deliver(changes);

    expect(second.draft).toHaveBeenCalledWith(changes);
    expect(prisma.notification.createMany).toHaveBeenCalledTimes(1);
    expect(prisma.notification.createMany).toHaveBeenCalledWith({ data: [{ recipientId: 'a' }], skipDuplicates: true });
  });

  it('retries a temporary failure with a growing delay', async () => {
    prisma.notification.createMany.mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down'));

    await dispatcher.deliver(changes);

    expect(prisma.notification.createMany).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[200], [400]]);
  });

  it('gives up after the last attempt, logs the audit entries, and still runs the other rules', async () => {
    first.draft.mockRejectedValue(new Error('broken'));

    await expect(dispatcher.deliver(changes)).resolves.toBeUndefined();

    expect(first.draft).toHaveBeenCalledTimes(MAX_DELIVERY_ATTEMPTS);
    expect(second.draft).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('audit-1'));
  });

  it('does not make the publisher wait, and shutdown does wait', async () => {
    let finish!: () => void;
    first.draft.mockReturnValue(new Promise((resolve) => (finish = () => resolve([]))));

    expect(dispatcher.onChangesCommitted({ changes })).toBeUndefined();

    let closed = false;
    const closing = dispatcher.onModuleDestroy().then(() => (closed = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect(closed).toBe(false);

    finish();
    await closing;
    expect(closed).toBe(true);
  });
});

import { ContentChangedEvent, ContentEvents } from './content-events';

const event: ContentChangedEvent = {
  tags: ['population'],
  method: 'PATCH',
  path: '/api/v1/population/x/verify',
  occurredAt: new Date(),
};

describe('ContentEvents (Observer subject)', () => {
  it('delivers each event to every listener and waits for async listeners', async () => {
    const order: string[] = [];
    const events = new ContentEvents();
    events.subscribe(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push('slow listener');
    });
    events.subscribe(() => {
      order.push('fast listener');
    });

    await events.publish(event);
    order.push('publish returned');

    expect(order).toEqual(['fast listener', 'slow listener', 'publish returned']);
  });

  it('a failing listener does not stop the others or the request', async () => {
    const events = new ContentEvents();
    const healthy = jest.fn();
    events.subscribe(() => {
      throw new Error('boom');
    });
    events.subscribe(healthy);

    await expect(events.publish(event)).resolves.toBeUndefined();
    expect(healthy).toHaveBeenCalledWith(event);
  });

  it('unsubscribe stops delivery', async () => {
    const events = new ContentEvents();
    const listener = jest.fn();
    const unsubscribe = events.subscribe(listener);
    unsubscribe();

    await events.publish(event);
    expect(listener).not.toHaveBeenCalled();
  });
});

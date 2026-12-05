import { ExecutionContext } from '@nestjs/common';
import { firstValueFrom, of, throwError } from 'rxjs';

import { ContentChangeInterceptor } from './content-change.interceptor';
import { ALL_CACHE_TAGS, ContentEvents } from './content-events';

const context = (method: string, path: string) =>
  ({
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => ({ method, path }) }),
  }) as unknown as ExecutionContext;

describe('ContentChangeInterceptor (publishes content changes)', () => {
  it('publishes after a successful write and only then returns the response', async () => {
    const events = new ContentEvents();
    const order: string[] = [];
    events.subscribe(async (event) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(`invalidated ${event.tags.join(',')}`);
    });
    const interceptor = new ContentChangeInterceptor(events);

    const body = await firstValueFrom(
      interceptor.intercept(context('PATCH', '/api/v1/population/x/verify'), {
        handle: () => of({ id: 'x' }),
      }),
    );
    order.push('response');

    expect(body).toEqual({ id: 'x' });
    expect(order).toEqual([
  'invalidated population,villages',
  'response',
]);
  });

  it('a change to a source invalidates every group', async () => {
    const events = new ContentEvents();
    const listener = jest.fn();
    events.subscribe(listener);

    await firstValueFrom(
      new ContentChangeInterceptor(events).intercept(context('PATCH', '/api/v1/sources/x'), {
        handle: () => of({}),
      }),
    );

    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ tags: ALL_CACHE_TAGS }));
  });

  it('publishes nothing when the request fails', async () => {
    const events = new ContentEvents();
    const listener = jest.fn();
    events.subscribe(listener);

    await expect(
      firstValueFrom(
        new ContentChangeInterceptor(events).intercept(context('PATCH', '/api/v1/sources/x'), {
          handle: () => throwError(() => new Error('403')),
        }),
      ),
    ).rejects.toThrow('403');
    expect(listener).not.toHaveBeenCalled();
  });

  it('publishes nothing for creates (new content is PENDING, not public)', async () => {
    const events = new ContentEvents();
    const listener = jest.fn();
    events.subscribe(listener);
    const handle = jest.fn(() => of({}));

    await firstValueFrom(
      new ContentChangeInterceptor(events).intercept(context('POST', '/api/v1/sources'), { handle }),
    );
    expect(listener).not.toHaveBeenCalled();
    expect(handle).toHaveBeenCalled();
  });
});

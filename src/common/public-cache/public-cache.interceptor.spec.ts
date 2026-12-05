import { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, of, throwError } from 'rxjs';

import { Role } from '../../generated/prisma/client';
import { PublicCacheInterceptor } from './public-cache.interceptor';
import { CacheLookup, PublicCacheStore } from './public-cache.store';

function setup(options: { isPublic?: boolean; enabled?: boolean; lookup?: CacheLookup } = {}) {
  const store = {
    enabled: options.enabled ?? true,
    lookup: jest.fn(async () => options.lookup ?? ({ hit: false, version: '3' } as CacheLookup)),
    save: jest.fn(async () => undefined),
  };
  const reflector = { getAllAndOverride: jest.fn(() => options.isPublic ?? true) } as unknown as Reflector;
  const interceptor = new PublicCacheInterceptor(reflector, store as unknown as PublicCacheStore);
  const headers: Record<string, string> = {};

  const context = (method: string, path: string, user?: { id: string; role: Role }) =>
    ({
      getType: () => 'http',
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({
        getRequest: () => ({ method, path, originalUrl: `${path}?page=1`, user }),
        getResponse: () => ({ setHeader: (name: string, value: string) => (headers[name] = value) }),
      }),
    }) as unknown as ExecutionContext;

  const handler = (value: unknown = { data: ['from database'] }) => ({
    handle: jest.fn(() => of(value)),
  });
  return { interceptor, store, headers, context, handler };
}

const run = async (
  interceptor: PublicCacheInterceptor,
  context: ExecutionContext,
  next: CallHandler,
) => firstValueFrom(await interceptor.intercept(context, next));

describe('PublicCacheInterceptor', () => {
  it('HIT: returns the cached body without running the handler', async () => {
    const { interceptor, headers, context, handler } = setup({
      lookup: { hit: true, body: '{"data":["from cache"]}' },
    });
    const next = handler();

    const body = await run(interceptor, context('GET', '/api/v1/villages'), next);

    expect(body).toEqual({ data: ['from cache'] });
    expect(next.handle).not.toHaveBeenCalled();
    expect(headers['X-Cache']).toBe('HIT');
  });

  it('MISS: runs the handler and saves the body under the version read before it', async () => {
    const { interceptor, store, headers, context, handler } = setup();

    const body = await run(interceptor, context('GET', '/api/v1/villages'), handler());

    expect(body).toEqual({ data: ['from database'] });
    expect(store.save).toHaveBeenCalledWith(
      'villages',
      '3',
      '/api/v1/villages?page=1',
      JSON.stringify({ data: ['from database'] }),
    );
    expect(headers['X-Cache']).toBe('MISS');
  });

  it('a contributor shares the public cache (same public data as a visitor)', async () => {
    const { interceptor, store, context, handler } = setup();
    await run(
      interceptor,
      context('GET', '/api/v1/villages', { id: 'u', role: Role.CONTRIBUTOR }),
      handler(),
    );
    expect(store.lookup).toHaveBeenCalled();
  });

  it.each([Role.EDITOR, Role.ADMIN])('BYPASS: %s sees unverified data, so never uses the cache', async (role) => {
    const { interceptor, store, headers, context, handler } = setup();
    const next = handler();

    await run(interceptor, context('GET', '/api/v1/villages', { id: 'u', role }), next);

    expect(store.lookup).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
    expect(next.handle).toHaveBeenCalled();
    expect(headers['X-Cache']).toBe('BYPASS');
  });

  it('does not cache routes that are not @Public', async () => {
    const { interceptor, store, context, handler } = setup({ isPublic: false });
    await run(interceptor, context('GET', '/api/v1/villages'), handler());
    expect(store.lookup).not.toHaveBeenCalled();
  });

  it('does not cache writes or unknown routes', async () => {
    const { interceptor, store, context, handler } = setup();
    await run(interceptor, context('PATCH', '/api/v1/villages/x'), handler());
    await run(interceptor, context('GET', '/api/v1/auth/me'), handler());
    expect(store.lookup).not.toHaveBeenCalled();
  });

  it('when Redis is down (no version), serves from the database and does not save', async () => {
    const { interceptor, store, context, handler } = setup({ lookup: { hit: false, version: null } });
    const body = await run(interceptor, context('GET', '/api/v1/sources'), handler());
    expect(body).toEqual({ data: ['from database'] });
    expect(store.save).not.toHaveBeenCalled();
  });

  it('never caches errors', async () => {
    const { interceptor, store, context } = setup();
    const failing = { handle: () => throwError(() => new Error('404')) };
    await expect(run(interceptor, context('GET', '/api/v1/villages/x'), failing)).rejects.toThrow('404');
    expect(store.save).not.toHaveBeenCalled();
  });

  it('does nothing when the cache is disabled', async () => {
    const { interceptor, store, headers, context, handler } = setup({ enabled: false });
    await run(interceptor, context('GET', '/api/v1/villages'), handler());
    expect(store.lookup).not.toHaveBeenCalled();
    expect(headers['X-Cache']).toBeUndefined();
  });
});

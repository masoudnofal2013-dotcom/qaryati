import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Observable, of, tap } from 'rxjs';

import { canReadUnverified, type ContentRequest } from '../content-access';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { readTagFor } from './cache-routes';
import { PublicCacheStore } from './public-cache.store';

/**
 * Cache-aside for public GET endpoints.
 *
 * Only responses that every visitor would get are cached: the route must be @Public and the
 * reader must not be an editor/admin (they see unverified data, so they always bypass the cache).
 * Visitors and contributors get the same public data, so they share entries.
 *
 * The X-Cache response header shows what happened: HIT, MISS or BYPASS.
 */
@Injectable()
export class PublicCacheInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly store: PublicCacheStore,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http' || !this.store.enabled) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<Request & ContentRequest>();
    const response = http.getResponse<Response>();

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const tag = request.method === 'GET' && isPublic ? readTagFor(request.path) : null;
    if (!tag) {
      return next.handle();
    }

    if (canReadUnverified(request.user)) {
      response.setHeader('X-Cache', 'BYPASS');
      return next.handle();
    }

    const url = request.originalUrl;
    const cached = await this.store.lookup(tag, url);
    if (cached.hit) {
      response.setHeader('X-Cache', 'HIT');
      return of(JSON.parse(cached.body) as unknown);
    }

    response.setHeader('X-Cache', 'MISS');
    return next.handle().pipe(
      tap((body) => {
        // Only successful responses reach here; errors are never cached.
        if (cached.version !== null && body !== undefined) {
          void this.store.save(tag, cached.version, url, JSON.stringify(body));
        }
      }),
    );
  }
}

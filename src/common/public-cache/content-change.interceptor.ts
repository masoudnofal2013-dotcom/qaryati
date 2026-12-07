import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { mergeMap, Observable } from 'rxjs';

import { writeTagsFor } from './cache-routes';
import { ContentEvents } from './content-events';

/**
 * Publishes a ContentChangedEvent after every successful write that can change public data.
 *
 * Publishing is done in one place for all modules (instead of in each service), so modules stay
 * unaware of caching. The response is sent only after all listeners have finished, so the cache
 * is already invalidated when the client receives the answer to its write.
 * Failed requests publish nothing.
 */
@Injectable()
export class ContentChangeInterceptor implements NestInterceptor {
  constructor(private readonly events: ContentEvents) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    const request = context.switchToHttp().getRequest<Request>();
    const tags = writeTagsFor(request.method, request.path);
    if (tags.length === 0) {
      return next.handle();
    }

    return next.handle().pipe(
      mergeMap(async (body: unknown) => {
        await this.events.publish({
          tags,
          method: request.method,
          path: request.path,
          occurredAt: new Date(),
        });
        return body;
      }),
    );
  }
}

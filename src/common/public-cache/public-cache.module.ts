import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';

import { ContentChangeInterceptor } from './content-change.interceptor';
import { ContentEvents } from './content-events';
import { PublicCacheInterceptor } from './public-cache.interceptor';
import { PublicCacheInvalidator } from './public-cache.invalidator';
import { PublicCacheStore } from './public-cache.store';

/**
 * Public API caching (see docs/adr/ADR-public-api-caching.md).
 * Registered once in AppModule; no feature module needs to change.
 */
@Global()
@Module({
  providers: [
    ContentEvents,
    PublicCacheStore,
    PublicCacheInvalidator,
    { provide: APP_INTERCEPTOR, useClass: ContentChangeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: PublicCacheInterceptor },
  ],
  exports: [ContentEvents],
})
export class PublicCacheModule {}

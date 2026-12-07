import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { ContentEvents } from './content-events';
import { PublicCacheStore } from './public-cache.store';

/** Observer pattern (listener): invalidates the cached public data named in each event. */
@Injectable()
export class PublicCacheInvalidator implements OnModuleInit, OnModuleDestroy {
  private unsubscribe?: () => void;

  constructor(
    private readonly events: ContentEvents,
    private readonly store: PublicCacheStore,
  ) {}

  onModuleInit(): void {
    this.unsubscribe = this.events.subscribe((event) => this.store.invalidate(event.tags));
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
  }
}

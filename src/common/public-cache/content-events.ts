import { Injectable, Logger } from '@nestjs/common';

/** Groups of public endpoints whose cached responses are invalidated together. */
export type CacheTag = 'villages' | 'population' | 'history' | 'sources' | 'content';

export const ALL_CACHE_TAGS: readonly CacheTag[] = [
  'villages',
  'population',
  'history',
  'sources',
  'content',
];

/** Published after a request successfully changed content that the public may see. */
export interface ContentChangedEvent {
  /** Which groups of public data may be out of date now. */
  tags: readonly CacheTag[];
  method: string;
  path: string;
  occurredAt: Date;
}

export type ContentChangeListener = (event: ContentChangedEvent) => Promise<void> | void;

/**
 * Observer pattern (subject).
 *
 * Code that changes content publishes one event; listeners react without the publisher
 * knowing them. Today the only listener is the public cache invalidator; notifications or a
 * search re-index could subscribe later without touching the publisher.
 *
 * publish() waits for every listener (errors are isolated and logged), so when a write request
 * returns, the cache has already been invalidated: a client that reads right after writing never
 * gets the old cached response.
 */
@Injectable()
export class ContentEvents {
  private readonly logger = new Logger(ContentEvents.name);
  private readonly listeners = new Set<ContentChangeListener>();

  subscribe(listener: ContentChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async publish(event: ContentChangedEvent): Promise<void> {
    const results = await Promise.allSettled(
      [...this.listeners].map(async (listener) => listener(event)),
    );
    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.warn(`Content change listener failed: ${String(result.reason)}`);
      }
    }
  }
}

import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

import { CacheTag } from './content-events';

const PREFIX = 'qaryati:public-cache';
const DEFAULT_TTL_SECONDS = 60;

/**
 * Reads the current version of a tag and the cached entry for that version in one round trip.
 * KEYS[1] = tag version key, ARGV[1] = entry key prefix, ARGV[2] = entry key suffix.
 */
const LOOKUP_SCRIPT = `
local version = redis.call('GET', KEYS[1]) or '0'
return {version, redis.call('GET', ARGV[1] .. version .. ARGV[2])}
`;

export type CacheLookup =
  | { hit: true; body: string }
  | { hit: false; version: string | null };

/**
 * Redis store for public GET responses, using versioned keys per tag.
 *
 * Entry key: qaryati:public-cache:<tag>:<version>:<url>. Invalidating a tag only increments its
 * version (one INCR, no key scanning); old entries are never read again and expire with their TTL.
 *
 * Because a response is always saved under the version that was read BEFORE the database query,
 * a response computed while a write was happening is saved under an old version and never served.
 *
 * Fail-open: if Redis is slow or down, lookups are treated as misses and writes are skipped, so
 * the API keeps answering from the database.
 */
@Injectable()
export class PublicCacheStore implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PublicCacheStore.name);
  private readonly redis: Redis;
  private lastWarning = 0;

  readonly enabled: boolean;
  readonly ttlSeconds: number;

  constructor(config: ConfigService) {
    const flag = config.get<string>('PUBLIC_CACHE_ENABLED');
    // On by default, off in automated tests unless a test turns it on explicitly.
    this.enabled = flag === undefined ? config.get<string>('NODE_ENV') !== 'test' : flag === 'true';

    const ttl = Number(config.get<string>('PUBLIC_CACHE_TTL_SECONDS') ?? DEFAULT_TTL_SECONDS);
    this.ttlSeconds = Number.isInteger(ttl) && ttl >= 1 && ttl <= 3600 ? ttl : DEFAULT_TTL_SECONDS;

    this.redis = new Redis(config.getOrThrow<string>('REDIS_URL'), {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
      commandTimeout: 300,
      autoResendUnfulfilledCommands: false,
    });
    this.redis.on('error', () => this.warn('Public cache Redis unavailable'));
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      return;
    }
    try {
      await this.redis.connect();
      this.logger.log(`Public cache enabled (TTL ${this.ttlSeconds}s)`);
    } catch {
      this.warn('Public cache could not connect to Redis; serving from the database');
    }
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  async lookup(tag: CacheTag, url: string): Promise<CacheLookup> {
    try {
      const [version, body] = (await this.redis.eval(
        LOOKUP_SCRIPT,
        1,
        versionKey(tag),
        `${PREFIX}:${tag}:`,
        `:${url}`,
      )) as [string, string | null];
      return body === null ? { hit: false, version } : { hit: true, body };
    } catch {
      this.warn('Public cache lookup failed');
      return { hit: false, version: null };
    }
  }

  async save(tag: CacheTag, version: string, url: string, body: string): Promise<void> {
    try {
      await this.redis.set(`${PREFIX}:${tag}:${version}:${url}`, body, 'EX', this.ttlSeconds);
    } catch {
      this.warn('Public cache write failed');
    }
  }

  async invalidate(tags: readonly CacheTag[]): Promise<void> {
    if (!this.enabled || tags.length === 0) {
      return;
    }
    try {
      const pipeline = this.redis.multi();
      for (const tag of tags) {
        pipeline.incr(versionKey(tag));
      }
      await pipeline.exec();
    } catch {
      // Entries still expire after the TTL, so the worst case is data that is at most TTL seconds old.
      this.warn('Public cache invalidation failed');
    }
  }

  /** Avoids flooding the logs while Redis is down: at most one warning per 30 seconds. */
  private warn(message: string): void {
    const now = Date.now();
    if (now - this.lastWarning > 30_000) {
      this.lastWarning = now;
      this.logger.warn(message);
    }
  }
}

function versionKey(tag: CacheTag): string {
  return `${PREFIX}:version:${tag}`;
}

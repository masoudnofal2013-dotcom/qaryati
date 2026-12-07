import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { GeocodingCache } from './geocoding.types';

@Injectable()
export class RedisGeocodingCache extends GeocodingCache implements OnModuleDestroy {
  // Fail fast when Redis is down: the cache is an optimisation, never a hard dependency.
  private readonly client = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  connectTimeout: 1000,
  commandTimeout: 1000,
  autoResendUnfulfilledCommands: false,
});
  private connecting?: Promise<void>;

  async get(key: string) {
    await this.ensureConnected();
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number) {
    await this.ensureConnected();
    await this.client.set(key, value, 'EX', ttlSeconds);
  }

  async onModuleDestroy() {
    this.client.disconnect();
  }

  private async ensureConnected() {
    if (this.client.status === 'wait') {
      // Requests that arrive together before the first connection share one connect():
      // ioredis rejects a second connect() with "already connecting", which would turn
      // a working cache into a needless call to the external provider.
      this.connecting ??= this.client.connect().finally(() => {
        this.connecting = undefined;
      });
    }
    await this.connecting;
  }
}

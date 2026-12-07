import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { randomUUID } from 'node:crypto';

import type { Request, Response, NextFunction } from 'express';

import { getRequestId } from '../context/request-context';

const WINDOW_SECONDS = 60;

const INCREMENT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])

if count == 1 or redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end

return {count, redis.call('TTL', KEYS[1])}
`;

@Injectable()
export class RateLimitService implements OnModuleInit, OnModuleDestroy {
  private readonly redis: Redis;

  private readonly logger = new Logger(RateLimitService.name);

  constructor(config: ConfigService) {
    this.redis = new Redis(config.getOrThrow<string>('REDIS_URL'), {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
      commandTimeout: 1000,
      autoResendUnfulfilledCommands: false,
    });

    this.redis.on('error', () => {
      this.logger.warn('Rate limit Redis unavailable');
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.redis.connect();
      this.logger.log('Rate limiter connected to Redis');
    } catch (error) {
      this.redis.disconnect();
      throw error;
    }
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  readonly middleware = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    if (req.method === 'OPTIONS') {
      next();
      return;
    }

    const path = req.path.toLowerCase().replace(/\/+$/, '');

    const isAuthRequest =
      req.method === 'POST' &&
      (path === '/api/v1/auth/login' || path === '/api/v1/auth/register');

    const limit = isAuthRequest ? 10 : 1200;
    const bucket = isAuthRequest ? 'auth' : 'general';

    const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';

    const key = `qaryati:rate-limit:${bucket}:${ip}`;

    let count: number;
    let ttl: number;

    try {
      [count, ttl] = (await this.redis.eval(
        INCREMENT_SCRIPT,
        1,
        key,
        WINDOW_SECONDS,
      )) as [number, number];
    } catch {
      const requestId = getRequestId() ?? randomUUID();

      res.setHeader('X-Request-ID', requestId);

      res.status(503).json({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Rate limit service unavailable',
        error: 'Service Unavailable',
        details: [],
        requestId,
      });

      return;
    }

    if (count > limit) {
      const requestId = getRequestId() ?? randomUUID();

      res.setHeader('X-Request-ID', requestId);
      res.setHeader('Retry-After', Math.max(1, ttl));

      res.status(429).json({
        statusCode: 429,
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests. Please try again later.',
        error: 'Too Many Requests',
        details: [],
        requestId,
      });

      return;
    }

    next();
  };
}

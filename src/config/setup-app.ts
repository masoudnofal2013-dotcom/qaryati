import { INestApplication, ValidationPipe } from '@nestjs/common';

import { ConfigService } from '@nestjs/config';
import { json, type NextFunction, type Request, type Response } from 'express';

import { requestContextMiddleware } from '../common/middleware/request-context.middleware';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';
import { RateLimitService } from '../common/rate-limit/rate-limit.service';

interface SetupAppOptions {
  enableRateLimit?: boolean;
}

export function setupApp(
  app: INestApplication,
  options: SetupAppOptions = {},
): void {
  app.setGlobalPrefix('api/v1');

  app.use(requestContextMiddleware);

  app.getHttpAdapter().getInstance().disable('x-powered-by');

  if (options.enableRateLimit) {
    const config = app.get(ConfigService);

    const origins = (config.get<string>('CORS_ORIGINS') ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);

    app.enableCors({
      origin: origins,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      exposedHeaders: ['X-Request-ID', 'Retry-After', 'X-Cache'],
      credentials: false,
      maxAge: 600,
    });

    const rateLimiter = app.get(RateLimitService);

    app.use(rateLimiter.middleware);
  }

  // A batch of villages with descriptions does not fit the default 100 KB body limit.
  // Only this route gets a larger one; it is registered before Nest's own body parser,
  // and after the rate limiter so refused requests are never parsed.
  // The wrapper matters: Nest skips registering its body parser for ALL routes when it
  // finds a middleware already named `jsonParser` (the name of what json() returns).
  const largeJson = json({ limit: '1mb' });
  app.use('/api/v1/villages/bulk', function bulkVillagesBody(req: Request, res: Response, next: NextFunction) {
    largeJson(req, res, next);
  });

  app.useGlobalFilters(new HttpExceptionFilter());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}

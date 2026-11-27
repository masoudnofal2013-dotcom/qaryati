import { INestApplication, ValidationPipe } from '@nestjs/common';

import { ConfigService } from '@nestjs/config';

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
      exposedHeaders: ['X-Request-ID', 'Retry-After'],
      credentials: false,
      maxAge: 600,
    });

    const rateLimiter = app.get(RateLimitService);

    app.use(rateLimiter.middleware);
  }

  app.useGlobalFilters(new HttpExceptionFilter());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
}

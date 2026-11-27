import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

import { requestContext } from '../context/request-context';

const logger = new Logger('HTTP');

export function requestContextMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const requestId = randomUUID();
  const start = process.hrtime.bigint();

  res.setHeader('X-Request-ID', requestId);

  requestContext.run({ requestId }, () => {
    res.once('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;

      const log = {
        event: 'http_request',
        timestamp: new Date().toISOString(),
        requestId,
        method: req.method,
        route: req.route?.path ?? 'unmatched',
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      };

      if (res.statusCode >= 500) {
        logger.error(JSON.stringify(log));
      } else if (res.statusCode >= 400) {
        logger.warn(JSON.stringify(log));
      } else {
        logger.log(JSON.stringify(log));
      }
    });

    next();
  });
}

import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';

import { randomUUID } from 'node:crypto';
import type { Response } from 'express';

import { getRequestId } from '../context/request-context';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    if (response.headersSent) {
      return;
    }

    const requestId = getRequestId() ?? randomUUID();

    const statusCode =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    let code = HttpStatus[statusCode] ?? 'HTTP_ERROR';

    let message = 'Internal server error';
    let error = 'Internal Server Error';
    let details: unknown = [];

    if (exception instanceof HttpException && statusCode < 500) {
      const body = exception.getResponse();

      message = exception.message;
      error = exception.name.replace(/Exception$/, '');

      if (typeof body === 'string') {
        message = body;
      } else if (typeof body === 'object' && body !== null) {
        const data = body as Record<string, unknown>;

        if (Array.isArray(data.message)) {
          code = 'VALIDATION_ERROR';
          message = 'Request validation failed';
          details = data.message;
        } else if (typeof data.message === 'string') {
          message = data.message;
        }

        if (typeof data.error === 'string') {
          error = data.error;
        }

        if (typeof data.code === 'string') {
          code = data.code;
        }

        if (data.details !== undefined) {
          details = data.details;
        }
      }
    }

    if (statusCode >= 500) {
      this.logger.error(
        JSON.stringify({
          event: 'server_error',
          timestamp: new Date().toISOString(),
          requestId,
          statusCode,
          exceptionType:
            exception instanceof Error ? exception.name : 'UnknownError',
        }),
      );
    }

    response.setHeader('X-Request-ID', requestId);

    response.status(statusCode).json({
      statusCode,
      code,
      message,
      error,
      details,
      requestId,
    });
  }
}

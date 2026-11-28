import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiResponse } from '@nestjs/swagger';

/** Shape of every error body, produced by HttpExceptionFilter. */
export class ApiErrorDto {
  @ApiProperty({ example: 404 })
  statusCode!: number;

  @ApiProperty({ example: 'LANDMARK_NOT_FOUND', description: 'Stable machine-readable code' })
  code!: string;

  @ApiProperty({ example: 'Landmark 6f1c… not found' })
  message!: string;

  @ApiProperty({ example: 'Not Found' })
  error!: string;

  @ApiProperty({ example: [], description: 'Validation messages when code is VALIDATION_ERROR' })
  details!: unknown;

  @ApiProperty({ example: '0b8e3c55-4a3f-4d0e-9a7e-0f6f0f9e2a11', description: 'Same value as the X-Request-ID header' })
  requestId!: string;
}

/** Pagination block of every list response. */
export class PageMetaDto {
  @ApiProperty({ example: 1 }) page!: number;
  @ApiProperty({ example: 20 }) limit!: number;
  @ApiProperty({ example: 41 }) total!: number;
  @ApiProperty({ example: 3 }) totalPages!: number;
}

const DEFAULT_ERROR_TEXT: Record<number, string> = {
  400: 'Validation failed (VALIDATION_ERROR)',
  401: 'Missing, invalid or expired JWT',
  403: 'Your role is not allowed to do this',
  404: 'Not found',
  409: 'Conflict with the current state',
  429: 'Rate limit exceeded (1200 requests/min per IP; see Retry-After)',
};

/** Documents error responses with the unified error body, e.g. ApiErrors({ 404: 'Village not found' }, 429). */
export function ApiErrors(...specs: Array<number | Record<number, string>>) {
  const entries: Array<[number, string]> = [];
  for (const spec of specs) {
    if (typeof spec === 'number') entries.push([spec, DEFAULT_ERROR_TEXT[spec] ?? 'Error']);
    else for (const [status, text] of Object.entries(spec)) entries.push([Number(status), text]);
  }
  return applyDecorators(
    ...entries.map(([status, description]) => ApiResponse({ status, description, type: ApiErrorDto })),
  );
}

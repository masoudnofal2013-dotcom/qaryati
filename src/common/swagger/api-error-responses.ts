import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiResponse } from '@nestjs/swagger';

/** Shape produced by HttpExceptionFilter for every error response. */
export class ApiErrorResponse {
  @ApiProperty({ example: 409 })
  statusCode!: number;

  @ApiProperty({ example: 'CONFLICT', description: 'HTTP status name, or VALIDATION_ERROR' })
  code!: string;

  @ApiProperty({ example: 'Only pending records can be reviewed' })
  message!: string;

  @ApiProperty({ example: 'Conflict' })
  error!: string;

  @ApiProperty({
    type: [String],
    example: [],
    description: 'Validation messages when code is VALIDATION_ERROR, otherwise empty',
  })
  details!: unknown[];

  @ApiProperty({ example: '3f6c1f0e-2b7a-4c5e-9a31-0d2f8b6e7a11', description: 'Also sent as X-Request-ID' })
  requestId!: string;
}

const DEFAULT_DESCRIPTIONS: Record<number, string> = {
  400: 'Invalid body or query (unknown fields are rejected)',
  401: 'Missing, invalid or expired token, or disabled account',
  403: 'Role not allowed for this action',
  404: 'Not found, or not public for this reader',
  409: 'Conflict with the current state of the resource',
  422: 'Request is valid but breaks a business rule',
  429: 'Too many requests (rate limit)',
};

/**
 * Documents error responses with the shared error body.
 * Pass a status code for the default text, or [status, description] for a specific one.
 */
export function ApiErrors(...errors: Array<number | [number, string]>) {
  return applyDecorators(
    ...errors.map((entry) => {
      const [status, description] = Array.isArray(entry)
        ? entry
        : [entry, DEFAULT_DESCRIPTIONS[entry] ?? 'Error'];
      return ApiResponse({ status, description, type: ApiErrorResponse });
    }),
  );
}

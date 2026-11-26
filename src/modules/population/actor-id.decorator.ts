import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { isUUID } from 'class-validator';

/**
 * Returns the id of the user performing the request.
 *
 * TODO: once the auth module is merged, read the id from the JWT user only
 * (check whether it is `req.user.id` or `req.user.sub`) and REMOVE the
 * `x-user-id` header fallback. The header exists only for local testing.
 */
export const ActorId = createParamDecorator((_data: unknown, ctx: ExecutionContext): string => {
  const request = ctx.switchToHttp().getRequest();
  const id = request.user?.id ?? request.headers['x-user-id'];
  if (typeof id !== 'string' || !isUUID(id)) {
    throw new UnauthorizedException('Authenticated user is required');
  }
  return id;
});

import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

import { isUUID } from 'class-validator';

export const ActorId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request =
      context.switchToHttp().getRequest();

    const id = request.user?.id;

    if (
      typeof id !== 'string' ||
      !isUUID(id)
    ) {
      throw new UnauthorizedException(
        'Authenticated user is required',
      );
    }

    return id;
  },
);
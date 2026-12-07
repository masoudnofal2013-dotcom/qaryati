import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';

import { Reflector } from '@nestjs/core';
import { Role } from '../../generated/prisma/client';

import { ROLES_KEY } from '../decorators/roles.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [
      context.getHandler(),
      context.getClass(),
    ];

    const isPublic =
      this.reflector.getAllAndOverride<boolean>(
        IS_PUBLIC_KEY,
        targets,
      );

    if (isPublic) {
      return true;
    }

    const requiredRoles =
      this.reflector.getAllAndOverride<Role[]>(
        ROLES_KEY,
        targets,
      );

    const request = context.switchToHttp().getRequest();

    const user = request.user;

    if (
      !user ||
      !requiredRoles?.length ||
      !requiredRoles.includes(user.role)
    ) {
      throw new ForbiddenException(
        'Insufficient permissions',
      );
    }

    return true;
  }
}
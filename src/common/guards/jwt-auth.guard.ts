import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';

import { PrismaService } from '../../database/prisma.service';

import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(
    context: ExecutionContext,
  ): Promise<boolean> {
    const isPublic =
  this.reflector.getAllAndOverride<boolean>(
    IS_PUBLIC_KEY,
    [
      context.getHandler(),
      context.getClass(),
    ],
  );

const request = context.switchToHttp().getRequest();

const authorization = request.headers.authorization;

if (isPublic && authorization === undefined) {
  return true;
}

    if (typeof authorization !== 'string') {
      throw new UnauthorizedException(
        'Authentication required',
      );
    }

    const [type, token, extra] = authorization.split(' ');

    if (
      type.toLowerCase() !== 'bearer' ||
      !token ||
      extra !== undefined
    ) {
      throw new UnauthorizedException('Invalid token');
    }

    let payload: { sub: string };

    try {
      payload = await this.jwtService.verifyAsync(token);
    } catch {
      throw new UnauthorizedException(
        'Invalid or expired token',
      );
    }

    if (
      typeof payload.sub !== 'string' ||
      !isUUID(payload.sub)
    ) {
      throw new UnauthorizedException('Invalid token');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException(
        'Account unavailable',
      );
    }

    request.user = user;

    return true;
  }
}
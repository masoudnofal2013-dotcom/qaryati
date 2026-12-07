import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';

import { AuditAction, Prisma, Role } from '../../generated/prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { QueryUsersDto } from './dto/query-users.dto';

const USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async findAll(query: QueryUsersDto) {
    const where: Prisma.UserWhereInput = {
      role: query.role,
      ...(query.search && {
        OR: [
          {
            name: {
              contains: query.search,
              mode: 'insensitive',
            },
          },
          {
            email: {
              contains: query.search,
              mode: 'insensitive',
            },
          },
        ],
      }),
    };

    const [data, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: USER_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),

      this.prisma.user.count({ where }),
    ]);

    return {
      data,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: USER_SELECT,
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    return user;
  }

  updateRole(id: string, role: Role, actorId: string) {
    return this.updateUser(id, actorId, { role });
  }

  updateStatus(id: string, isActive: boolean, actorId: string) {
    return this.updateUser(id, actorId, { isActive });
  }

  private async updateUser(
    id: string,
    actorId: string,
    data: { role?: Role; isActive?: boolean },
  ) {
    if (id === actorId) {
      throw new ForbiddenException(
        'You cannot change your own role or account status',
      );
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const actor = await tx.user.findUnique({
            where: { id: actorId },
            select: {
              role: true,
              isActive: true,
            },
          });

          if (!actor?.isActive || actor.role !== Role.ADMIN) {
            throw new ForbiddenException('Administrator access required');
          }

          const before = await tx.user.findUnique({
            where: { id },
            select: USER_SELECT,
          });

          if (!before) {
            throw new NotFoundException('User not found');
          }

          const nextRole = data.role ?? before.role;
          const nextStatus = data.isActive ?? before.isActive;

          if (
            before.role === Role.ADMIN &&
            before.isActive &&
            (nextRole !== Role.ADMIN || !nextStatus)
          ) {
            const activeAdmins = await tx.user.count({
              where: {
                role: Role.ADMIN,
                isActive: true,
              },
            });

            if (activeAdmins <= 1) {
              throw new ConflictException(
                'Cannot remove the last active administrator',
              );
            }
          }

          if (nextRole === before.role && nextStatus === before.isActive) {
            return before;
          }

          const after = await tx.user.update({
            where: { id },
            data,
            select: USER_SELECT,
          });

          await this.auditService.log(tx, {
            actorId,
            action: AuditAction.UPDATE,
            entityType: 'User',
            entityId: id,
            before: {
              role: before.role,
              isActive: before.isActive,
            },
            after: {
              role: after.role,
              isActive: after.isActive,
            },
          });

          return after;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034'
      ) {
        throw new ConflictException(
          'Concurrent update detected. Please retry.',
        );
      }

      throw error;
    }
  }
}

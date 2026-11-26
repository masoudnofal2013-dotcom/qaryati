import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  AuditAction,
  Prisma,
  VerificationStatus,
} from '../../generated/prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { writeAudit } from '../audit/audit.service';
import {
  assertNotAuthor,
  expectedVersion,
  STALE_REVIEW_MESSAGE,
} from '../../common/review-rules';

import { CreateSourceDto } from './dto/create-source.dto';
import { QuerySourcesDto } from './dto/query-sources.dto';
import { UpdateSourceDto } from './dto/update-source.dto';

@Injectable()
export class SourcesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateSourceDto, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const source = await tx.source.create({
        data: {
          ...dto,
          status: VerificationStatus.PENDING,
        },
      });

      await writeAudit(tx, {
        actorId,
        action: AuditAction.CREATE,
        entityType: 'Source',
        entityId: source.id,
        after: source,
      });

      return source;
    });
  }

  async findAll(query: QuerySourcesDto) {
    const where: Prisma.SourceWhereInput = {
      type: query.type,
      status: query.status,
      ...(query.search && {
        OR: [
          {
            title: {
              contains: query.search,
              mode: 'insensitive',
            },
          },
          {
            author: {
              contains: query.search,
              mode: 'insensitive',
            },
          },
        ],
      }),
    };

    const [data, total] = await this.prisma.$transaction([
      this.prisma.source.findMany({
        where,
        orderBy: { [query.sortBy]: query.order },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.source.count({ where }),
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

  async findOne(id: string, verifiedOnly = false) {
    const source = await this.prisma.source.findUnique({
      where: { id },
    });

    if (
      !source ||
      (verifiedOnly && source.status !== VerificationStatus.VERIFIED)
    ) {
      throw new NotFoundException(`Source ${id} not found`);
    }

    return source;
  }

  async update(id: string, dto: UpdateSourceDto, actorId: string) {
    return this.runTransaction(async (tx) => {
      const before = await this.getSource(tx, id);

      const after = await tx.source.update({
        where: { id },
        data: {
          ...dto,
          status: VerificationStatus.PENDING,
        },
      });

      await writeAudit(tx, {
        actorId,
        action: AuditAction.UPDATE,
        entityType: 'Source',
        entityId: id,
        before,
        after,
      });

      return after;
    });
  }

  async remove(id: string, actorId: string) {
    try {
      await this.runTransaction(async (tx) => {
        const before = await this.getSource(tx, id);

        await tx.source.delete({
          where: { id },
        });

        await writeAudit(tx, {
          actorId,
          action: AuditAction.DELETE,
          entityType: 'Source',
          entityId: id,
          before,
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          'This source is referenced by existing records and cannot be deleted',
        );
      }

      throw error;
    }
  }

  verify(id: string, actorId: string, note?: string, expectedUpdatedAt?: string) {
    return this.review(id, actorId, VerificationStatus.VERIFIED, note, expectedUpdatedAt);
  }

  reject(id: string, actorId: string, note: string, expectedUpdatedAt?: string) {
    return this.review(id, actorId, VerificationStatus.REJECTED, note, expectedUpdatedAt);
  }

  private async review(
    id: string,
    actorId: string,
    status: VerificationStatus,
    note?: string,
    expectedUpdatedAt?: string,
  ) {
    return this.runTransaction(async (tx) => {
      const before = await this.getSource(tx, id);

      // Four-eyes: whoever created or edited the source cannot review it.
      await assertNotAuthor(tx, 'Source', id, actorId);

      const { count } = await tx.source.updateMany({
        where: {
          id,
          status: VerificationStatus.PENDING,
          ...expectedVersion(expectedUpdatedAt),
        },
        data: { status },
      });

      if (count === 0) {
        throw new ConflictException(
          before.status === VerificationStatus.PENDING
            ? STALE_REVIEW_MESSAGE
            : 'Only pending sources can be reviewed',
        );
      }

      const after = await tx.source.findUniqueOrThrow({
        where: { id },
      });

      await writeAudit(tx, {
        actorId,
        action:
          status === VerificationStatus.VERIFIED
            ? AuditAction.VERIFY
            : AuditAction.REJECT,
        entityType: 'Source',
        entityId: id,
        before,
        after: {
          ...after,
          reviewNote: note,
        },
      });

      return after;
    });
  }

  private async getSource(tx: Prisma.TransactionClient, id: string) {
    const source = await tx.source.findUnique({
      where: { id },
    });

    if (!source) {
      throw new NotFoundException(`Source ${id} not found`);
    }

    return source;
  }

  private async runTransaction<T>(
    callback: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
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

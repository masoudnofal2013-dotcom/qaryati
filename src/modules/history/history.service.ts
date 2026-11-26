import { writeAudit } from '../audit/audit.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AuditAction,
  Prisma,
  VerificationStatus,
} from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { CreateHistoricalEventDto } from './dto/create-historical-event.dto';
import { QueryHistoricalEventsDto } from './dto/query-historical-events.dto';
import { UpdateHistoricalEventDto } from './dto/update-historical-event.dto';

const ENTITY_TYPE = 'HistoricalEvent';

const EVENT_INCLUDE = {
  source: {
    select: { id: true, title: true, type: true, year: true, status: true },
  },
} satisfies Prisma.HistoricalEventInclude;

@Injectable()
export class HistoryService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    villageId: string,
    dto: CreateHistoricalEventDto,
    actorId: string,
  ) {
    await this.ensureVillageExists(villageId);
    await this.ensureSourceUsable(dto.sourceId);
    const data = { ...dto, ...this.resolveDating(dto.year, dto.date) };

    return this.prisma.$transaction(async (tx) => {
      const event = await tx.historicalEvent.create({
        data: { ...data, villageId },
        include: EVENT_INCLUDE,
      });
      await this.writeAudit(
        tx,
        actorId,
        AuditAction.CREATE,
        event.id,
        null,
        event,
      );
      return event;
    });
  }

  /** Timeline of a village, oldest first. Undated events are listed last. */
  async getTimeline(
    villageId: string,
    query: QueryHistoricalEventsDto,
    verifiedOnly = false,
  ) {
    await this.ensureVillageExists(villageId);

    const where: Prisma.HistoricalEventWhereInput = {
      villageId,
      status: verifiedOnly ? VerificationStatus.VERIFIED : query.status,
      ...(verifiedOnly
        ? {
            village: { is: { status: VerificationStatus.VERIFIED } },
            source: { is: { status: VerificationStatus.VERIFIED } },
          }
        : {}),
      ...((query.fromYear !== undefined || query.toYear !== undefined) && {
        year: { gte: query.fromYear, lte: query.toYear },
      }),
    };

    const [data, total] = await this.prisma.$transaction([
      this.prisma.historicalEvent.findMany({
        where,
        include: EVENT_INCLUDE,
        orderBy: [
          { year: { sort: 'asc', nulls: 'last' } },
          { date: { sort: 'asc', nulls: 'last' } },
          { createdAt: 'asc' },
        ],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.historicalEvent.count({ where }),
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
    const event = await this.prisma.historicalEvent.findUnique({
      where: {
        id,
        ...(verifiedOnly
          ? {
              status: VerificationStatus.VERIFIED,
              village: { is: { status: VerificationStatus.VERIFIED } },
              source: { is: { status: VerificationStatus.VERIFIED } },
            }
          : {}),
      },
      include: EVENT_INCLUDE,
    });
    if (!event) {
      throw new NotFoundException(`Historical event ${id} not found`);
    }
    return event;
  }

  async update(id: string, dto: UpdateHistoricalEventDto, actorId: string) {
    const existing = await this.findOne(id);
    if (existing.status !== VerificationStatus.PENDING) {
      throw new ConflictException('Only pending events can be edited');
    }
    if (dto.sourceId) {
      await this.ensureSourceUsable(dto.sourceId);
    }

    // Re-check dating against the values the event will have after the update.
    const year = dto.year ?? existing.year ?? undefined;
    const date = dto.date ?? existing.date?.toISOString().slice(0, 10);
    const data = { ...dto, ...this.resolveDating(year, date) };

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.historicalEvent.update({
        where: { id },
        data,
        include: EVENT_INCLUDE,
      });
      await this.writeAudit(
        tx,
        actorId,
        AuditAction.UPDATE,
        id,
        existing,
        updated,
      );
      return updated;
    });
  }

  verify(id: string, reviewerId: string, note?: string) {
    return this.review(id, VerificationStatus.VERIFIED, reviewerId, note);
  }

  reject(id: string, reviewerId: string, note: string) {
    return this.review(id, VerificationStatus.REJECTED, reviewerId, note);
  }

  /**
   * Validates year/date and returns the values to store:
   * - a date in the future is rejected
   * - if both are given, the year must match the date
   * - if only a date is given, the year is derived from it so the timeline can sort by year
   */
  resolveDating(year?: number, date?: string): { year?: number; date?: Date } {
    if (!date) {
      return { year };
    }
    const parsed = new Date(`${date.slice(0, 10)}T00:00:00Z`);
    if (parsed.getTime() > Date.now()) {
      throw new BadRequestException('Event date cannot be in the future');
    }
    const dateYear = parsed.getUTCFullYear();
    if (year !== undefined && year !== dateYear) {
      throw new BadRequestException(
        `year (${year}) does not match date (${date})`,
      );
    }
    return { year: dateYear, date: parsed };
  }

  private async review(
    id: string,
    status: VerificationStatus,
    reviewerId: string,
    note?: string,
  ) {
    const existing = await this.findOne(id);

    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.historicalEvent.updateMany({
        where: { id, status: VerificationStatus.PENDING },
        data: { status },
      });
      if (count === 0) {
        throw new ConflictException('Only pending events can be reviewed');
      }
      const updated = await tx.historicalEvent.findUniqueOrThrow({
        where: { id },
        include: EVENT_INCLUDE,
      });
      const action =
        status === VerificationStatus.VERIFIED
          ? AuditAction.VERIFY
          : AuditAction.REJECT;
      // HistoricalEvent has no review columns, so the reviewer's note is kept in the audit log.
      await this.writeAudit(tx, reviewerId, action, id, existing, {
        ...updated,
        reviewNote: note,
      });
      return updated;
    });
  }

  private async ensureVillageExists(villageId: string) {
    const village = await this.prisma.village.findUnique({
      where: { id: villageId },
      select: { id: true },
    });
    if (!village) {
      throw new NotFoundException(`Village ${villageId} not found`);
    }
  }

  private async ensureSourceUsable(sourceId: string) {
    const source = await this.prisma.source.findUnique({
      where: { id: sourceId },
      select: { status: true },
    });
    if (!source) {
      throw new NotFoundException(`Source ${sourceId} not found`);
    }
    if (source.status === VerificationStatus.REJECTED) {
      throw new UnprocessableEntityException(
        'A rejected source cannot be cited',
      );
    }
  }

  // TODO: switch to the shared AuditService once it supports running inside a transaction.
  private writeAudit(
    tx: Prisma.TransactionClient,
    actorId: string,
    action: AuditAction,
    entityId: string,
    before: unknown,
    after: unknown,
  ) {
    return writeAudit(tx, {
      actorId,
      action,
      entityType: ENTITY_TYPE,
      entityId,
      before,
      after,
    });
  }
}

import { writeAudit } from '../audit/audit.service';
import {
  ConflictException,
  ForbiddenException,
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
import { CreatePopulationRecordDto } from './dto/create-population-record.dto';
import { QueryPopulationDto } from './dto/query-population.dto';
import { UpdatePopulationRecordDto } from './dto/update-population-record.dto';

const ENTITY_TYPE = 'PopulationRecord';

const RECORD_INCLUDE = {
  source: {
    select: { id: true, title: true, type: true, year: true, status: true },
  },
} satisfies Prisma.PopulationRecordInclude;

export interface GovernoratePopulationRow {
  governorateId: string;
  nameAr: string;
  nameEn: string | null;
  villagesWithData: number;
  totalPopulation: number;
  latestYear: number | null;
}

@Injectable()
export class PopulationService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    villageId: string,
    dto: CreatePopulationRecordDto,
    actorId: string,
  ) {
    await this.ensureVillageExists(villageId);
    await this.ensureSourceUsable(dto.sourceId);

    try {
      // The record and its audit entry are written together or not at all.
      return await this.prisma.$transaction(async (tx) => {
        const record = await tx.populationRecord.create({
          data: { ...dto, villageId, submittedById: actorId },
          include: RECORD_INCLUDE,
        });
        await this.writeAudit(
          tx,
          actorId,
          AuditAction.CREATE,
          record.id,
          null,
          record,
        );
        return record;
      });
    } catch (error) {
      throw this.mapDuplicate(error);
    }
  }

  /**
   * Population history grouped by year. Records from different sources are never
   * merged or overwritten; a year with different values is flagged as a conflict.
   */
  async getHistory(
    villageId: string,
    query: QueryPopulationDto,
    verifiedOnly = false,
  ) {
    await this.ensureVillageExists(villageId);

    const records = await this.prisma.populationRecord.findMany({
      where: {
        villageId,
        status: verifiedOnly ? VerificationStatus.VERIFIED : query.status,
        ...(verifiedOnly
          ? {
              village: { is: { status: VerificationStatus.VERIFIED } },
              source: { is: { status: VerificationStatus.VERIFIED } },
            }
          : {}),
        year: { gte: query.fromYear, lte: query.toYear },
      },
      include: RECORD_INCLUDE,
      orderBy: [{ year: 'asc' }, { createdAt: 'asc' }],
    });

    const byYear = new Map<number, typeof records>();
    for (const record of records) {
      const list = byYear.get(record.year) ?? [];
      list.push(record);
      byYear.set(record.year, list);
    }

    return {
      villageId,
      status: verifiedOnly ? VerificationStatus.VERIFIED : query.status,
      years: [...byYear.entries()].map(([year, yearRecords]) => ({
        year,
        hasConflict: new Set(yearRecords.map((r) => r.population)).size > 1,
        records: yearRecords,
      })),
    };
  }

  async findOne(id: string, verifiedOnly = false) {
    const record = await this.prisma.populationRecord.findUnique({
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
      include: RECORD_INCLUDE,
    });
    if (!record) {
      throw new NotFoundException(`Population record ${id} not found`);
    }
    return record;
  }

  async update(id: string, dto: UpdatePopulationRecordDto, actorId: string) {
    const existing = await this.findOne(id);
    if (existing.status !== VerificationStatus.PENDING) {
      throw new ConflictException(
        'Only pending records can be edited. Submit a new record to correct reviewed data.',
      );
    }
    if (dto.sourceId) {
      await this.ensureSourceUsable(dto.sourceId);
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.populationRecord.update({
          where: { id },
          data: dto,
          include: RECORD_INCLUDE,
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
    } catch (error) {
      throw this.mapDuplicate(error);
    }
  }

  verify(id: string, reviewerId: string, note?: string) {
    return this.review(id, VerificationStatus.VERIFIED, reviewerId, note);
  }

  reject(id: string, reviewerId: string, note: string) {
    return this.review(id, VerificationStatus.REJECTED, reviewerId, note);
  }

  /** Raw SQL report: latest verified population per village, summed per governorate. */
  populationByGovernorate() {
    return this.prisma.$queryRaw<GovernoratePopulationRow[]>`
      SELECT
        g."id"                                  AS "governorateId",
        g."nameAr"                              AS "nameAr",
        g."nameEn"                              AS "nameEn",
        COUNT(latest."villageId")::int          AS "villagesWithData",
        COALESCE(SUM(latest."population"), 0)::int AS "totalPopulation",
        MAX(latest."year")                      AS "latestYear"
      FROM "Governorate" g
      LEFT JOIN "Village" v ON v."governorateId" = g."id" AND v."status" = 'VERIFIED'
      LEFT JOIN (
        SELECT DISTINCT ON (pr."villageId")
          pr."villageId", pr."population", pr."year"
        FROM "PopulationRecord" pr
        WHERE pr."status" = 'VERIFIED'
          AND EXISTS (
            SELECT 1 FROM "Source" s
            WHERE s."id" = pr."sourceId"
              AND s."status" = 'VERIFIED'
          )
        ORDER BY pr."villageId", pr."year" DESC, pr."reviewedAt" DESC
      ) latest ON latest."villageId" = v."id"
      GROUP BY g."id", g."nameAr", g."nameEn"
      ORDER BY "totalPopulation" DESC
    `;
  }

  private async review(
    id: string,
    status: VerificationStatus,
    reviewerId: string,
    note?: string,
  ) {
    const existing = await this.findOne(id);
    if (existing.submittedById === reviewerId) {
      throw new ForbiddenException('You cannot review a record you submitted');
    }

    return this.prisma.$transaction(async (tx) => {
      // Conditional update: if two editors review at the same moment, only one succeeds.
      const { count } = await tx.populationRecord.updateMany({
        where: { id, status: VerificationStatus.PENDING },
        data: {
          status,
          reviewedById: reviewerId,
          reviewedAt: new Date(),
          reviewNote: note,
        },
      });
      if (count === 0) {
        throw new ConflictException('Only pending records can be reviewed');
      }

      const updated = await tx.populationRecord.findUniqueOrThrow({
        where: { id },
        include: RECORD_INCLUDE,
      });
      const action =
        status === VerificationStatus.VERIFIED
          ? AuditAction.VERIFY
          : AuditAction.REJECT;
      await this.writeAudit(tx, reviewerId, action, id, existing, updated);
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

  private mapDuplicate(error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return new ConflictException(
        'An identical record (same village, year, source and population) already exists',
      );
    }
    return error;
  }
}

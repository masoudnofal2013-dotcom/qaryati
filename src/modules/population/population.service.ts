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
import {
  PUBLIC_REQUIRED_SOURCE_WHERE,
  PUBLIC_VILLAGE_WHERE,
} from '../../common/public-content-filters';
import {
  assertNotAuthor,
  expectedVersion,
  STALE_REVIEW_MESSAGE,
} from '../../common/review-rules';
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
  /** Public villages that have at least one verified record. */
  villagesWithData: number;
  /** Villages whose latest verified year has different values from different sources. */
  villagesWithConflict: number;
  /** Sum using the lowest verified value of each village's latest year. */
  totalPopulationMin: number;
  /** Sum using the highest verified value; equals the min when there are no conflicts. */
  totalPopulationMax: number;
  latestYear: number | null;
}

/** Filter for records a visitor may see: verified, with a verified source and a public village. */
const PUBLIC_RECORD_WHERE = {
  ...PUBLIC_REQUIRED_SOURCE_WHERE,
  village: { is: PUBLIC_VILLAGE_WHERE },
} satisfies Prisma.PopulationRecordWhereInput;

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
    // Visitors get 404 for a village that is not public, instead of an empty list
    // that would reveal the village exists.
    await this.ensureVillageExists(villageId, verifiedOnly);

    const records = await this.prisma.populationRecord.findMany({
      where: {
        villageId,
        ...(verifiedOnly ? PUBLIC_RECORD_WHERE : { status: query.status }),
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
      where: { id, ...(verifiedOnly ? PUBLIC_RECORD_WHERE : {}) },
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
        // Conditional write: if an editor reviewed the record after we read it,
        // nothing is changed, so a verified record can never be edited.
        const { count } = await tx.populationRecord.updateMany({
          where: { id, status: VerificationStatus.PENDING },
          data: dto,
        });
        if (count === 0) {
          throw new ConflictException(
            'The record was reviewed while you were editing it. Reload it and submit a new record if needed.',
          );
        }
        const updated = await tx.populationRecord.findUniqueOrThrow({
          where: { id },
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

  verify(id: string, reviewerId: string, note?: string, expectedUpdatedAt?: string) {
    return this.review(id, VerificationStatus.VERIFIED, reviewerId, note, expectedUpdatedAt);
  }

  reject(id: string, reviewerId: string, note: string, expectedUpdatedAt?: string) {
    return this.review(id, VerificationStatus.REJECTED, reviewerId, note, expectedUpdatedAt);
  }

  /**
   * Raw SQL report per governorate, using only public data (verified records with a
   * verified source, in public villages).
   *
   * For each village the latest verified year is used. If verified sources disagree for
   * that year, the report does not silently pick one: it returns a min/max range and
   * counts the village in `villagesWithConflict`.
   */
  populationByGovernorate() {
    return this.prisma.$queryRaw<GovernoratePopulationRow[]>`
      WITH public_villages AS (
        SELECT v."id", v."governorateId"
        FROM "Village" v
        LEFT JOIN "Source" hs ON hs."id" = v."historySourceId"
        WHERE v."status" = 'VERIFIED'
          AND (v."historySourceId" IS NULL OR hs."status" = 'VERIFIED')
      ),
      verified_records AS (
        SELECT pr."villageId", pr."year", pr."population"
        FROM "PopulationRecord" pr
        JOIN "Source" s ON s."id" = pr."sourceId" AND s."status" = 'VERIFIED'
        JOIN public_villages pv ON pv."id" = pr."villageId"
        WHERE pr."status" = 'VERIFIED'
      ),
      latest_year AS (
        SELECT "villageId", MAX("year") AS "year"
        FROM verified_records
        GROUP BY "villageId"
      ),
      latest AS (
        SELECT r."villageId", r."year",
               MIN(r."population") AS "minPopulation",
               MAX(r."population") AS "maxPopulation"
        FROM verified_records r
        JOIN latest_year ly ON ly."villageId" = r."villageId" AND ly."year" = r."year"
        GROUP BY r."villageId", r."year"
      )
      SELECT
        g."id"                                                         AS "governorateId",
        g."nameAr"                                                     AS "nameAr",
        g."nameEn"                                                     AS "nameEn",
        COUNT(l."villageId")::int                                      AS "villagesWithData",
        (COUNT(l."villageId") FILTER (
          WHERE l."minPopulation" <> l."maxPopulation"))::int          AS "villagesWithConflict",
        COALESCE(SUM(l."minPopulation"), 0)::int                       AS "totalPopulationMin",
        COALESCE(SUM(l."maxPopulation"), 0)::int                       AS "totalPopulationMax",
        MAX(l."year")                                                  AS "latestYear"
      FROM "Governorate" g
      LEFT JOIN public_villages pv ON pv."governorateId" = g."id"
      LEFT JOIN latest l ON l."villageId" = pv."id"
      GROUP BY g."id", g."nameAr", g."nameEn"
      ORDER BY "totalPopulationMax" DESC, g."nameAr"
    `;
  }

  private async review(
    id: string,
    status: VerificationStatus,
    reviewerId: string,
    note?: string,
    expectedUpdatedAt?: string,
  ) {
    const existing = await this.findOne(id);
    if (existing.submittedById === reviewerId) {
      throw new ForbiddenException('You cannot review a record you submitted');
    }

    return this.prisma.$transaction(async (tx) => {
      // Also blocks an editor who changed the record from approving their own change.
      await assertNotAuthor(tx, ENTITY_TYPE, id, reviewerId);

      // Conditional update: only one of two concurrent reviews succeeds, and the review
      // fails if the record changed since the reviewer loaded it (expectedUpdatedAt).
      const { count } = await tx.populationRecord.updateMany({
        where: { id, status: VerificationStatus.PENDING, ...expectedVersion(expectedUpdatedAt) },
        data: {
          status,
          reviewedById: reviewerId,
          reviewedAt: new Date(),
          reviewNote: note,
        },
      });
      if (count === 0) {
        const current = await tx.populationRecord.findUnique({
          where: { id },
          select: { status: true },
        });
        throw new ConflictException(
          current?.status === VerificationStatus.PENDING
            ? STALE_REVIEW_MESSAGE
            : 'Only pending records can be reviewed',
        );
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

  private async ensureVillageExists(villageId: string, publicOnly = false) {
    const village = await this.prisma.village.findUnique({
      where: { id: villageId, ...(publicOnly ? PUBLIC_VILLAGE_WHERE : {}) },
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

import { VerificationStatus } from '../../generated/prisma/client';
import {
  PUBLIC_VILLAGE_WHERE,
  PUBLIC_REQUIRED_SOURCE_WHERE,
  PUBLIC_OPTIONAL_SOURCE_WHERE,
  PUBLIC_NEARBY_WHERE,
} from '../../common/public-content-filters';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AuditAction, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { GeocodingService } from '../geography/geocoding/geocoding.service';
import {
  ExternalServiceError,
  GeocodeResult,
} from '../geography/geocoding/geocoding.types';
import { CreateVillageNameDto } from './dto/create-village-name.dto';
import { CreateVillageDto } from './dto/create-village.dto';
import { QueryVillagesDto, VillageSortField } from './dto/query-villages.dto';
import { UpdateVillageDto } from './dto/update-village.dto';
import { reviewContent, ReviewInput, ReviewStatus } from './review-content';
import { writeAudit } from './write-audit';

const LIST_INCLUDE = {
  governorate: { select: { id: true, nameAr: true, nameEn: true } },
  localAuthority: {
    select: { id: true, nameAr: true, nameEn: true, type: true },
  },
} satisfies Prisma.VillageInclude;

const DETAIL_INCLUDE = {
  ...LIST_INCLUDE,
  historySource: { select: { id: true, title: true, type: true } },
  names: { orderBy: [{ type: 'asc' }, { name: 'asc' }] },
  nearbyPlaces: {
    include: {
      relatedVillage: { select: { id: true, nameAr: true, nameEn: true } },
    },
  },
  _count: {
    select: {
      populationRecords: true,
      historicalEvents: true,
      landmarks: true,
      heritageItems: true,
      economicActivities: true,
      publicFacilities: true,
    },
  },
} satisfies Prisma.VillageInclude;

// Whitelisted ORDER BY columns for the raw SQL search (never interpolate user input here).
const PUBLIC_DETAIL_INCLUDE = {
  ...DETAIL_INCLUDE,
  names: {
    ...DETAIL_INCLUDE.names,
    where: PUBLIC_OPTIONAL_SOURCE_WHERE,
  },
  nearbyPlaces: {
    ...DETAIL_INCLUDE.nearbyPlaces,
    where: PUBLIC_NEARBY_WHERE,
  },
  _count: {
    select: {
      populationRecords: { where: PUBLIC_REQUIRED_SOURCE_WHERE },
      historicalEvents: { where: PUBLIC_REQUIRED_SOURCE_WHERE },
      landmarks: { where: PUBLIC_OPTIONAL_SOURCE_WHERE },
      heritageItems: { where: PUBLIC_OPTIONAL_SOURCE_WHERE },
      economicActivities: { where: PUBLIC_OPTIONAL_SOURCE_WHERE },
      publicFacilities: { where: PUBLIC_OPTIONAL_SOURCE_WHERE },
    },
  },
} satisfies Prisma.VillageInclude;

/** pg_trgm indexes need at least 3 characters; shorter terms use the plain ILIKE query. */
export const MIN_TRIGRAM_SEARCH_LENGTH = 3;

/**
 * Number of letters and digits in the search term. pg_trgm only builds trigrams from letters
 * and digits, so spaces, punctuation, Arabic diacritics and tatweel do not count.
 */
export function searchableLength(term: string): number {
  // Tatweel (U+0640) is a Unicode "letter" (Lm) but only stretches a word, so drop it first.
  return term.replace(/\u0640/g, '').match(/[\p{L}\p{N}]/gu)?.length ?? 0;
}

const SORT_COLUMNS: Record<VillageSortField, Prisma.Sql> = {
  nameAr: Prisma.sql`v."nameAr"`,
  nameEn: Prisma.sql`v."nameEn"`,
  createdAt: Prisma.sql`v."createdAt"`,
};

@Injectable()
export class VillagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly geocoding: GeocodingService,
  ) {}

  async findAll(query: QueryVillagesDto, verifiedOnly = false) {
    if (verifiedOnly) {
      query = { ...query, status: VerificationStatus.VERIFIED };
    }
    const { data, total } = query.search
      ? await this.searchByAnyName(query, query.search, verifiedOnly)
      : await this.listWithFilters(query, verifiedOnly);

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
    const village = await this.prisma.village.findUnique({
      where: {
        id,
        ...(verifiedOnly ? PUBLIC_VILLAGE_WHERE : {}),
      },
      include: verifiedOnly ? PUBLIC_DETAIL_INCLUDE : DETAIL_INCLUDE,
    });
    if (!village) {
      throw new NotFoundException(`Village ${id} not found`);
    }
    return village;
  }

  async create(dto: CreateVillageDto, actorId: string) {
    await this.validateAdministration(dto.governorateId, dto.localAuthorityId);
    assertCoordinatePair(dto.latitude, dto.longitude);
    if (dto.historySourceId) {
      await this.ensureSourceExists(dto.historySourceId);
    }

    return this.prisma.$transaction(async (tx) => {
      const village = await tx.village.create({
        data: dto,
        include: LIST_INCLUDE,
      });
      await writeAudit(tx, {
        actorId,
        action: AuditAction.CREATE,
        entityType: 'Village',
        entityId: village.id,
        after: village,
      });
      return village;
    });
  }

  async update(id: string, dto: UpdateVillageDto, actorId: string) {
    const existing = await this.getVillageOrThrow(id);

    // Validate the values the village will have after the update, not only the changed ones.
    const governorateId = dto.governorateId ?? existing.governorateId;
    const localAuthorityId =
      dto.localAuthorityId !== undefined
        ? dto.localAuthorityId
        : existing.localAuthorityId;
    await this.validateAdministration(governorateId, localAuthorityId);
    assertCoordinatePair(
      dto.latitude !== undefined ? dto.latitude : existing.latitude,
      dto.longitude !== undefined ? dto.longitude : existing.longitude,
    );
    if (dto.historySourceId) {
      await this.ensureSourceExists(dto.historySourceId);
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.village.update({
        where: { id, updatedAt: existing.updatedAt },
        // Any edit sends the village back to review, even if it was verified
        // (same policy as sources): visitors must only see content someone checked.
        data: { ...dto, status: VerificationStatus.PENDING, updatedAt: nextVillageTimestamp(existing.updatedAt) },
        include: LIST_INCLUDE,
      });
      await writeAudit(tx, {
        actorId,
        action: AuditAction.UPDATE,
        entityType: 'Village',
        entityId: id,
        before: existing,
        after: updated,
      });
      return updated;
    }).catch(handleVillageWriteConflict);
  }

  async remove(id: string, actorId: string) {
    const existing = await this.getVillageOrThrow(id);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.village.delete({ where: { id, updatedAt: existing.updatedAt } });
        await writeAudit(tx, {
          actorId,
          action: AuditAction.DELETE,
          entityType: 'Village',
          entityId: id,
          before: existing,
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          'This village still has related records (names, population, history...) and cannot be deleted',
        );
      }
      handleVillageWriteConflict(error);
    }
  }

  /**
   * Fills the village coordinates from the external geocoding provider.
   * Kept separate from create/update on purpose: a slow or failing external service
   * must never block or break normal writes.
   */
  async geocode(id: string, overwrite: boolean, actorId: string) {
    const village = await this.prisma.village.findUnique({
      where: { id },
      include: { governorate: { select: { nameAr: true, nameEn: true } } },
    });
    if (!village) {
      throw new NotFoundException(`Village ${id} not found`);
    }
    if (village.latitude !== null && village.longitude !== null && !overwrite) {
      throw new ConflictException(
        'Village already has coordinates; use overwrite=true to replace them',
      );
    }

    // OpenStreetMap often files villages under areas that are not the governorate name
    // (e.g. "Area B, West Bank"), so "name, governorate" can miss. Try from the most
    // specific query to the least specific and stop at the first match.
    const governorateName =
      village.governorate.nameEn ?? village.governorate.nameAr;
    const candidates = [
      ...new Set(
        [
          `${village.nameEn ?? village.nameAr}, ${governorateName}`,
          village.nameEn,
          village.nameAr,
        ].filter((q): q is string => Boolean(q)),
      ),
    ];

    let result: GeocodeResult | null = null;
    try {
      for (const query of candidates) {
        result = await this.geocoding.geocode(query);
        if (result) {
          break;
        }
      }
    } catch (error) {
      if (error instanceof ExternalServiceError) {
        throw new ServiceUnavailableException(
          'Geocoding service is temporarily unavailable, try again later',
        );
      }
      throw error;
    }
    if (!result) {
      throw new NotFoundException(
        `No location found (tried: ${candidates.join(' | ')})`,
      );
    }
    const found = result;
    // The provider may have taken several seconds; do not overwrite a newer edit.

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.village.update({
        where: { id, updatedAt: village.updatedAt },
        // Coordinates from OpenStreetMap can point to another place with the same name,
        // so a geocoded village goes back to review like any other edit.
        data: {
          latitude: found.latitude,
          longitude: found.longitude,
          status: VerificationStatus.PENDING,
          updatedAt: nextVillageTimestamp(village.updatedAt),
        },
        include: LIST_INCLUDE,
      });
      await writeAudit(tx, {
        actorId,
        action: AuditAction.UPDATE,
        entityType: 'Village',
        entityId: id,
        before: village,
        after: { ...updated, geocodedFrom: found.displayName },
      });
      return { village: updated, geocoding: found };
    }).catch(handleVillageWriteConflict);
  }

  /** Verify or reject a pending village (ADMIN / EDITOR, never the village's own author). */
  review(id: string, status: ReviewStatus, reviewerId: string, input: ReviewInput) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.village.findUnique({ where: { id } });
      if (!before) throw new NotFoundException(`Village ${id} not found`);
      return reviewContent(
        tx,
        {
          entityType: 'Village',
          entityId: id,
          load: async () => before,
          notFound: () => new NotFoundException(`Village ${id} not found`),
          setStatus: (where, newStatus) =>
            tx.village.updateMany({
              where: { id, updatedAt: before.updatedAt, AND: [where] },
              data: { status: newStatus, updatedAt: nextVillageTimestamp(before.updatedAt) },
            }),
          reload: () =>
            tx.village.findUniqueOrThrow({ where: { id }, include: LIST_INCLUDE }),
        },
        status,
        reviewerId,
        input,
      );
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(handleVillageWriteConflict);
  }

  // ---------- alternative / historical names ----------

  async listNames(villageId: string, verifiedOnly = false) {
    // Visitors get 404 for a village that is not public, instead of an empty list
    // that would reveal the village exists.
    await this.getVillageOrThrow(villageId, verifiedOnly);
    return this.prisma.villageName.findMany({
      where: {
        villageId,
        ...(verifiedOnly
          ? {
              ...PUBLIC_OPTIONAL_SOURCE_WHERE,
              village: { is: PUBLIC_VILLAGE_WHERE },
            }
          : {}),
      },
      include: { source: { select: { id: true, title: true } } },
      orderBy: [{ type: 'asc' }, { name: 'asc' }],
    });
  }

  async addName(villageId: string, dto: CreateVillageNameDto, actorId: string) {
    await this.getVillageOrThrow(villageId);
    if (dto.sourceId) {
      await this.ensureSourceExists(dto.sourceId);
    }
    const duplicate = await this.prisma.villageName.findFirst({
      where: {
        villageId,
        type: dto.type,
        name: { equals: dto.name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new ConflictException(
        'This name is already recorded for the village',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const name = await tx.villageName.create({ data: { ...dto, villageId } });
      await writeAudit(tx, {
        actorId,
        action: AuditAction.CREATE,
        entityType: 'VillageName',
        entityId: name.id,
        after: name,
      });
      return name;
    });
  }

  /** Verify or reject a pending alternative/historical name of a village. */
  reviewName(
    villageId: string,
    nameId: string,
    status: ReviewStatus,
    reviewerId: string,
    input: ReviewInput,
  ) {
    // The name must belong to the village in the URL, so ids from different villages cannot be mixed.
    const scope = { id: nameId, villageId };
    return this.prisma.$transaction((tx) =>
      reviewContent(
        tx,
        {
          entityType: 'VillageName',
          entityId: nameId,
          load: () => tx.villageName.findFirst({ where: scope }),
          notFound: () =>
            new NotFoundException(`Name ${nameId} not found for this village`),
          setStatus: (where, newStatus) =>
            tx.villageName.updateMany({
              where: { ...scope, ...where },
              data: { status: newStatus },
            }),
          reload: () =>
            tx.villageName.findUniqueOrThrow({
              where: { id: nameId },
              include: { source: { select: { id: true, title: true } } },
            }),
        },
        status,
        reviewerId,
        input,
      ),
    );
  }

  async removeName(villageId: string, nameId: string, actorId: string) {
    const name = await this.prisma.villageName.findFirst({
      where: { id: nameId, villageId },
    });
    if (!name) {
      throw new NotFoundException(`Name ${nameId} not found for this village`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.villageName.delete({ where: { id: nameId } });
      await writeAudit(tx, {
        actorId,
        action: AuditAction.DELETE,
        entityType: 'VillageName',
        entityId: nameId,
        before: name,
      });
    });
  }

  // ---------- helpers ----------

  private async listWithFilters(
  query: QueryVillagesDto,
  verifiedOnly = false,
) {
  const where: Prisma.VillageWhereInput = {
    governorateId: query.governorateId,
    localAuthorityId: query.localAuthorityId,
    status: query.status,
    ...(verifiedOnly ? PUBLIC_VILLAGE_WHERE : {}),
  };

  const orderBy: Prisma.VillageOrderByWithRelationInput =
    query.sortBy === 'nameEn'
      ? {
          nameEn: {
            sort: query.order,
            nulls: 'last',
          },
        }
      : {
          [query.sortBy]: query.order,
        };

  const [data, total] = await this.prisma.$transaction([
    this.prisma.village.findMany({
      where,
      include: LIST_INCLUDE,
      orderBy: [orderBy, { id: 'asc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    this.prisma.village.count({ where }),
  ]);

  return { data, total };
}

  /**
   * Raw SQL search across the Arabic name, English name and every alternative or
   * historical name in "VillageName", with filters, sorting and pagination in one query.
   *
   * Arabic-aware (see docs/adr/ADR-arabic-search.md): both the stored names and the search
   * term go through the same SQL function, qaryati_normalize(), which removes diacritics and
   * tatweel and unifies hamza forms, ta marbuta / ha and alef maqsura / ya. So "بيت إجزا" and
   * "بيت اجزا", or "سبسطية" and "سبسطيه", find the same villages.
   *
   * Each name source is a separate branch of a UNION, so every branch can use its own pg_trgm
   * GIN index on qaryati_normalize(...). Terms shorter than 3 letters cannot use a trigram
   * index, so they keep the previous plain ILIKE query (which is faster in that case).
   *
   * Values are passed as parameters (tagged template), so the query is safe from SQL injection.
   */
  private async searchByAnyName(
    query: QueryVillagesDto,
    search: string,
    verifiedOnly = false,
  ) {
    const escaped = search.replace(/[\\%_]/g, '\\$&');
    const useTrigramIndex = searchableLength(search) >= MIN_TRIGRAM_SEARCH_LENGTH;

    const publicNameFilter = verifiedOnly
      ? Prisma.sql`
          AND n."status" = 'VERIFIED'
          AND (
            n."sourceId" IS NULL
            OR EXISTS (
              SELECT 1 FROM "Source" ns
              WHERE ns."id" = n."sourceId"
                AND ns."status" = 'VERIFIED'
            )
          )`
      : Prisma.empty;

    const matches = useTrigramIndex
      ? Prisma.sql`
          SELECT v."id" FROM "Village" v, term
          WHERE qaryati_normalize(v."nameAr") LIKE term.pattern
          UNION
          SELECT v."id" FROM "Village" v, term
          WHERE qaryati_normalize(v."nameEn") LIKE term.pattern
          UNION
          SELECT n."villageId" FROM "VillageName" n, term
          WHERE qaryati_normalize(n."name") LIKE term.pattern
          ${publicNameFilter}`
      : Prisma.sql`
          SELECT v."id" FROM "Village" v, term
          WHERE v."nameAr" ILIKE term.raw_pattern OR v."nameEn" ILIKE term.raw_pattern
          UNION
          SELECT n."villageId" FROM "VillageName" n, term
          WHERE n."name" ILIKE term.raw_pattern
          ${publicNameFilter}`;

    const conditions: Prisma.Sql[] = [Prisma.sql`TRUE`];
    if (query.governorateId) {
      conditions.push(
        Prisma.sql`v."governorateId" = ${query.governorateId}::uuid`,
      );
    }
    if (query.localAuthorityId) {
      conditions.push(
        Prisma.sql`v."localAuthorityId" = ${query.localAuthorityId}::uuid`,
      );
    }
    if (query.status) {
      conditions.push(
        Prisma.sql`v."status" = ${query.status}::"VerificationStatus"`,
      );
    }
    if (verifiedOnly) {
      conditions.push(Prisma.sql`
        (
          v."historySourceId" IS NULL
          OR EXISTS (
            SELECT 1 FROM "Source" hs
            WHERE hs."id" = v."historySourceId"
              AND hs."status" = 'VERIFIED'
          )
        )
      `);
    }

    const direction =
      query.order === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;

    const rows = await this.prisma.$queryRaw<{ id: string; total: number }[]>`
      WITH term AS (
        SELECT '%' || qaryati_normalize(${escaped}) || '%' AS pattern,
               '%' || ${escaped} || '%' AS raw_pattern
      ),
      matches AS (${matches})
      SELECT v."id", COUNT(*) OVER()::int AS "total"
      FROM "Village" v
      JOIN matches m ON m."id" = v."id"
      WHERE ${Prisma.join(conditions, ' AND ')}
      ORDER BY ${SORT_COLUMNS[query.sortBy]} ${direction} NULLS LAST, v."id"
      LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}
    `;
    if (rows.length === 0) {
      return { data: [], total: 0 };
    }

    const ids = rows.map((row) => row.id);
    const villages = await this.prisma.village.findMany({
      where: {
        id: { in: ids },
        ...(verifiedOnly ? PUBLIC_VILLAGE_WHERE : {}),
      },
      include: LIST_INCLUDE,
    });
    // findMany does not keep the SQL order, so restore it.
    const byId = new Map(villages.map((v) => [v.id, v]));
    const data = ids.map((id) => byId.get(id)).filter((v) => v !== undefined);
    return { data, total: rows[0].total };
  }

  private async getVillageOrThrow(id: string, publicOnly = false) {
    const village = await this.prisma.village.findUnique({
      where: { id, ...(publicOnly ? PUBLIC_VILLAGE_WHERE : {}) },
    });
    if (!village) {
      throw new NotFoundException(`Village ${id} not found`);
    }
    return village;
  }

  private async validateAdministration(
    governorateId: string,
    localAuthorityId?: string | null,
  ) {
    const governorate = await this.prisma.governorate.findUnique({
      where: { id: governorateId },
      select: { id: true },
    });
    if (!governorate) {
      throw new NotFoundException(`Governorate ${governorateId} not found`);
    }
    if (!localAuthorityId) {
      return;
    }
    const authority = await this.prisma.localAuthority.findUnique({
      where: { id: localAuthorityId },
      select: { governorateId: true },
    });
    if (!authority) {
      throw new NotFoundException(
        `Local authority ${localAuthorityId} not found`,
      );
    }
    if (authority.governorateId !== governorateId) {
      throw new UnprocessableEntityException(
        'Local authority does not belong to the selected governorate',
      );
    }
  }

  private async ensureSourceExists(sourceId: string) {
    const source = await this.prisma.source.findUnique({
      where: { id: sourceId },
      select: { id: true },
    });
    if (!source) {
      throw new NotFoundException(`Source ${sourceId} not found`);
    }
  }
}

function assertCoordinatePair(
  latitude?: number | null,
  longitude?: number | null,
) {
  const hasLat = latitude !== undefined && latitude !== null;
  const hasLon = longitude !== undefined && longitude !== null;
  if (hasLat !== hasLon) {
    throw new BadRequestException(
      'latitude and longitude must be provided together',
    );
  }
}

// Keep the concurrency token distinct even when two writes happen in the same millisecond.
function nextVillageTimestamp(previous: Date): Date {
  return new Date(Math.max(Date.now(), previous.getTime() + 1));
}

function handleVillageWriteConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === 'P2025' || error.code === 'P2034')) {
    throw new ConflictException('Village changed concurrently; reload and try again');
  }
  throw error;
}

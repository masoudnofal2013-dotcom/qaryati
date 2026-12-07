import { Injectable, Logger } from '@nestjs/common';
import { Readable } from 'node:stream';

import { PUBLIC_VILLAGE_WHERE } from '../../common/public-content-filters';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { QueryVillageMapDto } from './dto/query-village-map.dto';

/** How many villages are read from the database, and held in memory, at a time. */
export const MAP_BATCH_SIZE = 500;

const MAP_SELECT = {
  id: true,
  nameAr: true,
  nameEn: true,
  latitude: true,
  longitude: true,
  elevationMeters: true,
  status: true,
  governorate: { select: { id: true, nameAr: true, nameEn: true } },
} satisfies Prisma.VillageSelect;

type MapVillage = Prisma.VillageGetPayload<{ select: typeof MAP_SELECT }>;

export function toFeature({ id, latitude, longitude, ...properties }: MapVillage) {
  return {
    type: 'Feature' as const,
    id,
    // GeoJSON order is [longitude, latitude].
    geometry: { type: 'Point' as const, coordinates: [longitude!, latitude!] },
    properties,
  };
}

/**
 * Villages with coordinates as a GeoJSON FeatureCollection, written while it is read.
 * Only one batch is in memory at a time, so memory use does not grow with the number of villages.
 */
@Injectable()
export class VillageMapService {
  private readonly logger = new Logger(VillageMapService.name);

  constructor(private readonly prisma: PrismaService) {}

  async openFeatureCollection(query: QueryVillageMapDto, verifiedOnly: boolean): Promise<Readable> {
    const where: Prisma.VillageWhereInput = {
      latitude: { not: null },
      longitude: { not: null },
      governorateId: query.governorateId,
      ...(verifiedOnly ? PUBLIC_VILLAGE_WHERE : { status: query.status }),
    };
    // The first batch is read before the response starts, so a database failure is still
    // a normal error response. A later failure can only cut the response short.
    const first = await this.readBatch(where);
    return Readable.from(this.write(where, first), { objectMode: false });
  }

  private async *write(where: Prisma.VillageWhereInput, first: MapVillage[]) {
    yield '{"type":"FeatureCollection","features":[';
    let batch = first;
    let separator = '';
    while (batch.length > 0) {
      yield separator + batch.map((village) => JSON.stringify(toFeature(village))).join(',');
      separator = ',';
      if (batch.length < MAP_BATCH_SIZE) break;
      try {
        batch = await this.readBatch(where, batch[batch.length - 1].id);
      } catch (error) {
        this.logger.error(`Map stream interrupted: ${(error as Error).name}`);
        throw error;
      }
    }
    yield ']}';
  }

  /** Keyset pagination on the primary key: every batch costs the same, however far in it is. */
  private readBatch(where: Prisma.VillageWhereInput, afterId?: string) {
    return this.prisma.village.findMany({
      where: { ...where, ...(afterId ? { id: { gt: afterId } } : {}) },
      select: MAP_SELECT,
      orderBy: { id: 'asc' },
      take: MAP_BATCH_SIZE,
    });
  }
}

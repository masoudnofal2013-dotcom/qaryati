import {
  PUBLIC_VILLAGE_WHERE,
  PUBLIC_NEARBY_WHERE,
} from '../../common/public-content-filters';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditAction, PlaceType } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { writeAudit } from '../villages/write-audit';
import { distanceKm } from './distance';
import { CreateNearbyPlaceDto } from './dto/create-nearby-place.dto';

const ENTITY_TYPE = 'NearbyPlace';

@Injectable()
export class NearbyPlacesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(villageId: string, verifiedOnly = false) {
    await this.getVillage(villageId);
    return this.prisma.nearbyPlace.findMany({
      where: {
        villageId,
        ...(verifiedOnly
          ? {
              ...PUBLIC_NEARBY_WHERE,
              village: { is: PUBLIC_VILLAGE_WHERE },
            }
          : {}),
      },
      include: {
        relatedVillage: { select: { id: true, nameAr: true, nameEn: true } },
      },
      orderBy: [
        { distanceKm: { sort: 'asc', nulls: 'last' } },
        { nameAr: 'asc' },
      ],
    });
  }

  async add(villageId: string, dto: CreateNearbyPlaceDto, actorId: string) {
    const village = await this.getVillage(villageId);
    let nameAr = dto.nameAr;
    let nameEn = dto.nameEn;
    let distance = dto.distanceKm;

    if (dto.relatedVillageId) {
      if (dto.relatedVillageId === villageId) {
        throw new BadRequestException('A village cannot be nearby to itself');
      }
      const related = await this.getVillage(dto.relatedVillageId);
      const duplicate = await this.prisma.nearbyPlace.findFirst({
        where: { villageId, relatedVillageId: related.id },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException('This village is already listed as nearby');
      }
      nameAr ??= related.nameAr;
      nameEn ??= related.nameEn ?? undefined;
      if (
        distance === undefined &&
        hasCoordinates(village) &&
        hasCoordinates(related)
      ) {
        distance = distanceKm(village, related);
      }
    }

    if (!nameAr) {
      throw new BadRequestException(
        'nameAr is required when relatedVillageId is not given',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const place = await tx.nearbyPlace.create({
        data: {
          villageId,
          relatedVillageId: dto.relatedVillageId,
          nameAr,
          nameEn,
          type: dto.type ?? PlaceType.VILLAGE,
          distanceKm: distance,
        },
      });
      await writeAudit(tx, {
        actorId,
        action: AuditAction.CREATE,
        entityType: ENTITY_TYPE,
        entityId: place.id,
        after: place,
      });
      return place;
    });
  }

  async remove(villageId: string, nearbyId: string, actorId: string) {
    const place = await this.prisma.nearbyPlace.findFirst({
      where: { id: nearbyId, villageId },
    });
    if (!place) {
      throw new NotFoundException(
        `Nearby place ${nearbyId} not found for this village`,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.nearbyPlace.delete({ where: { id: nearbyId } });
      await writeAudit(tx, {
        actorId,
        action: AuditAction.DELETE,
        entityType: ENTITY_TYPE,
        entityId: nearbyId,
        before: place,
      });
    });
  }

  private async getVillage(id: string) {
    const village = await this.prisma.village.findUnique({
      where: { id },
      select: {
        id: true,
        nameAr: true,
        nameEn: true,
        latitude: true,
        longitude: true,
      },
    });
    if (!village) {
      throw new NotFoundException(`Village ${id} not found`);
    }
    return village;
  }
}

function hasCoordinates(v: {
  latitude: number | null;
  longitude: number | null;
}): v is { latitude: number; longitude: number } {
  return v.latitude !== null && v.longitude !== null;
}

import { Injectable, NotFoundException } from '@nestjs/common';
import { PublicFacility, VerificationStatus } from '../../generated/prisma/client';
import { Paginated, toPaginated } from '../../common/pagination-query.dto';
import { assertCoordinatesPair, villageNotFound } from '../../common/village-content.rules';
import { CreateFacilitiesDto } from './dto/create-facilities.dto';
import { FacilitiesQueryDto } from './dto/facilities-query.dto';
import { UpdateFacilitiesDto } from './dto/update-facilities.dto';
import { FacilitiesRepository } from './facilities.repository';

// TODO(auth): when Member 1 merges auth + audit:
//   - receive the current user in create/update/remove
//   - CONTRIBUTOR â†’ PENDING, EDITOR/ADMIN â†’ VERIFIED
//   - wrap each write + auditService.log() in one transaction

@Injectable()
export class FacilitiesService {
  constructor(private readonly repo: FacilitiesRepository) {}

  async listForVillage(villageId: string, q: FacilitiesQueryDto, verifiedOnly = false): Promise<Paginated<PublicFacility>> {
    await this.assertVillageExists(villageId);
    const [rows, total] = await this.repo.findMany({
      where: {
        villageId,
        status: verifiedOnly ? VerificationStatus.VERIFIED : q.status,
        ...(q.type && { type: q.type }),
        ...(verifiedOnly ? {
          village: { is: { status: VerificationStatus.VERIFIED } },
          OR: [
            { sourceId: null },
            { source: { is: { status: VerificationStatus.VERIFIED } } },
          ],
        } : {}),
      },
      orderBy: { [q.sortBy]: q.order },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return toPaginated(rows, total, q.page, q.limit);
  }

  async getById(id: string, verifiedOnly = false): Promise<PublicFacility> {
    const item = await (verifiedOnly ? this.repo.findById(id, true) : this.repo.findById(id));
    if (!item) {
      throw new NotFoundException({ code: 'FACILITY_NOT_FOUND', message: `Facility ${id} not found` });
    }
    return item;
  }

  async create(villageId: string, dto: CreateFacilitiesDto): Promise<PublicFacility> {
    await this.assertVillageExists(villageId);
    assertCoordinatesPair(dto.latitude, dto.longitude);
    return this.repo.create({ ...dto, villageId, status: VerificationStatus.PENDING });
  }

  async update(id: string, dto: UpdateFacilitiesDto): Promise<PublicFacility> {
    const before = await this.getById(id);
    assertCoordinatesPair(dto.latitude ?? before.latitude, dto.longitude ?? before.longitude);
    return this.repo.update(id, dto);
  }

  async remove(id: string): Promise<void> {
    await this.getById(id);
    await this.repo.delete(id);
  }

  private async assertVillageExists(villageId: string): Promise<void> {
    if (!(await this.repo.villageExists(villageId))) throw villageNotFound(villageId);
  }
}


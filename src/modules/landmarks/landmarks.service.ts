import { Injectable, NotFoundException } from '@nestjs/common';
import { Landmark, VerificationStatus } from '../../generated/prisma/client';
import { Paginated, toPaginated } from '../../common/pagination-query.dto';
import { assertCoordinatesPair, villageNotFound } from '../../common/village-content.rules';
import { CreateLandmarkDto } from './dto/create-landmark.dto';
import { LandmarkQueryDto } from './dto/landmark-query.dto';
import { UpdateLandmarkDto } from './dto/update-landmark.dto';
import { LandmarksRepository } from './landmarks.repository';

// TODO(auth): when Member 1 merges auth + audit:
//   - receive the current user in create/update/remove
//   - CONTRIBUTOR â†’ PENDING, EDITOR/ADMIN â†’ VERIFIED
//   - wrap each write + auditService.log() in one transaction

@Injectable()
export class LandmarksService {
  constructor(private readonly repo: LandmarksRepository) {}

  async listForVillage(villageId: string, q: LandmarkQueryDto, verifiedOnly = false): Promise<Paginated<Landmark>> {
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

  async getById(id: string, verifiedOnly = false): Promise<Landmark> {
    const landmark = await (verifiedOnly ? this.repo.findById(id, true) : this.repo.findById(id));
    if (!landmark) {
      throw new NotFoundException({ code: 'LANDMARK_NOT_FOUND', message: `Landmark ${id} not found` });
    }
    return landmark;
  }

  async create(villageId: string, dto: CreateLandmarkDto): Promise<Landmark> {
    await this.assertVillageExists(villageId);
    assertCoordinatesPair(dto.latitude, dto.longitude);
    return this.repo.create({ ...dto, villageId, status: VerificationStatus.PENDING });
  }

  async update(id: string, dto: UpdateLandmarkDto): Promise<Landmark> {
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

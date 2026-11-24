import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Landmark, VerificationStatus } from '../../generated/prisma/client';
import { Paginated, toPaginated } from '../../common/pagination-query.dto';
import { CreateLandmarkDto } from './dto/create-landmark.dto';
import { LandmarkQueryDto } from './dto/landmark-query.dto';
import { UpdateLandmarkDto } from './dto/update-landmark.dto';
import { LandmarksRepository } from './landmarks.repository';

// TODO(auth): when Member 1 merges auth + audit:
//   - receive the current user in create/update/remove
//   - CONTRIBUTOR → PENDING, EDITOR/ADMIN → VERIFIED
//   - wrap each write + auditService.log() in one transaction

@Injectable()
export class LandmarksService {
  constructor(private readonly repo: LandmarksRepository) {}

  async listForVillage(villageId: string, q: LandmarkQueryDto): Promise<Paginated<Landmark>> {
    await this.assertVillageExists(villageId);
    const [rows, total] = await this.repo.findMany({
      where: { villageId, status: q.status, ...(q.type && { type: q.type }) },
      orderBy: { [q.sortBy]: q.order },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return toPaginated(rows, total, q.page, q.limit);
  }

  async getById(id: string): Promise<Landmark> {
    const landmark = await this.repo.findById(id);
    if (!landmark) throw this.notFound(id);
    return landmark;
  }

  async create(villageId: string, dto: CreateLandmarkDto): Promise<Landmark> {
    await this.assertVillageExists(villageId);
    this.assertCoordinatesPair(dto.latitude, dto.longitude);
    return this.repo.create({ ...dto, villageId, status: VerificationStatus.PENDING });
  }

  async update(id: string, dto: UpdateLandmarkDto): Promise<Landmark> {
    const before = await this.getById(id);
    this.assertCoordinatesPair(dto.latitude ?? before.latitude, dto.longitude ?? before.longitude);
    return this.repo.update(id, dto);
  }

  async remove(id: string): Promise<void> {
    await this.getById(id);
    await this.repo.delete(id);
  }

  // ---- domain rules ----

  private async assertVillageExists(villageId: string): Promise<void> {
    if (!(await this.repo.villageExists(villageId))) {
      throw new NotFoundException({ code: 'VILLAGE_NOT_FOUND', message: `Village ${villageId} not found` });
    }
  }

  /** A location only makes sense as a full pair. */
  private assertCoordinatesPair(lat?: number | null, lng?: number | null): void {
    if ((lat == null) !== (lng == null)) {
      throw new BadRequestException({
        code: 'INVALID_COORDINATES',
        message: 'latitude and longitude must be provided together',
      });
    }
  }

  private notFound(id: string) {
    return new NotFoundException({ code: 'LANDMARK_NOT_FOUND', message: `Landmark ${id} not found` });
  }
}

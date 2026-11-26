import { Injectable, NotFoundException } from '@nestjs/common';
import { HeritageItem, VerificationStatus } from '../../generated/prisma/client';
import { Paginated, toPaginated } from '../../common/pagination-query.dto';
import { villageNotFound } from '../../common/village-content.rules';
import { CreateHeritageDto } from './dto/create-heritage.dto';
import { HeritageQueryDto } from './dto/heritage-query.dto';
import { UpdateHeritageDto } from './dto/update-heritage.dto';
import { HeritageRepository } from './heritage.repository';

// TODO(auth): when Member 1 merges auth + audit:
//   - receive the current user in create/update/remove
//   - CONTRIBUTOR â†’ PENDING, EDITOR/ADMIN â†’ VERIFIED
//   - wrap each write + auditService.log() in one transaction

@Injectable()
export class HeritageService {
  constructor(private readonly repo: HeritageRepository) {}

  async listForVillage(villageId: string, q: HeritageQueryDto, verifiedOnly = false): Promise<Paginated<HeritageItem>> {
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

  async getById(id: string, verifiedOnly = false): Promise<HeritageItem> {
    const item = await (verifiedOnly ? this.repo.findById(id, true) : this.repo.findById(id));
    if (!item) {
      throw new NotFoundException({ code: 'HERITAGE_ITEM_NOT_FOUND', message: `Heritage item ${id} not found` });
    }
    return item;
  }

  async create(villageId: string, dto: CreateHeritageDto): Promise<HeritageItem> {
    await this.assertVillageExists(villageId);
    return this.repo.create({ ...dto, villageId, status: VerificationStatus.PENDING });
  }

  async update(id: string, dto: UpdateHeritageDto): Promise<HeritageItem> {
    await this.getById(id);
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


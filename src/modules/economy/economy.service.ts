import { Injectable, NotFoundException } from '@nestjs/common';
import { EconomicActivity, VerificationStatus } from '../../generated/prisma/client';
import { Paginated, toPaginated } from '../../common/pagination-query.dto';
import { villageNotFound } from '../../common/village-content.rules';
import { CreateEconomyDto } from './dto/create-economy.dto';
import { EconomyQueryDto } from './dto/economy-query.dto';
import { UpdateEconomyDto } from './dto/update-economy.dto';
import { EconomyRepository } from './economy.repository';

// TODO(auth): when Member 1 merges auth + audit:
//   - receive the current user in create/update/remove
//   - CONTRIBUTOR → PENDING, EDITOR/ADMIN → VERIFIED
//   - wrap each write + auditService.log() in one transaction

@Injectable()
export class EconomyService {
  constructor(private readonly repo: EconomyRepository) {}

  async listForVillage(villageId: string, q: EconomyQueryDto): Promise<Paginated<EconomicActivity>> {
    await this.assertVillageExists(villageId);
    const [rows, total] = await this.repo.findMany({
      where: { villageId, status: q.status, ...(q.type && { type: q.type }) },
      orderBy: { [q.sortBy]: q.order },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return toPaginated(rows, total, q.page, q.limit);
  }

  async getById(id: string): Promise<EconomicActivity> {
    const item = await this.repo.findById(id);
    if (!item) {
      throw new NotFoundException({ code: 'ECONOMIC_ACTIVITY_NOT_FOUND', message: `Economic activity ${id} not found` });
    }
    return item;
  }

  async create(villageId: string, dto: CreateEconomyDto): Promise<EconomicActivity> {
    await this.assertVillageExists(villageId);
    return this.repo.create({ ...dto, villageId, status: VerificationStatus.PENDING });
  }

  async update(id: string, dto: UpdateEconomyDto): Promise<EconomicActivity> {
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

import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditAction, EconomicActivity, VerificationStatus } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { Paginated, toPaginated } from '../../common/pagination-query.dto';
import { assertNotAuthor } from '../../common/review-rules';
import { notPendingConflict, PUBLIC_VILLAGE_CONTENT_WHERE, reviewAuditAction, villageNotFound } from '../../common/village-content.rules';
import { CreateEconomyDto } from './dto/create-economy.dto';
import { EconomyQueryDto } from './dto/economy-query.dto';
import { UpdateEconomyDto } from './dto/update-economy.dto';
import { EconomyRepository } from './economy.repository';

const ENTITY_TYPE = 'EconomicActivity';
const LABEL = 'Economic activity';

@Injectable()
export class EconomyService {
  constructor(
    private readonly repo: EconomyRepository,
    private readonly audit: AuditService,
  ) {}

  async listForVillage(villageId: string, q: EconomyQueryDto, verifiedOnly = false): Promise<Paginated<EconomicActivity>> {
    await this.assertVillageExists(villageId);
    const [rows, total] = await this.repo.findMany({
      where: {
        villageId,
        ...(q.type && { type: q.type }),
        ...(verifiedOnly ? PUBLIC_VILLAGE_CONTENT_WHERE : { status: q.status }),
      },
      orderBy: { [q.sortBy]: q.order },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return toPaginated(rows, total, q.page, q.limit);
  }

  async getById(id: string, verifiedOnly = false): Promise<EconomicActivity> {
    const item = await this.repo.findById(id, verifiedOnly);
    if (!item) throw this.notFound(id);
    return item;
  }

  /** New content always starts as PENDING, whoever submits it, and waits for an editor's review. */
  async create(villageId: string, dto: CreateEconomyDto, actorId: string): Promise<EconomicActivity> {
    await this.assertVillageExists(villageId);
    return this.repo.transaction(async (tx) => {
      const created = await this.repo.create({ ...dto, villageId, status: VerificationStatus.PENDING }, tx);
      await this.audit.log(tx, {
        actorId, action: AuditAction.CREATE, entityType: ENTITY_TYPE, entityId: created.id, after: created,
      });
      return created;
    });
  }

  async update(id: string, dto: UpdateEconomyDto, actorId: string): Promise<EconomicActivity> {
    const before = await this.getById(id);
    return this.repo.transaction(async (tx) => {
      const updated = await this.repo.update(id, dto, tx);
      await this.audit.log(tx, {
        actorId, action: AuditAction.UPDATE, entityType: ENTITY_TYPE, entityId: id, before, after: updated,
      });
      return updated;
    });
  }

  async remove(id: string, actorId: string): Promise<void> {
    const before = await this.getById(id);
    await this.repo.transaction(async (tx) => {
      await this.repo.delete(id, tx);
      await this.audit.log(tx, {
        actorId, action: AuditAction.DELETE, entityType: ENTITY_TYPE, entityId: id, before,
      });
    });
  }

  verify(id: string, actorId: string, note?: string): Promise<EconomicActivity> {
    return this.review(id, VerificationStatus.VERIFIED, actorId, note);
  }

  reject(id: string, actorId: string, note: string): Promise<EconomicActivity> {
    return this.review(id, VerificationStatus.REJECTED, actorId, note);
  }

  /**
   * Status change and its audit entry are written together or not at all.
   * Four-eyes rule (shared with population, history, sources and villages): whoever created
   * or edited the item cannot review it — authorship is read from the audit log.
   */
  private async review(id: string, status: VerificationStatus, actorId: string, note?: string): Promise<EconomicActivity> {
    const before = await this.getById(id);
    return this.repo.transaction(async (tx) => {
      await assertNotAuthor(tx, ENTITY_TYPE, id, actorId);
      if ((await this.repo.setStatusIfPending(id, status, tx)) === 0) throw notPendingConflict(LABEL);
      const after = await this.repo.findById(id, false, tx);
      if (!after) throw this.notFound(id);
      await this.audit.log(tx, {
        actorId, action: reviewAuditAction(status), entityType: ENTITY_TYPE, entityId: id,
        before, after: { ...after, reviewNote: note },
      });
      return after;
    });
  }

  private async assertVillageExists(villageId: string): Promise<void> {
    if (!(await this.repo.villageExists(villageId))) throw villageNotFound(villageId);
  }

  private notFound(id: string): NotFoundException {
    return new NotFoundException({ code: 'ECONOMIC_ACTIVITY_NOT_FOUND', message: `${LABEL} ${id} not found` });
  }
}

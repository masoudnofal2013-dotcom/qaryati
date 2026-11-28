import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditAction, PublicFacility, VerificationStatus } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { Paginated, toPaginated } from '../../common/pagination-query.dto';
import { assertNotAuthor } from '../../common/review-rules';
import { assertCoordinatesPair, notPendingConflict, PUBLIC_VILLAGE_CONTENT_WHERE, reviewAuditAction, villageNotFound } from '../../common/village-content.rules';
import { CreateFacilitiesDto } from './dto/create-facilities.dto';
import { FacilitiesQueryDto } from './dto/facilities-query.dto';
import { UpdateFacilitiesDto } from './dto/update-facilities.dto';
import { FacilitiesRepository } from './facilities.repository';

const ENTITY_TYPE = 'PublicFacility';
const LABEL = 'Facility';

@Injectable()
export class FacilitiesService {
  constructor(
    private readonly repo: FacilitiesRepository,
    private readonly audit: AuditService,
  ) {}

  async listForVillage(villageId: string, q: FacilitiesQueryDto, verifiedOnly = false): Promise<Paginated<PublicFacility>> {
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

  async getById(id: string, verifiedOnly = false): Promise<PublicFacility> {
    const item = await this.repo.findById(id, verifiedOnly);
    if (!item) throw this.notFound(id);
    return item;
  }

  /** New content always starts as PENDING, whoever submits it, and waits for an editor's review. */
  async create(villageId: string, dto: CreateFacilitiesDto, actorId: string): Promise<PublicFacility> {
    await this.assertVillageExists(villageId);
    assertCoordinatesPair(dto.latitude, dto.longitude);
    return this.repo.transaction(async (tx) => {
      const created = await this.repo.create({ ...dto, villageId, status: VerificationStatus.PENDING }, tx);
      await this.audit.log(tx, {
        actorId, action: AuditAction.CREATE, entityType: ENTITY_TYPE, entityId: created.id, after: created,
      });
      return created;
    });
  }

  async update(id: string, dto: UpdateFacilitiesDto, actorId: string): Promise<PublicFacility> {
    const before = await this.getById(id);
    assertCoordinatesPair(dto.latitude ?? before.latitude, dto.longitude ?? before.longitude);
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

  verify(id: string, actorId: string, note?: string): Promise<PublicFacility> {
    return this.review(id, VerificationStatus.VERIFIED, actorId, note);
  }

  reject(id: string, actorId: string, note: string): Promise<PublicFacility> {
    return this.review(id, VerificationStatus.REJECTED, actorId, note);
  }

  /**
   * Status change and its audit entry are written together or not at all.
   * Four-eyes rule (shared with population, history, sources and villages): whoever created
   * or edited the item cannot review it — authorship is read from the audit log.
   */
  private async review(id: string, status: VerificationStatus, actorId: string, note?: string): Promise<PublicFacility> {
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
    return new NotFoundException({ code: 'FACILITY_NOT_FOUND', message: `${LABEL} ${id} not found` });
  }
}

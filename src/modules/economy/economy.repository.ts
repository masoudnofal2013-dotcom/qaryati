import { Injectable } from '@nestjs/common';
import { AuditAction, EconomicActivity, Prisma, VerificationStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { PUBLIC_VILLAGE_CONTENT_WHERE } from '../../common/village-content.rules';

/**
 * Data access only — no business rules, so the service can be tested with a mock.
 * Write methods accept a transaction client so the service can group a write and its audit entry.
 */
@Injectable()
export class EconomyRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async villageExists(villageId: string): Promise<boolean> {
    return (await this.prisma.village.count({ where: { id: villageId } })) > 0;
  }

  findMany(params: {
    where: Prisma.EconomicActivityWhereInput;
    orderBy: Prisma.EconomicActivityOrderByWithRelationInput;
    skip: number;
    take: number;
  }): Promise<[EconomicActivity[], number]> {
    return this.prisma.$transaction([
      this.prisma.economicActivity.findMany(params),
      this.prisma.economicActivity.count({ where: params.where }),
    ]);
  }

  findById(id: string, verifiedOnly = false, db: Prisma.TransactionClient = this.prisma): Promise<EconomicActivity | null> {
    return db.economicActivity.findFirst({ where: { id, ...(verifiedOnly ? PUBLIC_VILLAGE_CONTENT_WHERE : {}) } });
  }

  create(data: Prisma.EconomicActivityUncheckedCreateInput, db: Prisma.TransactionClient = this.prisma): Promise<EconomicActivity> {
    return db.economicActivity.create({ data });
  }

  update(id: string, data: Prisma.EconomicActivityUncheckedUpdateInput, db: Prisma.TransactionClient = this.prisma): Promise<EconomicActivity> {
    return db.economicActivity.update({ where: { id }, data });
  }

  delete(id: string, db: Prisma.TransactionClient = this.prisma): Promise<EconomicActivity> {
    return db.economicActivity.delete({ where: { id } });
  }

  /**
   * Who submitted the item, read from its CREATE audit entry — the content tables have no
   * createdBy column, and the audit log is already the trusted record of who did what.
   */
  async creatorId(id: string): Promise<string | null> {
    const entry = await this.prisma.auditLog.findFirst({
      where: { entityType: 'EconomicActivity', entityId: id, action: AuditAction.CREATE },
      orderBy: { createdAt: 'asc' },
      select: { actorId: true },
    });
    return entry?.actorId ?? null;
  }

  /** Conditional update: returns 0 when the item is no longer PENDING (e.g. two reviewers at once). */
  async setStatusIfPending(id: string, status: VerificationStatus, db: Prisma.TransactionClient = this.prisma): Promise<number> {
    const { count } = await db.economicActivity.updateMany({
      where: { id, status: VerificationStatus.PENDING },
      data: { status },
    });
    return count;
  }
}

import { Injectable } from '@nestjs/common';
import { Landmark, Prisma, VerificationStatus } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { PUBLIC_VILLAGE_CONTENT_WHERE } from '../../common/village-content.rules';

/**
 * Data access only — no business rules, so the service can be tested with a mock.
 * Write methods accept a transaction client so the service can group a write and its audit entry.
 */
@Injectable()
export class LandmarksRepository {
  constructor(private readonly prisma: PrismaService) {}

  transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async villageExists(villageId: string): Promise<boolean> {
    return (await this.prisma.village.count({ where: { id: villageId } })) > 0;
  }

  findMany(params: {
    where: Prisma.LandmarkWhereInput;
    orderBy: Prisma.LandmarkOrderByWithRelationInput;
    skip: number;
    take: number;
  }): Promise<[Landmark[], number]> {
    return this.prisma.$transaction([
      this.prisma.landmark.findMany(params),
      this.prisma.landmark.count({ where: params.where }),
    ]);
  }

  findById(id: string, verifiedOnly = false, db: Prisma.TransactionClient = this.prisma): Promise<Landmark | null> {
    return db.landmark.findFirst({ where: { id, ...(verifiedOnly ? PUBLIC_VILLAGE_CONTENT_WHERE : {}) } });
  }

  create(data: Prisma.LandmarkUncheckedCreateInput, db: Prisma.TransactionClient = this.prisma): Promise<Landmark> {
    return db.landmark.create({ data });
  }

  update(id: string, data: Prisma.LandmarkUncheckedUpdateInput, db: Prisma.TransactionClient = this.prisma): Promise<Landmark> {
    return db.landmark.update({ where: { id }, data });
  }

  delete(id: string, db: Prisma.TransactionClient = this.prisma): Promise<Landmark> {
    return db.landmark.delete({ where: { id } });
  }

  /** Conditional update: returns 0 when the item is no longer PENDING (e.g. two reviewers at once). */
  async setStatusIfPending(id: string, status: VerificationStatus, db: Prisma.TransactionClient = this.prisma): Promise<number> {
    const { count } = await db.landmark.updateMany({
      where: { id, status: VerificationStatus.PENDING },
      data: { status },
    });
    return count;
  }
}

import { VerificationStatus } from '../../generated/prisma/client';
import { Injectable } from '@nestjs/common';
import { HeritageItem, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Data access only â€” no business rules, so the service can be tested with a mock. */
@Injectable()
export class HeritageRepository {
  constructor(private readonly prisma: PrismaService) {}

  async villageExists(villageId: string): Promise<boolean> {
    return (await this.prisma.village.count({ where: { id: villageId } })) > 0;
  }

  findMany(params: {
    where: Prisma.HeritageItemWhereInput;
    orderBy: Prisma.HeritageItemOrderByWithRelationInput;
    skip: number;
    take: number;
  }): Promise<[HeritageItem[], number]> {
    return this.prisma.$transaction([
      this.prisma.heritageItem.findMany(params),
      this.prisma.heritageItem.count({ where: params.where }),
    ]);
  }

  findById(id: string, verifiedOnly = false): Promise<HeritageItem | null> {
    return this.prisma.heritageItem.findUnique({ where: {
        id,
        ...(verifiedOnly ? {
          status: VerificationStatus.VERIFIED,
          village: { is: { status: VerificationStatus.VERIFIED } },
          OR: [
            { sourceId: null },
            { source: { is: { status: VerificationStatus.VERIFIED } } },
          ],
        } : {}),
      } });
  }

  create(data: Prisma.HeritageItemUncheckedCreateInput): Promise<HeritageItem> {
    return this.prisma.heritageItem.create({ data });
  }

  update(id: string, data: Prisma.HeritageItemUncheckedUpdateInput): Promise<HeritageItem> {
    return this.prisma.heritageItem.update({ where: { id }, data });
  }

  delete(id: string): Promise<HeritageItem> {
    return this.prisma.heritageItem.delete({ where: { id } });
  }
}


import { Injectable } from '@nestjs/common';
import { EconomicActivity, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Data access only — no business rules, so the service can be tested with a mock. */
@Injectable()
export class EconomyRepository {
  constructor(private readonly prisma: PrismaService) {}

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

  findById(id: string): Promise<EconomicActivity | null> {
    return this.prisma.economicActivity.findUnique({ where: { id } });
  }

  create(data: Prisma.EconomicActivityUncheckedCreateInput): Promise<EconomicActivity> {
    return this.prisma.economicActivity.create({ data });
  }

  update(id: string, data: Prisma.EconomicActivityUncheckedUpdateInput): Promise<EconomicActivity> {
    return this.prisma.economicActivity.update({ where: { id }, data });
  }

  delete(id: string): Promise<EconomicActivity> {
    return this.prisma.economicActivity.delete({ where: { id } });
  }
}

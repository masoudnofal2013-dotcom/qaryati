import { VerificationStatus } from '../../generated/prisma/client';
import { Injectable } from '@nestjs/common';
import { Landmark, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Data access only â€” no business rules, so the service can be tested with a mock. */
@Injectable()
export class LandmarksRepository {
  constructor(private readonly prisma: PrismaService) {}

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

  findById(id: string, verifiedOnly = false): Promise<Landmark | null> {
    return this.prisma.landmark.findUnique({ where: {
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

  create(data: Prisma.LandmarkUncheckedCreateInput): Promise<Landmark> {
    return this.prisma.landmark.create({ data });
  }

  update(id: string, data: Prisma.LandmarkUncheckedUpdateInput): Promise<Landmark> {
    return this.prisma.landmark.update({ where: { id }, data });
  }

  delete(id: string): Promise<Landmark> {
    return this.prisma.landmark.delete({ where: { id } });
  }
}


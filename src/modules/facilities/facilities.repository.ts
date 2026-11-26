import { VerificationStatus } from '../../generated/prisma/client';
import { Injectable } from '@nestjs/common';
import { PublicFacility, Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';

/** Data access only â€” no business rules, so the service can be tested with a mock. */
@Injectable()
export class FacilitiesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async villageExists(villageId: string): Promise<boolean> {
    return (await this.prisma.village.count({ where: { id: villageId } })) > 0;
  }

  findMany(params: {
    where: Prisma.PublicFacilityWhereInput;
    orderBy: Prisma.PublicFacilityOrderByWithRelationInput;
    skip: number;
    take: number;
  }): Promise<[PublicFacility[], number]> {
    return this.prisma.$transaction([
      this.prisma.publicFacility.findMany(params),
      this.prisma.publicFacility.count({ where: params.where }),
    ]);
  }

  findById(id: string, verifiedOnly = false): Promise<PublicFacility | null> {
    return this.prisma.publicFacility.findUnique({ where: {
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

  create(data: Prisma.PublicFacilityUncheckedCreateInput): Promise<PublicFacility> {
    return this.prisma.publicFacility.create({ data });
  }

  update(id: string, data: Prisma.PublicFacilityUncheckedUpdateInput): Promise<PublicFacility> {
    return this.prisma.publicFacility.update({ where: { id }, data });
  }

  delete(id: string): Promise<PublicFacility> {
    return this.prisma.publicFacility.delete({ where: { id } });
  }
}


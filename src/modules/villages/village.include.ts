import { Prisma } from '../../generated/prisma/client';

/** The relations returned with a village by list, create, update, review and bulk create. */
export const LIST_INCLUDE = {
  governorate: { select: { id: true, nameAr: true, nameEn: true } },
  localAuthority: {
    select: { id: true, nameAr: true, nameEn: true, type: true },
  },
} satisfies Prisma.VillageInclude;

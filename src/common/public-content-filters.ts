import { VerificationStatus } from '../generated/prisma/client';

export const PUBLIC_VILLAGE_WHERE = {
  status: VerificationStatus.VERIFIED,
  OR: [
    { historySourceId: null },
    {
      historySource: {
        is: { status: VerificationStatus.VERIFIED },
      },
    },
  ],
};

export const PUBLIC_REQUIRED_SOURCE_WHERE = {
  status: VerificationStatus.VERIFIED,
  source: {
    is: { status: VerificationStatus.VERIFIED },
  },
};

export const PUBLIC_OPTIONAL_SOURCE_WHERE = {
  status: VerificationStatus.VERIFIED,
  OR: [
    { sourceId: null },
    {
      source: {
        is: { status: VerificationStatus.VERIFIED },
      },
    },
  ],
};

export const PUBLIC_NEARBY_WHERE = {
  status: VerificationStatus.VERIFIED,
  OR: [
    { relatedVillageId: null },
    {
      relatedVillage: {
        is: PUBLIC_VILLAGE_WHERE,
      },
    },
  ],
};

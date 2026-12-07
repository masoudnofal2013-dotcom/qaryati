import { VerificationStatus } from '../generated/prisma/client';
import { PUBLIC_VILLAGE_CONTENT_WHERE } from './village-content.rules';

describe('Public village content visibility', () => {
  it('requires verified content', () => {
    expect(PUBLIC_VILLAGE_CONTENT_WHERE.status)
      .toBe(VerificationStatus.VERIFIED);
  });

  it('requires a verified source when one is attached', () => {
    expect(PUBLIC_VILLAGE_CONTENT_WHERE.OR).toEqual([
      { sourceId: null },
      {
        source: {
          is: { status: VerificationStatus.VERIFIED },
        },
      },
    ]);
  });

  it('requires the parent village and its history source to be verified', () => {
    expect(PUBLIC_VILLAGE_CONTENT_WHERE.village).toEqual({
      is: {
        status: VerificationStatus.VERIFIED,
        OR: [
          { historySourceId: null },
          {
            historySource: {
              is: { status: VerificationStatus.VERIFIED },
            },
          },
        ],
      },
    });
  });
});
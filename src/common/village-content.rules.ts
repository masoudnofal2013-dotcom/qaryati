import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { AuditAction, VerificationStatus } from '../generated/prisma/client';
import { PUBLIC_OPTIONAL_SOURCE_WHERE } from './public-content-filters';

/** Rules shared by every village-content module (landmarks, heritage, economy, facilities). */

/** What anonymous readers may see: verified item, verified village, and no unverified source. */
export const PUBLIC_VILLAGE_CONTENT_WHERE = {
  ...PUBLIC_OPTIONAL_SOURCE_WHERE,
  village: { is: { status: VerificationStatus.VERIFIED } },
};

export function villageNotFound(villageId: string): NotFoundException {
  return new NotFoundException({ code: 'VILLAGE_NOT_FOUND', message: `Village ${villageId} not found` });
}

/** A location only makes sense as a full pair: both latitude and longitude, or neither. */
export function assertCoordinatesPair(lat?: number | null, lng?: number | null): void {
  if ((lat == null) !== (lng == null)) {
    throw new BadRequestException({
      code: 'INVALID_COORDINATES',
      message: 'latitude and longitude must be provided together',
    });
  }
}

/** Only PENDING content can be verified or rejected; reviewed content is never silently overwritten. */
export function notPendingConflict(label: string): ConflictException {
  return new ConflictException({ code: 'NOT_PENDING', message: `${label} is not pending review` });
}

/** Four-eyes rule (same as population, history and sources): whoever submitted an item cannot review it. */
export function selfReviewForbidden(label: string): ForbiddenException {
  return new ForbiddenException({ code: 'SELF_REVIEW_FORBIDDEN', message: `You cannot review a ${label.toLowerCase()} you submitted` });
}

export function reviewAuditAction(status: VerificationStatus): AuditAction {
  return status === VerificationStatus.VERIFIED ? AuditAction.VERIFY : AuditAction.REJECT;
}

import { BadRequestException, NotFoundException } from '@nestjs/common';

/** Rules shared by every village-content module (landmarks, heritage, economy, facilities). */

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

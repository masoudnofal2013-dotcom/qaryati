import { IsEnum, IsIn, IsOptional } from 'class-validator';
import { FacilityType, VerificationStatus } from '../../../generated/prisma/client';
import { PaginationQueryDto } from '../../../common/pagination-query.dto';

export const FACILITIES_SORT_FIELDS = ['name', 'type', 'createdAt'] as const;

export class FacilitiesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(FacilityType)
  type?: FacilityType;

  /** Public readers get VERIFIED by default. */
  @IsOptional()
  @IsEnum(VerificationStatus)
  status: VerificationStatus = VerificationStatus.VERIFIED;

  @IsOptional()
  @IsIn(FACILITIES_SORT_FIELDS)
  sortBy: (typeof FACILITIES_SORT_FIELDS)[number] = 'name';
}

import { IsEnum, IsIn, IsOptional } from 'class-validator';
import { LandmarkType, VerificationStatus } from '../../../generated/prisma/client';
import { PaginationQueryDto } from '../../../common/pagination-query.dto';

export const LANDMARK_SORT_FIELDS = ['name', 'type', 'createdAt'] as const;

export class LandmarkQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(LandmarkType)
  type?: LandmarkType;

  /** Public readers get VERIFIED by default. */
  @IsOptional()
  @IsEnum(VerificationStatus)
  status: VerificationStatus = VerificationStatus.VERIFIED;

  @IsOptional()
  @IsIn(LANDMARK_SORT_FIELDS)
  sortBy: (typeof LANDMARK_SORT_FIELDS)[number] = 'name';
}

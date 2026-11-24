import { IsEnum, IsIn, IsOptional } from 'class-validator';
import { HeritageType, VerificationStatus } from '../../../generated/prisma/client';
import { PaginationQueryDto } from '../../../common/pagination-query.dto';

export const HERITAGE_SORT_FIELDS = ['name', 'type', 'createdAt'] as const;

export class HeritageQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(HeritageType)
  type?: HeritageType;

  /** Public readers get VERIFIED by default. */
  @IsOptional()
  @IsEnum(VerificationStatus)
  status: VerificationStatus = VerificationStatus.VERIFIED;

  @IsOptional()
  @IsIn(HERITAGE_SORT_FIELDS)
  sortBy: (typeof HERITAGE_SORT_FIELDS)[number] = 'name';
}

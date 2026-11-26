import { IsEnum, IsIn, IsOptional } from 'class-validator';
import { EconomicType, VerificationStatus } from '../../../generated/prisma/client';
import { PaginationQueryDto } from '../../../common/pagination-query.dto';

export const ECONOMY_SORT_FIELDS = ['name', 'type', 'createdAt'] as const;

export class EconomyQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(EconomicType)
  type?: EconomicType;

  /** Public readers get VERIFIED by default. */
  @IsOptional()
  @IsEnum(VerificationStatus)
  status: VerificationStatus = VerificationStatus.VERIFIED;

  @IsOptional()
  @IsIn(ECONOMY_SORT_FIELDS)
  sortBy: (typeof ECONOMY_SORT_FIELDS)[number] = 'name';
}

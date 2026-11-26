import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { VerificationStatus } from '../../../generated/prisma/client';

export const VILLAGE_SORT_FIELDS = ['nameAr', 'nameEn', 'createdAt'] as const;
export type VillageSortField = (typeof VILLAGE_SORT_FIELDS)[number];

export class QueryVillagesDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;

  /** Matches the Arabic name, English name and all alternative/historical names. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID()
  governorateId?: string;

  @IsOptional()
  @IsUUID()
  localAuthorityId?: string;

  @IsOptional()
  @IsEnum(VerificationStatus)
  status?: VerificationStatus;

  @IsOptional()
  @IsIn(VILLAGE_SORT_FIELDS)
  sortBy: VillageSortField = 'nameAr';

  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'asc';
}

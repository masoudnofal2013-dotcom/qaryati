import { ApiPropertyOptional } from '@nestjs/swagger';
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
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;

  /** Matches the Arabic name, English name and all alternative/historical names. */
  @ApiPropertyOptional({
    example: 'سبسطية',
    maxLength: 100,
    description:
      'Case-insensitive, matches the Arabic name, the English name and every alternative or historical name ' +
      '(one raw SQL query). Visitors only match public names.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  governorateId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  localAuthorityId?: string;

  @ApiPropertyOptional({
    enum: VerificationStatus,
    enumName: 'VerificationStatus',
    description: 'Editors and admins only. Always VERIFIED for visitors and contributors.',
  })
  @IsOptional()
  @IsEnum(VerificationStatus)
  status?: VerificationStatus;

  @ApiPropertyOptional({ enum: VILLAGE_SORT_FIELDS, default: 'nameAr' })
  @IsOptional()
  @IsIn(VILLAGE_SORT_FIELDS)
  sortBy: VillageSortField = 'nameAr';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order: 'asc' | 'desc' = 'asc';
}

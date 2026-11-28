import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { VerificationStatus } from '../../../generated/prisma/client';

export class QueryHistoricalEventsDto {
  @ApiPropertyOptional({
    enum: VerificationStatus,
    enumName: 'VerificationStatus',
    default: VerificationStatus.VERIFIED,
    description: 'Editors and admins only. Visitors and contributors always get VERIFIED public data.',
  })
  @IsOptional()
  @IsEnum(VerificationStatus)
  status: VerificationStatus = VerificationStatus.VERIFIED;

  @ApiPropertyOptional({ example: 1900 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  fromYear?: number;

  @ApiPropertyOptional({ example: 2000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  toYear?: number;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 50;
}

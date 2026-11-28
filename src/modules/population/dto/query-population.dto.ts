import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { VerificationStatus } from '../../../generated/prisma/client';

export class QueryPopulationDto {
  // Public history shows verified data by default; editors can pass status=PENDING to see the review queue.
  @ApiPropertyOptional({
    enum: VerificationStatus,
    enumName: 'VerificationStatus',
    default: VerificationStatus.VERIFIED,
    description: 'Editors and admins only. Visitors and contributors always get VERIFIED public data.',
  })
  @IsOptional()
  @IsEnum(VerificationStatus)
  status: VerificationStatus = VerificationStatus.VERIFIED;

  @ApiPropertyOptional({ example: 1997, minimum: 1800 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1800)
  fromYear?: number;

  @ApiPropertyOptional({ example: 2017 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Max(new Date().getFullYear())
  toYear?: number;
}

import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { VerificationStatus } from '../../../generated/prisma/client';

export class QueryPopulationDto {
  // Public history shows verified data by default; pass status=PENDING to see the review queue.
  @IsOptional()
  @IsEnum(VerificationStatus)
  status: VerificationStatus = VerificationStatus.VERIFIED;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1800)
  fromYear?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Max(new Date().getFullYear())
  toYear?: number;
}

import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';

import { VerificationStatus } from '../../../generated/prisma/client';

export class QueryVillageMapDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  governorateId?: string;

  @ApiPropertyOptional({
    enum: VerificationStatus,
    enumName: 'VerificationStatus',
    description: 'Editors and admins only. Visitors and contributors always get public villages.',
  })
  @IsOptional()
  @IsEnum(VerificationStatus)
  status?: VerificationStatus;
}

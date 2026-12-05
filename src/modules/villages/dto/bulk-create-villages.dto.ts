import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsObject, ValidateNested } from 'class-validator';

import { CreateVillageDto } from './create-village.dto';

export const BULK_MAX_VILLAGES = 200;

export class BulkCreateVillagesDto {
  @ApiProperty({
    type: () => [CreateVillageDto],
    minItems: 1,
    maxItems: BULK_MAX_VILLAGES,
    description: 'Each item has the same fields and rules as POST /villages',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BULK_MAX_VILLAGES)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CreateVillageDto)
  villages!: CreateVillageDto[];
}

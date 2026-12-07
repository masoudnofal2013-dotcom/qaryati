import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { VillageNameType } from '../../../generated/prisma/client';

export class CreateVillageNameDto {
  @ApiProperty({
    example: 'Samaria',
    maxLength: 150,
    description: 'The same name and type twice for one village is 409 (case-insensitive)',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @ApiProperty({ enum: VillageNameType, enumName: 'VillageNameType', example: VillageNameType.HISTORICAL })
  @IsEnum(VillageNameType)
  type!: VillageNameType;

  /** Free text, e.g. "Ottoman period" or "before 1948". */
  @ApiPropertyOptional({ example: 'Roman period', maxLength: 100, description: 'Free text, e.g. "Ottoman period" or "before 1948"' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  period?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Source that records this name' })
  @IsOptional()
  @IsUUID()
  sourceId?: string;
}

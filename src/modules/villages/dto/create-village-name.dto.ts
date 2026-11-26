import { IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { VillageNameType } from '../../../generated/prisma/client';

export class CreateVillageNameDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name!: string;

  @IsEnum(VillageNameType)
  type!: VillageNameType;

  /** Free text, e.g. "Ottoman period" or "before 1948". */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  period?: string;

  @IsOptional()
  @IsUUID()
  sourceId?: string;
}

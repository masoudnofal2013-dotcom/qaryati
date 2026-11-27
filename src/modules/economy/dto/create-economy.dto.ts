import { IsEnum, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { EconomicType } from '../../../generated/prisma/client';

export class CreateEconomyDto {
  @IsString()
  @Length(2, 150)
  name!: string;

  @IsEnum(EconomicType)
  type!: EconomicType;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsUUID()
  sourceId?: string;
}

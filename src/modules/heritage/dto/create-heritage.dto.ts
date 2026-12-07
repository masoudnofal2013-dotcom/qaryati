import { IsEnum, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { HeritageType } from '../../../generated/prisma/client';

export class CreateHeritageDto {
  @IsString()
  @Length(2, 150)
  name!: string;

  @IsEnum(HeritageType)
  type!: HeritageType;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsUUID()
  sourceId?: string;
}

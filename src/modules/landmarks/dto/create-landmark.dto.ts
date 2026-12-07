import { IsEnum, IsLatitude, IsLongitude, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { LandmarkType } from '../../../generated/prisma/client';

export class CreateLandmarkDto {
  @IsString()
  @Length(2, 150)
  name!: string;

  @IsEnum(LandmarkType)
  type!: LandmarkType;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @IsOptional()
  @IsLongitude()
  longitude?: number;

  @IsOptional()
  @IsUUID()
  sourceId?: string;
}

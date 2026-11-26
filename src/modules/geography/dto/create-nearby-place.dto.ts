import {
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PlaceType } from '../../../generated/prisma/client';

/**
 * A nearby place is either another village in the system (relatedVillageId)
 * or a place that is not stored as a village (then nameAr is required).
 */
export class CreateNearbyPlaceDto {
  @IsOptional()
  @IsUUID()
  relatedVillageId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameAr?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameEn?: string;

  @IsOptional()
  @IsEnum(PlaceType)
  type?: PlaceType;

  /** If omitted and both villages have coordinates, it is calculated automatically. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(500)
  distanceKm?: number;
}

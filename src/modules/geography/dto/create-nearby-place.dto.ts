import { ApiPropertyOptional } from '@nestjs/swagger';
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
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'A village stored in the system. Its names are copied when nameAr/nameEn are not sent. ' +
      'Cannot be the village itself (400) or a village already listed (409).',
  })
  @IsOptional()
  @IsUUID()
  relatedVillageId?: string;

  @ApiPropertyOptional({
    example: 'نابلس',
    maxLength: 150,
    description: 'Required when relatedVillageId is not sent (400)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameAr?: string;

  @ApiPropertyOptional({ example: 'Nablus', maxLength: 150 })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameEn?: string;

  @ApiPropertyOptional({ enum: PlaceType, enumName: 'PlaceType', default: PlaceType.VILLAGE })
  @IsOptional()
  @IsEnum(PlaceType)
  type?: PlaceType;

  /** If omitted and both villages have coordinates, it is calculated automatically. */
  @ApiPropertyOptional({
    example: 11.2,
    minimum: 0,
    maximum: 500,
    description:
      'If omitted and both villages have coordinates, it is calculated (haversine, great-circle distance)',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(500)
  distanceKm?: number;
}

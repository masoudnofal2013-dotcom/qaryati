import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PlaceType, VerificationStatus } from '../../../generated/prisma/client';

/** Documentation only: the related village embedded in a nearby place. */
export class RelatedVillageDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'نابلس' })
  nameAr!: string;

  @ApiPropertyOptional({ example: 'Nablus', nullable: true })
  nameEn!: string | null;
}

/** Documentation only: shape of a nearby place in API responses. */
export class NearbyPlaceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  villageId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Set when the place is a village stored in the system',
  })
  relatedVillageId!: string | null;

  @ApiProperty({ example: 'نابلس' })
  nameAr!: string;

  @ApiPropertyOptional({ example: 'Nablus', nullable: true })
  nameEn!: string | null;

  @ApiProperty({ enum: PlaceType, enumName: 'PlaceType' })
  type!: PlaceType;

  @ApiPropertyOptional({ example: 11.2, nullable: true })
  distanceKm!: number | null;

  @ApiProperty({ enum: VerificationStatus, enumName: 'VerificationStatus' })
  status!: VerificationStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', description: 'Send this as expectedUpdatedAt when reviewing' })
  updatedAt!: string;

  @ApiPropertyOptional({
    type: () => RelatedVillageDto,
    nullable: true,
    description: 'Included when listing and reviewing (not in the POST response)',
  })
  relatedVillage?: RelatedVillageDto | null;
}

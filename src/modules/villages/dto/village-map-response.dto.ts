import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { VerificationStatus } from '../../../generated/prisma/client';
import { VillageGovernorateDto } from './village-response.dto';

// Documentation only: these classes describe what GET /villages/geojson streams.

export class VillagePointDto {
  @ApiProperty({ enum: ['Point'] })
  type!: 'Point';

  @ApiProperty({ type: [Number], example: [35.1952, 32.2758], description: '[longitude, latitude]' })
  coordinates!: number[];
}

export class VillageFeaturePropertiesDto {
  @ApiProperty({ example: 'سبسطية' })
  nameAr!: string;

  @ApiPropertyOptional({ example: 'Sebastia', nullable: true })
  nameEn!: string | null;

  @ApiPropertyOptional({ example: 440, nullable: true })
  elevationMeters!: number | null;

  @ApiProperty({ enum: VerificationStatus, enumName: 'VerificationStatus' })
  status!: VerificationStatus;

  @ApiProperty({ type: () => VillageGovernorateDto })
  governorate!: VillageGovernorateDto;
}

export class VillageFeatureDto {
  @ApiProperty({ enum: ['Feature'] })
  type!: 'Feature';

  @ApiProperty({ format: 'uuid', description: 'Village id' })
  id!: string;

  @ApiProperty({ type: () => VillagePointDto })
  geometry!: VillagePointDto;

  @ApiProperty({ type: () => VillageFeaturePropertiesDto })
  properties!: VillageFeaturePropertiesDto;
}

export class VillageFeatureCollectionDto {
  @ApiProperty({ enum: ['FeatureCollection'] })
  type!: 'FeatureCollection';

  @ApiProperty({ type: () => [VillageFeatureDto] })
  features!: VillageFeatureDto[];
}

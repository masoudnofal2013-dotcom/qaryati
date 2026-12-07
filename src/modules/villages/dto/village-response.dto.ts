import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  SourceType,
  VerificationStatus,
  VillageNameType,
} from '../../../generated/prisma/client';
import { PaginationMetaDto } from '../../../common/swagger/pagination-meta.dto';
import { NearbyPlaceDto } from '../../geography/dto/nearby-place-response.dto';

// Documentation only: these classes describe what the endpoints return.
// Villages have no hidden review fields, so visitors and editors get the same shape;
// visitors only get fewer items (public ones).

const STATUS = { enum: VerificationStatus, enumName: 'VerificationStatus' } as const;
const UPDATED_AT = {
  format: 'date-time',
  description: 'Send this as expectedUpdatedAt when reviewing',
} as const;

export class VillageGovernorateDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'نابلس' })
  nameAr!: string;

  @ApiPropertyOptional({ example: 'Nablus', nullable: true })
  nameEn!: string | null;
}

export class VillageLocalAuthorityDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'بلدية سبسطية' })
  nameAr!: string;

  @ApiPropertyOptional({ example: 'Sebastia Municipality', nullable: true })
  nameEn!: string | null;

  @ApiProperty({ example: 'Municipality', description: 'Free text, e.g. municipality or village council' })
  type!: string;
}

/** A village as returned by list, create, update, review and geocode. */
export class VillageDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'سبسطية' })
  nameAr!: string;

  @ApiPropertyOptional({ example: 'Sebastia', nullable: true })
  nameEn!: string | null;

  @ApiPropertyOptional({ nullable: true })
  nameOrigin!: string | null;

  @ApiProperty({ format: 'uuid' })
  governorateId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  localAuthorityId!: string | null;

  @ApiPropertyOptional({ example: 32.2758, nullable: true })
  latitude!: number | null;

  @ApiPropertyOptional({ example: 35.1952, nullable: true })
  longitude!: number | null;

  @ApiPropertyOptional({ example: 440, nullable: true })
  elevationMeters!: number | null;

  @ApiPropertyOptional({ example: 4.8, nullable: true })
  areaKm2!: number | null;

  @ApiPropertyOptional({ nullable: true })
  locationDescription!: string | null;

  @ApiPropertyOptional({ nullable: true })
  historicalOverview!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  historySourceId!: string | null;

  @ApiProperty({
    ...STATUS,
    description: 'Any edit or geocoding sets it back to PENDING',
  })
  status!: VerificationStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty(UPDATED_AT)
  updatedAt!: string;

  @ApiProperty({ type: () => VillageGovernorateDto })
  governorate!: VillageGovernorateDto;

  @ApiPropertyOptional({ type: () => VillageLocalAuthorityDto, nullable: true })
  localAuthority!: VillageLocalAuthorityDto | null;
}

export class VillagesPageDto {
  @ApiProperty({ type: () => [VillageDto] })
  data!: VillageDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class VillageNameSourceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Palestine Exploration Fund survey' })
  title!: string;
}

export class VillageNameDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  villageId!: string;

  @ApiProperty({ example: 'Samaria' })
  name!: string;

  @ApiProperty({ enum: VillageNameType, enumName: 'VillageNameType' })
  type!: VillageNameType;

  @ApiPropertyOptional({ example: 'Roman period', nullable: true })
  period!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  sourceId!: string | null;

  @ApiProperty(STATUS)
  status!: VerificationStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty(UPDATED_AT)
  updatedAt!: string;

  @ApiPropertyOptional({
    type: () => VillageNameSourceDto,
    nullable: true,
    description: 'Included when listing and reviewing names (not in the POST response or village details)',
  })
  source?: VillageNameSourceDto | null;
}

export class VillageHistorySourceDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Palestine Exploration Fund survey' })
  title!: string;

  @ApiProperty({ enum: SourceType, enumName: 'SourceType' })
  type!: SourceType;
}

/** Number of related records. For visitors, only public records are counted. */
export class VillageRecordCountsDto {
  @ApiProperty({ example: 3 }) populationRecords!: number;
  @ApiProperty({ example: 5 }) historicalEvents!: number;
  @ApiProperty({ example: 4 }) landmarks!: number;
  @ApiProperty({ example: 2 }) heritageItems!: number;
  @ApiProperty({ example: 2 }) economicActivities!: number;
  @ApiProperty({ example: 3 }) publicFacilities!: number;
}

/** GET /villages/{id}: the village with its names, nearby places and record counts. */
export class VillageDetailDto extends VillageDto {
  @ApiPropertyOptional({ type: () => VillageHistorySourceDto, nullable: true })
  historySource!: VillageHistorySourceDto | null;

  @ApiProperty({
    type: () => [VillageNameDto],
    description: 'Visitors and contributors only get public names',
  })
  names!: VillageNameDto[];

  @ApiProperty({
    type: () => [NearbyPlaceDto],
    description: 'Visitors and contributors only get public nearby places',
  })
  nearbyPlaces!: NearbyPlaceDto[];

  @ApiProperty({
    type: () => VillageRecordCountsDto,
    description: 'Visitors and contributors only get public records counted',
  })
  _count!: VillageRecordCountsDto;
}

/** Result from the geocoding provider, as stored in the audit log. */
export class GeocodeResultDto {
  @ApiProperty({ example: 32.2758 })
  latitude!: number;

  @ApiProperty({ example: 35.1952 })
  longitude!: number;

  @ApiProperty({
    example: 'سبسطية, Nablus, West Bank, Palestinian Territory',
    description: 'What the provider matched. Check it before verifying: a different place can share the name',
  })
  displayName!: string;

  @ApiProperty({ example: 'nominatim' })
  provider!: string;
}

export class GeocodedVillageDto {
  @ApiProperty({ type: () => VillageDto, description: 'The village with the new coordinates, now PENDING' })
  village!: VillageDto;

  @ApiProperty({ type: () => GeocodeResultDto })
  geocoding!: GeocodeResultDto;
}

import { ApiProperty } from '@nestjs/swagger';
import { AuditAction, VerificationStatus } from '../../../../generated/prisma/client';
import { VILLAGE_SNAPSHOT_FIELDS } from '../village-snapshot';

export class VillageSnapshotDto {
  @ApiProperty({ type: String, maxLength: 150 })
  nameAr!: string;

  @ApiProperty({ type: String, nullable: true, maxLength: 150 })
  nameEn!: string | null;

  @ApiProperty({ type: String, nullable: true, maxLength: 2000 })
  nameOrigin!: string | null;

  @ApiProperty({ type: String, format: 'uuid' })
  governorateId!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  localAuthorityId!: string | null;

  @ApiProperty({ type: Number, nullable: true, minimum: -90, maximum: 90 })
  latitude!: number | null;

  @ApiProperty({ type: Number, nullable: true, minimum: -180, maximum: 180 })
  longitude!: number | null;

  @ApiProperty({ type: Number, nullable: true, minimum: -500, maximum: 1500 })
  elevationMeters!: number | null;

  @ApiProperty({ type: Number, nullable: true, minimum: 0.01, maximum: 1000 })
  areaKm2!: number | null;

  @ApiProperty({ type: String, nullable: true, maxLength: 2000 })
  locationDescription!: string | null;

  @ApiProperty({ type: String, nullable: true, maxLength: 10000 })
  historicalOverview!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  historySourceId!: string | null;
}

export class VillageVersionInfoDto {
  @ApiProperty({ type: String, format: 'uuid' })
  versionId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  villageId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  actorId!: string;

  @ApiProperty({ enum: AuditAction })
  action!: AuditAction;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, nullable: true })
  requestId!: string | null;

  @ApiProperty({ description: 'Whether a complete, valid editable snapshot is available' })
  hasFullSnapshot!: boolean;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  restoredFromVersionId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  restoreReason!: string | null;
}

export class VillageVersionDetailDto extends VillageVersionInfoDto {
  @ApiProperty({ type: () => VillageSnapshotDto, nullable: true })
  snapshot!: VillageSnapshotDto | null;
}

export class VillageVersionsPaginationDto {
  @ApiProperty({ type: 'integer', minimum: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: 100 })
  limit!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  total!: number;

  @ApiProperty({ type: 'integer', minimum: 0 })
  totalPages!: number;
}

export class VillageVersionsPageDto {
  @ApiProperty({ type: [VillageVersionInfoDto] })
  data!: VillageVersionInfoDto[];

  @ApiProperty({ type: VillageVersionsPaginationDto })
  meta!: VillageVersionsPaginationDto;
}

export class VillageVersionChangeDto {
  @ApiProperty({ enum: [...VILLAGE_SNAPSHOT_FIELDS] })
  field!: (typeof VILLAGE_SNAPSHOT_FIELDS)[number];

  @ApiProperty({ oneOf: [{ type: 'string', nullable: true }, { type: 'number' }] })
  before!: string | number | null;

  @ApiProperty({ oneOf: [{ type: 'string', nullable: true }, { type: 'number' }] })
  after!: string | number | null;
}

export class VillageVersionsComparisonDto {
  @ApiProperty({ type: String, format: 'uuid' })
  villageId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  fromVersionId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  toVersionId!: string;

  @ApiProperty({ type: [VillageVersionChangeDto] })
  changes!: VillageVersionChangeDto[];
}

export class RestoredVillageDto extends VillageSnapshotDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: [VerificationStatus.PENDING] })
  status!: typeof VerificationStatus.PENDING;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}

export class VillageVersionRestoreResultDto {
  @ApiProperty({ type: RestoredVillageDto })
  village!: RestoredVillageDto;

  @ApiProperty({ type: String, format: 'uuid' })
  versionId!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  restoredFromVersionId!: string;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { VerificationStatus } from '../../../generated/prisma/client';
import { SourceSummaryDto } from '../../sources/dto/source-response.dto';

/** Documentation only: a population record as returned to visitors and contributors. */
export class PopulationRecordPublicDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  villageId!: string;

  @ApiProperty({ format: 'uuid' })
  sourceId!: string;

  @ApiProperty({ example: 2500 })
  population!: number;

  @ApiProperty({ example: 2017 })
  year!: number;

  @ApiProperty({ enum: VerificationStatus, enumName: 'VerificationStatus' })
  status!: VerificationStatus;

  @ApiPropertyOptional({ format: 'date-time', nullable: true })
  reviewedAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', description: 'Send this as expectedUpdatedAt when reviewing' })
  updatedAt!: string;

  @ApiProperty({ type: SourceSummaryDto })
  source!: SourceSummaryDto;
}

/** Editors and admins also receive the review fields. */
export class PopulationRecordDto extends PopulationRecordPublicDto {
  @ApiProperty({ format: 'uuid', description: 'Editors/admins only' })
  submittedById!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Editors/admins only' })
  reviewedById!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Editors/admins only' })
  reviewNote!: string | null;
}

export class PopulationYearDto {
  @ApiProperty({ example: 2017 })
  year!: number;

  @ApiProperty({
    example: true,
    description: 'True when the records shown for this year report different numbers. Nothing is merged or overwritten.',
  })
  hasConflict!: boolean;

  @ApiProperty({
    type: [PopulationRecordDto],
    description: 'Visitors and contributors do not get submittedById, reviewedById and reviewNote',
  })
  records!: PopulationRecordDto[];
}

export class PopulationHistoryDto {
  @ApiProperty({ format: 'uuid' })
  villageId!: string;

  @ApiProperty({ enum: VerificationStatus, enumName: 'VerificationStatus' })
  status!: VerificationStatus;

  @ApiProperty({ type: [PopulationYearDto] })
  years!: PopulationYearDto[];
}

export class GovernoratePopulationDto {
  @ApiProperty({ format: 'uuid' })
  governorateId!: string;

  @ApiProperty({ example: 'نابلس' })
  nameAr!: string;

  @ApiPropertyOptional({ example: 'Nablus', nullable: true })
  nameEn!: string | null;

  @ApiProperty({ example: 2, description: 'Public villages with at least one public record' })
  villagesWithData!: number;

  @ApiProperty({ example: 1, description: "Villages whose latest year has different values from different sources" })
  villagesWithConflict!: number;

  @ApiProperty({ example: 3500, description: "Sum using the lowest value of each village's latest year" })
  totalPopulationMin!: number;

  @ApiProperty({ example: 3700, description: 'Sum using the highest value. Equal to the min when there is no conflict.' })
  totalPopulationMax!: number;

  @ApiPropertyOptional({ example: 2020, nullable: true })
  latestYear!: number | null;
}

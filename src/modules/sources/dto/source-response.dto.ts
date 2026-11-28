import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SourceType, VerificationStatus } from '../../../generated/prisma/client';
import { PaginationMetaDto } from '../../../common/swagger/pagination-meta.dto';

/** Documentation only: shape of a source in API responses. */
export class SourceResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Palestinian Population Census 2017' })
  title!: string;

  @ApiPropertyOptional({ example: 'Palestinian Central Bureau of Statistics', nullable: true })
  author!: string | null;

  @ApiProperty({ enum: SourceType, enumName: 'SourceType' })
  type!: SourceType;

  @ApiPropertyOptional({ example: 'https://www.pcbs.gov.ps', nullable: true })
  url!: string | null;

  @ApiPropertyOptional({ example: 2017, nullable: true })
  year!: number | null;

  @ApiProperty({ enum: VerificationStatus, enumName: 'VerificationStatus' })
  status!: VerificationStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', description: 'Send this as expectedUpdatedAt when reviewing' })
  updatedAt!: string;
}

/** Short source summary embedded in population records and events. */
export class SourceSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'Palestinian Population Census 2017' })
  title!: string;

  @ApiProperty({ enum: SourceType, enumName: 'SourceType' })
  type!: SourceType;

  @ApiPropertyOptional({ example: 2017, nullable: true })
  year!: number | null;

  @ApiProperty({ enum: VerificationStatus, enumName: 'VerificationStatus' })
  status!: VerificationStatus;
}

export class SourcesPageDto {
  @ApiProperty({ type: [SourceResponseDto] })
  data!: SourceResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { VerificationStatus } from '../../../generated/prisma/client';
import { PaginationMetaDto } from '../../../common/swagger/pagination-meta.dto';
import { SourceSummaryDto } from '../../sources/dto/source-response.dto';

/** Documentation only: shape of a historical event in API responses. */
export class HistoricalEventDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  villageId!: string;

  @ApiProperty({ format: 'uuid' })
  sourceId!: string;

  @ApiProperty({ example: 'First school opened' })
  title!: string;

  @ApiProperty({ example: 'The first elementary school in the village opened with two classrooms.' })
  description!: string;

  @ApiPropertyOptional({ example: 1950, nullable: true })
  year!: number | null;

  @ApiPropertyOptional({ example: '1950-09-01T00:00:00.000Z', format: 'date-time', nullable: true })
  date!: string | null;

  @ApiProperty({ enum: VerificationStatus, enumName: 'VerificationStatus' })
  status!: VerificationStatus;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ format: 'date-time', description: 'Send this as expectedUpdatedAt when reviewing' })
  updatedAt!: string;

  @ApiProperty({ type: SourceSummaryDto })
  source!: SourceSummaryDto;
}

export class HistoricalEventsPageDto {
  @ApiProperty({ type: [HistoricalEventDto], description: 'Oldest first; undated events last' })
  data!: HistoricalEventDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

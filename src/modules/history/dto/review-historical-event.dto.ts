import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

const EXPECTED_UPDATED_AT_DOC = {
  example: '2026-11-26T10:00:00.000Z',
  description:
    'Recommended. The `updatedAt` of the version you reviewed. If the item changed since, ' +
    'the review is refused with 409 so you never approve something you did not see.',
};

export class VerifyHistoricalEventDto {
  @ApiPropertyOptional({ example: 'Matches the official census table', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional(EXPECTED_UPDATED_AT_DOC)
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}

export class RejectHistoricalEventDto {
  // A rejection must always explain why, so the submitter can correct it.
  @ApiProperty({ example: 'The cited book does not mention this event', maxLength: 500 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;

  @ApiPropertyOptional(EXPECTED_UPDATED_AT_DOC)
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}

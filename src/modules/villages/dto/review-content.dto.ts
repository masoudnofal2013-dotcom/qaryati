import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

// Not named VerifyContentDto / RejectContentDto: those names belong to the shared DTOs in
// src/common/dto (landmarks, heritage, economy, facilities). Swagger names schemas by class
// name, so two classes with the same name would overwrite each other in the API docs.

const EXPECTED_UPDATED_AT_DOC = {
  example: '2026-11-27T10:00:00.000Z',
  description:
    'Recommended. The `updatedAt` of the version you reviewed. If the item changed since ' +
    '(edited, geocoded or reviewed by someone else), the review is refused with 409.',
};

/** Body of PATCH .../verify for villages, village names and nearby places. */
export class VerifyVillageRecordDto {
  @ApiPropertyOptional({ example: 'Checked against the PCBS locality list', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  /** `updatedAt` of the version the reviewer looked at; the review fails with 409 if it changed. */
  @ApiPropertyOptional(EXPECTED_UPDATED_AT_DOC)
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}

/** Body of PATCH .../reject. A reason is required so the author knows what to fix. */
export class RejectVillageRecordDto {
  @ApiProperty({ example: 'The coordinates point to a different village with the same name', maxLength: 500 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;

  /** `updatedAt` of the version the reviewer looked at; the review fails with 409 if it changed. */
  @ApiPropertyOptional(EXPECTED_UPDATED_AT_DOC)
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}

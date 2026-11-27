import { IsISO8601, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class VerifyHistoricalEventDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  /** `updatedAt` of the version the reviewer looked at; the review fails with 409 if it changed. */
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}

export class RejectHistoricalEventDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;

  /** `updatedAt` of the version the reviewer looked at; the review fails with 409 if it changed. */
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}

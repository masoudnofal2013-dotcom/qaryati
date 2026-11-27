import { IsISO8601, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** Body of PATCH .../verify for villages, village names and nearby places. */
export class VerifyContentDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  /** `updatedAt` of the version the reviewer looked at; the review fails with 409 if it changed. */
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}

/** Body of PATCH .../reject. A reason is required so the author knows what to fix. */
export class RejectContentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;

  /** `updatedAt` of the version the reviewer looked at; the review fails with 409 if it changed. */
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}

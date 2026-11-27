import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** Body of PATCH .../:id/verify — the note is optional. */
export class VerifyContentDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Body of PATCH .../:id/reject — a rejection must always explain why. */
export class RejectContentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;
}

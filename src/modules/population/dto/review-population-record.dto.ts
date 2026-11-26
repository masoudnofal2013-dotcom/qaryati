import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class VerifyPopulationRecordDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectPopulationRecordDto {
  // A rejection must always explain why, so the submitter can correct it.
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;
}

import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class VerifyHistoricalEventDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectHistoricalEventDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;
}

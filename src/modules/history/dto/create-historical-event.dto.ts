import { IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class CreateHistoricalEventDto {
  @IsUUID()
  sourceId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  description!: string;

  // Either a year, an exact date, or both. If both are given they must agree.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(new Date().getFullYear())
  year?: number;

  @IsOptional()
  @IsDateString({ strict: true })
  date?: string;
}

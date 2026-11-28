import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class CreateHistoricalEventDto {
  @ApiProperty({ format: 'uuid', description: 'Source for the event (required, must not be REJECTED)' })
  @IsUUID()
  sourceId!: string;

  @ApiProperty({ example: 'First school opened', maxLength: 200 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiProperty({ example: 'The first elementary school in the village opened with two classrooms.', maxLength: 5000 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  description!: string;

  // Either a year, an exact date, or both. If both are given they must agree.
  @ApiPropertyOptional({
    example: 1950,
    minimum: 1,
    description: 'If `date` is also sent, the year must match it. If only `date` is sent, the year is derived from it.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(new Date().getFullYear())
  year?: number;

  @ApiPropertyOptional({ example: '1950-09-01', format: 'date', description: 'YYYY-MM-DD, not in the future' })
  @IsOptional()
  @IsDateString({ strict: true })
  date?: string;
}

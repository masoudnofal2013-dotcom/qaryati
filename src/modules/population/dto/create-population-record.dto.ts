import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class CreatePopulationRecordDto {
  @ApiProperty({ format: 'uuid', description: 'Source that reports this number (required, must not be REJECTED)' })
  @IsUUID()
  sourceId!: string;

  @ApiProperty({ example: 2500, minimum: 1, maximum: 5_000_000 })
  @IsInt()
  @Min(1)
  @Max(5_000_000)
  population!: number;

  @ApiProperty({ example: 2017, minimum: 1800, description: 'Census/estimate year, not in the future' })
  @IsInt()
  @Min(1800)
  @Max(new Date().getFullYear())
  year!: number;
}

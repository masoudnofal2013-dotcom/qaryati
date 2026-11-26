import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class CreatePopulationRecordDto {
  @IsUUID()
  sourceId!: string;

  @IsInt()
  @Min(0)
  @Max(5_000_000)
  population!: number;

  @IsInt()
  @Min(1800)
  @Max(new Date().getFullYear())
  year!: number;
}

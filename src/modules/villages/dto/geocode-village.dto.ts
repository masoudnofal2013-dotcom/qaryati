import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';

export class GeocodeVillageQueryDto {
  /** Replace coordinates that are already stored. Default: false. */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  overwrite: boolean = false;
}

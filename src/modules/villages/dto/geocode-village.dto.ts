import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';

export class GeocodeVillageQueryDto {
  /** Replace coordinates that are already stored. Default: false. */
  @ApiPropertyOptional({
    type: Boolean,
    default: false,
    description: 'Replace coordinates that are already stored. Without it, a village that has coordinates gets 409',
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  overwrite: boolean = false;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { SourceType } from '../../../generated/prisma/client';

export class CreateSourceDto {
  @ApiProperty({ example: 'Palestinian Population Census 2017', maxLength: 300 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  title!: string;

  @ApiPropertyOptional({ example: 'Palestinian Central Bureau of Statistics', maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  author?: string;

  @ApiProperty({ enum: SourceType, enumName: 'SourceType', example: SourceType.OFFICIAL_STATISTICS })
  @IsEnum(SourceType)
  type!: SourceType;

  @ApiPropertyOptional({ example: 'https://www.pcbs.gov.ps', description: 'Must include http(s)://' })
  @IsOptional()
  @IsUrl({ require_protocol: true })
  url?: string;

  @ApiPropertyOptional({ example: 2017, minimum: 1000, description: 'Publication year, not in the future' })
  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(new Date().getFullYear())
  year?: number;
}

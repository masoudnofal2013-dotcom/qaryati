import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateVillageDto {
  @ApiProperty({ example: 'سبسطية', maxLength: 150 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  nameAr!: string;

  @ApiPropertyOptional({ example: 'Sebastia', maxLength: 150 })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameEn?: string;

  @ApiPropertyOptional({
    example: 'From the Greek "Sebaste", the name Herod gave the city in honour of Augustus',
    maxLength: 2000,
    description: 'Origin or meaning of the name',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  nameOrigin?: string;

  @ApiProperty({ format: 'uuid', description: 'Governorate the village belongs to' })
  @IsUUID()
  governorateId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    nullable: true,
    description: 'Must belong to the same governorate (otherwise 422)',
  })
  @IsOptional()
  @IsUUID()
  localAuthorityId?: string | null;

  // Latitude and longitude must be sent together (checked in the service).
  @ApiPropertyOptional({
    example: 32.2758,
    minimum: -90,
    maximum: 90,
    description: 'Send together with longitude (otherwise 400). Can also be filled by POST /villages/{id}/geocode',
  })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({
    example: 35.1952,
    minimum: -180,
    maximum: 180,
    description: 'Send together with latitude (otherwise 400)',
  })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  // Lowest point in the region is the Dead Sea shore (about -430 m).
  @ApiPropertyOptional({
    example: 440,
    minimum: -500,
    maximum: 1500,
    description: 'Metres above sea level (the Dead Sea shore is about -430 m)',
  })
  @IsOptional()
  @IsNumber()
  @Min(-500)
  @Max(1500)
  elevationMeters?: number;

  @ApiPropertyOptional({ example: 4.8, minimum: 0.01, maximum: 1000 })
  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Max(1000)
  areaKm2?: number;

  @ApiPropertyOptional({ example: '11 km north-west of Nablus, on a hill', maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  locationDescription?: string;

  @ApiPropertyOptional({ maxLength: 10000 })
  @IsOptional()
  @IsString()
  @MaxLength(10000)
  historicalOverview?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Source of the historical overview' })
  @IsOptional()
  @IsUUID()
  historySourceId?: string;
}

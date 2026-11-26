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
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  nameAr!: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameEn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  nameOrigin?: string;

  @IsUUID()
  governorateId!: string;

  @IsOptional()
  @IsUUID()
  localAuthorityId?: string | null;

  // Latitude and longitude must be sent together (checked in the service).
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  // Lowest point in the region is the Dead Sea shore (about -430 m).
  @IsOptional()
  @IsNumber()
  @Min(-500)
  @Max(1500)
  elevationMeters?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Max(1000)
  areaKm2?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  locationDescription?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  historicalOverview?: string;

  @IsOptional()
  @IsUUID()
  historySourceId?: string;
}

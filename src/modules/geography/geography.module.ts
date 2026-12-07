import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { GeocodingService } from './geocoding/geocoding.service';
import { GeocodingCache, GeocodingProvider } from './geocoding/geocoding.types';
import { NominatimGeocodingProvider } from './geocoding/nominatim.provider';
import { RedisGeocodingCache } from './geocoding/redis-geocoding.cache';
import { NearbyPlacesController } from './nearby-places.controller';
import { NearbyPlacesService } from './nearby-places.service';

@Module({
  imports: [DatabaseModule],
  controllers: [NearbyPlacesController],
  providers: [
    NearbyPlacesService,
    GeocodingService,
    // To change the geocoding provider or cache, change only these two lines.
    { provide: GeocodingProvider, useClass: NominatimGeocodingProvider },
    { provide: GeocodingCache, useClass: RedisGeocodingCache },
  ],
  exports: [GeocodingService],
})
export class GeographyModule {}

import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { GeographyModule } from '../geography/geography.module';
import { VillageBulkController } from './village-bulk.controller';
import { VillageBulkService } from './village-bulk.service';
import { VillageMapController } from './village-map.controller';
import { VillageMapService } from './village-map.service';
import { VillagesController } from './villages.controller';
import { VillagesService } from './villages.service';

@Module({
  imports: [DatabaseModule, GeographyModule],
  // VillageMapController first: its `villages/geojson` must win over `villages/:id`.
  controllers: [VillageMapController, VillageBulkController, VillagesController],
  providers: [VillagesService, VillageBulkService, VillageMapService],
  exports: [VillagesService],
})
export class VillagesModule {}

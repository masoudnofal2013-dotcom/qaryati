
import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { GeographyModule } from '../geography/geography.module';

import { VillagesController } from './villages.controller';
import { VillagesService } from './villages.service';

import { VillageBulkController } from './village-bulk.controller';
import { VillageBulkService } from './village-bulk.service';

import { VillageMapController } from './village-map.controller';
import { VillageMapService } from './village-map.service';

import { VillageVersionsController } from './versions/village-versions.controller';
import { VillageVersionsService } from './versions/village-versions.service';

@Module({
  imports: [DatabaseModule, GeographyModule],

  // Static routes must be registered before villages/:id.
  controllers: [
    VillageMapController,
    VillageBulkController,
    VillageVersionsController,
    VillagesController,
  ],

  providers: [
    VillagesService,
    VillageBulkService,
    VillageMapService,
    VillageVersionsService,
  ],

  exports: [VillagesService],
})
export class VillagesModule {}

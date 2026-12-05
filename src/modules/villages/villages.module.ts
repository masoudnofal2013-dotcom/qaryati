import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { GeographyModule } from '../geography/geography.module';
import { VillagesController } from './villages.controller';
import { VillagesService } from './villages.service';
import { VillageVersionsController } from './versions/village-versions.controller';
import { VillageVersionsService } from './versions/village-versions.service';

@Module({
  imports: [DatabaseModule, GeographyModule],

  controllers: [
    VillagesController,
    VillageVersionsController,
  ],

  providers: [
    VillagesService,
    VillageVersionsService,
  ],

  exports: [VillagesService],
})
export class VillagesModule {}
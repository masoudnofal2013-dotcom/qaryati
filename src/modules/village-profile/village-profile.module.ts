import { Module } from '@nestjs/common';

import { EconomyModule } from '../economy/economy.module';
import { FacilitiesModule } from '../facilities/facilities.module';
import { HeritageModule } from '../heritage/heritage.module';
import { HistoryModule } from '../history/history.module';
import { LandmarksModule } from '../landmarks/landmarks.module';
import { PopulationModule } from '../population/population.module';
import { VillagesModule } from '../villages/villages.module';
import { VillageProfileController } from './village-profile.controller';
import { VillageProfileService } from './village-profile.service';

/** Sits above the content modules: it depends on them, and none of them depends on it. */
@Module({
  imports: [
    VillagesModule,
    PopulationModule,
    HistoryModule,
    LandmarksModule,
    HeritageModule,
    EconomyModule,
    FacilitiesModule,
  ],
  controllers: [VillageProfileController],
  providers: [VillageProfileService],
})
export class VillageProfileModule {}

import { Injectable } from '@nestjs/common';

import { Paginated } from '../../common/pagination-query.dto';
import { VerificationStatus } from '../../generated/prisma/client';
import { EconomyQueryDto } from '../economy/dto/economy-query.dto';
import { EconomyService } from '../economy/economy.service';
import { FacilitiesQueryDto } from '../facilities/dto/facilities-query.dto';
import { FacilitiesService } from '../facilities/facilities.service';
import { HeritageQueryDto } from '../heritage/dto/heritage-query.dto';
import { HeritageService } from '../heritage/heritage.service';
import { QueryHistoricalEventsDto } from '../history/dto/query-historical-events.dto';
import { HistoryService } from '../history/history.service';
import { LandmarkQueryDto } from '../landmarks/dto/landmark-query.dto';
import { LandmarksService } from '../landmarks/landmarks.service';
import { QueryPopulationDto } from '../population/dto/query-population.dto';
import { PopulationService } from '../population/population.service';
import { publicPopulationRecord } from '../population/public-population';
import { VillagesService } from '../villages/villages.service';

/** How many items of each section the profile returns. The full lists stay on their own endpoints. */
export const PROFILE_SECTION_SIZE = 10;

export interface ProfileSection<T> {
  data: T[];
  total: number;
}

/**
 * Facade over the village and content modules: one call builds the whole village page.
 *
 * It only composes the public methods of the other services, so every visibility rule stays
 * in the module that owns the data and cannot drift apart from the single-resource endpoints.
 */
@Injectable()
export class VillageProfileService {
  constructor(
    private readonly villages: VillagesService,
    private readonly population: PopulationService,
    private readonly history: HistoryService,
    private readonly landmarks: LandmarksService,
    private readonly heritage: HeritageService,
    private readonly economy: EconomyService,
    private readonly facilities: FacilitiesService,
  ) {}

  async getProfile(villageId: string, verifiedOnly: boolean) {
    // Runs first and alone: it decides the 404 for a village that is missing or not public,
    // before any of its content is read.
    const village = await this.villages.findOne(villageId, verifiedOnly);

    // Visitors get VERIFIED; editors and admins get every status.
    const status = verifiedOnly ? VerificationStatus.VERIFIED : undefined;
    const firstPage = <Q extends object>(query: Q): Q =>
      Object.assign(query, { page: 1, limit: PROFILE_SECTION_SIZE, status });

    // The sections do not depend on each other, so they are read in parallel.
    const [population, events, landmarks, heritage, economy, facilities] = await Promise.all([
      this.populationSection(villageId, verifiedOnly),
      this.history.getTimeline(villageId, firstPage(new QueryHistoricalEventsDto()), verifiedOnly),
      this.landmarks.listForVillage(villageId, firstPage(new LandmarkQueryDto()), verifiedOnly),
      this.heritage.listForVillage(villageId, firstPage(new HeritageQueryDto()), verifiedOnly),
      this.economy.listForVillage(villageId, firstPage(new EconomyQueryDto()), verifiedOnly),
      this.facilities.listForVillage(villageId, firstPage(new FacilitiesQueryDto()), verifiedOnly),
    ]);

    return {
      village,
      population,
      historicalEvents: toSection(events),
      landmarks: toSection(landmarks),
      heritageItems: toSection(heritage),
      economicActivities: toSection(economy),
      publicFacilities: toSection(facilities),
    };
  }

  /** The most recent years first; `total` is the number of years that have records. */
  private async populationSection(villageId: string, verifiedOnly: boolean) {
    const query = Object.assign(new QueryPopulationDto(), { status: undefined });
    const { years } = await this.population.getHistory(villageId, query, verifiedOnly);
    const latest = years.slice(-PROFILE_SECTION_SIZE).reverse();

    return {
      data: verifiedOnly
        ? // Same rule as GET /villages/:id/population: review fields are for editors only.
          latest.map((year) => ({ ...year, records: year.records.map(publicPopulationRecord) }))
        : latest,
      total: years.length,
    };
  }
}

function toSection<T>(page: { data: T[]; meta: Paginated<T>['meta'] }): ProfileSection<T> {
  return { data: page.data, total: page.meta.total };
}

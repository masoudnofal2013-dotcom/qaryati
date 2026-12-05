import { ApiProperty } from '@nestjs/swagger';

import { EconomyItemDto } from '../../economy/dto/economy-response.dto';
import { FacilitiesItemDto } from '../../facilities/dto/facilities-response.dto';
import { HeritageItemDto } from '../../heritage/dto/heritage-response.dto';
import { HistoricalEventDto } from '../../history/dto/historical-event-response.dto';
import { LandmarksItemDto } from '../../landmarks/dto/landmarks-response.dto';
import { PopulationYearDto } from '../../population/dto/population-response.dto';
import { VillageDetailDto } from '../../villages/dto/village-response.dto';

// Documentation only: these classes describe what GET /villages/{id}/profile returns.

const TOTAL = {
  example: 14,
  description: 'All items this reader may see; `data` holds at most 10 of them',
} as const;

export class ProfilePopulationSectionDto {
  @ApiProperty({
    type: () => [PopulationYearDto],
    description: 'At most the 10 most recent years, newest first. Review fields are removed for visitors',
  })
  data!: PopulationYearDto[];

  @ApiProperty({ example: 3, description: 'Number of years that have records' })
  total!: number;
}

export class ProfileEventsSectionDto {
  @ApiProperty({ type: () => [HistoricalEventDto], description: 'Oldest first' })
  data!: HistoricalEventDto[];

  @ApiProperty(TOTAL)
  total!: number;
}

export class ProfileLandmarksSectionDto {
  @ApiProperty({ type: () => [LandmarksItemDto], description: 'Sorted by name' })
  data!: LandmarksItemDto[];

  @ApiProperty(TOTAL)
  total!: number;
}

export class ProfileHeritageSectionDto {
  @ApiProperty({ type: () => [HeritageItemDto], description: 'Sorted by name' })
  data!: HeritageItemDto[];

  @ApiProperty(TOTAL)
  total!: number;
}

export class ProfileEconomySectionDto {
  @ApiProperty({ type: () => [EconomyItemDto], description: 'Sorted by name' })
  data!: EconomyItemDto[];

  @ApiProperty(TOTAL)
  total!: number;
}

export class ProfileFacilitiesSectionDto {
  @ApiProperty({ type: () => [FacilitiesItemDto], description: 'Sorted by name' })
  data!: FacilitiesItemDto[];

  @ApiProperty(TOTAL)
  total!: number;
}

export class VillageProfileDto {
  @ApiProperty({ type: () => VillageDetailDto, description: 'Same shape as GET /villages/{id}' })
  village!: VillageDetailDto;

  @ApiProperty({ type: () => ProfilePopulationSectionDto })
  population!: ProfilePopulationSectionDto;

  @ApiProperty({ type: () => ProfileEventsSectionDto })
  historicalEvents!: ProfileEventsSectionDto;

  @ApiProperty({ type: () => ProfileLandmarksSectionDto })
  landmarks!: ProfileLandmarksSectionDto;

  @ApiProperty({ type: () => ProfileHeritageSectionDto })
  heritageItems!: ProfileHeritageSectionDto;

  @ApiProperty({ type: () => ProfileEconomySectionDto })
  economicActivities!: ProfileEconomySectionDto;

  @ApiProperty({ type: () => ProfileFacilitiesSectionDto })
  publicFacilities!: ProfileFacilitiesSectionDto;
}

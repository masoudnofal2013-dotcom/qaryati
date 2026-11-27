import { Req } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import {
  canReadUnverified,
  type ContentRequest,
} from '../../common/content-access';

import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../generated/prisma/client';

import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ActorId } from './actor-id.decorator';
import { CreatePopulationRecordDto } from './dto/create-population-record.dto';
import { QueryPopulationDto } from './dto/query-population.dto';
import {
  RejectPopulationRecordDto,
  VerifyPopulationRecordDto,
} from './dto/review-population-record.dto';
import { UpdatePopulationRecordDto } from './dto/update-population-record.dto';
import { PopulationService } from './population.service';

import { publicPopulationRecord } from './public-population';
// Access rules (enforced by the global JwtAuthGuard + RolesGuard, tested in
// population.permissions.spec.ts):
//   POST   villages/:villageId/population  -> ADMIN, EDITOR, CONTRIBUTOR
//   PATCH  population/:id                  -> ADMIN, EDITOR
//   PATCH  population/:id/verify|reject    -> ADMIN, EDITOR (never the author)
//   GET    (all)                           -> public; visitors and contributors see verified data only
@Controller()
export class PopulationController {
  constructor(private readonly populationService: PopulationService) {}

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/population')
  create(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Body() dto: CreatePopulationRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.populationService.create(villageId, dto, actorId);
  }

  @Public()
  @Get('villages/:villageId/population')
  async getHistory(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Query() query: QueryPopulationDto,
    @Req() request: ContentRequest,
  ) {
    const verifiedOnly = !canReadUnverified(request.user);

    const result = await this.populationService.getHistory(
      villageId,
      query,
      verifiedOnly,
    );

    if (!verifiedOnly) {
      return result;
    }

    return {
      ...result,
      years: result.years.map((year) => ({
        ...year,
        records: year.records.map(publicPopulationRecord),
      })),
    };
  }

  // Declared before `population/:id` so "stats" is not treated as an id.
  @Public()
  @Get('population/stats/by-governorate')
  populationByGovernorate() {
    return this.populationService.populationByGovernorate();
  }

  @Public()
  @Get('population/:id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: ContentRequest,
  ) {
    const verifiedOnly = !canReadUnverified(request.user);

    const record = await this.populationService.findOne(id, verifiedOnly);

    return verifiedOnly ? publicPopulationRecord(record) : record;
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('population/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePopulationRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.populationService.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('population/:id/verify')
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyPopulationRecordDto,
    @ActorId() reviewerId: string,
  ) {
    return this.populationService.verify(id, reviewerId, dto.note, dto.expectedUpdatedAt);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('population/:id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectPopulationRecordDto,
    @ActorId() reviewerId: string,
  ) {
    return this.populationService.reject(id, reviewerId, dto.note, dto.expectedUpdatedAt);
  }
}

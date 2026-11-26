import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ActorId } from './actor-id.decorator';
import { CreatePopulationRecordDto } from './dto/create-population-record.dto';
import { QueryPopulationDto } from './dto/query-population.dto';
import {
  RejectPopulationRecordDto,
  VerifyPopulationRecordDto,
} from './dto/review-population-record.dto';
import { UpdatePopulationRecordDto } from './dto/update-population-record.dto';
import { PopulationService } from './population.service';

// TODO: add the role guards from the auth module once it is merged:
//   POST   .../population           -> CONTRIBUTOR, EDITOR, ADMIN
//   PATCH  population/:id           -> CONTRIBUTOR (own record), EDITOR, ADMIN
//   PATCH  population/:id/verify    -> EDITOR, ADMIN
//   PATCH  population/:id/reject    -> EDITOR, ADMIN
//   GET    (all)                    -> public
@Controller()
export class PopulationController {
  constructor(private readonly populationService: PopulationService) {}

  @Post('villages/:villageId/population')
  create(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Body() dto: CreatePopulationRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.populationService.create(villageId, dto, actorId);
  }

  @Get('villages/:villageId/population')
  getHistory(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Query() query: QueryPopulationDto,
  ) {
    return this.populationService.getHistory(villageId, query);
  }

  // Declared before `population/:id` so "stats" is not treated as an id.
  @Get('population/stats/by-governorate')
  populationByGovernorate() {
    return this.populationService.populationByGovernorate();
  }

  @Get('population/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.populationService.findOne(id);
  }

  @Patch('population/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePopulationRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.populationService.update(id, dto, actorId);
  }

  @Patch('population/:id/verify')
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyPopulationRecordDto,
    @ActorId() reviewerId: string,
  ) {
    return this.populationService.verify(id, reviewerId, dto.note);
  }

  @Patch('population/:id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectPopulationRecordDto,
    @ActorId() reviewerId: string,
  ) {
    return this.populationService.reject(id, reviewerId, dto.note);
  }
}

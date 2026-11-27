import { Req } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { canReadUnverified, type ContentRequest } from '../../common/content-access';

import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../generated/prisma/client';

import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ActorId } from '../../common/decorators/actor-id.decorator';
import { CreateHistoricalEventDto } from './dto/create-historical-event.dto';
import { QueryHistoricalEventsDto } from './dto/query-historical-events.dto';
import {
  RejectHistoricalEventDto,
  VerifyHistoricalEventDto,
} from './dto/review-historical-event.dto';
import { UpdateHistoricalEventDto } from './dto/update-historical-event.dto';
import { HistoryService } from './history.service';

// Access rules (enforced by the global JwtAuthGuard + RolesGuard, tested in
// history.permissions.spec.ts):
//   POST   villages/:villageId/events  -> ADMIN, EDITOR, CONTRIBUTOR
//   PATCH  events/:id                  -> ADMIN, EDITOR
//   PATCH  events/:id/verify|reject    -> ADMIN, EDITOR (never the author)
//   GET    (all)                       -> public; visitors and contributors see verified data only
@Controller()
export class HistoryController {
  constructor(private readonly historyService: HistoryService) {}

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/events')
  create(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Body() dto: CreateHistoricalEventDto,
    @ActorId() actorId: string,
  ) {
    return this.historyService.create(villageId, dto, actorId);
  }

  @Public()
  @Get('villages/:villageId/events')
  getTimeline(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Query() query: QueryHistoricalEventsDto,
    @Req() request: ContentRequest,
  ) {
    return this.historyService.getTimeline(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('events/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.historyService.findOne(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('events/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHistoricalEventDto,
    @ActorId() actorId: string,
  ) {
    return this.historyService.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('events/:id/verify')
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyHistoricalEventDto,
    @ActorId() reviewerId: string,
  ) {
    return this.historyService.verify(id, reviewerId, dto.note, dto.expectedUpdatedAt);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('events/:id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectHistoricalEventDto,
    @ActorId() reviewerId: string,
  ) {
    return this.historyService.reject(id, reviewerId, dto.note, dto.expectedUpdatedAt);
  }
}





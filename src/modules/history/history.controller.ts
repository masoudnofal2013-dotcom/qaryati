import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
// TODO: replace with the shared current-user decorator from the auth module.
import { ActorId } from '../population/actor-id.decorator';
import { CreateHistoricalEventDto } from './dto/create-historical-event.dto';
import { QueryHistoricalEventsDto } from './dto/query-historical-events.dto';
import {
  RejectHistoricalEventDto,
  VerifyHistoricalEventDto,
} from './dto/review-historical-event.dto';
import { UpdateHistoricalEventDto } from './dto/update-historical-event.dto';
import { HistoryService } from './history.service';

// TODO: add the role guards from the auth module once it is merged:
//   POST   .../events           -> CONTRIBUTOR, EDITOR, ADMIN
//   PATCH  events/:id           -> CONTRIBUTOR (own event), EDITOR, ADMIN
//   PATCH  events/:id/verify    -> EDITOR, ADMIN
//   PATCH  events/:id/reject    -> EDITOR, ADMIN
//   GET    (all)                -> public
@Controller()
export class HistoryController {
  constructor(private readonly historyService: HistoryService) {}

  @Post('villages/:villageId/events')
  create(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Body() dto: CreateHistoricalEventDto,
    @ActorId() actorId: string,
  ) {
    return this.historyService.create(villageId, dto, actorId);
  }

  @Get('villages/:villageId/events')
  getTimeline(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Query() query: QueryHistoricalEventsDto,
  ) {
    return this.historyService.getTimeline(villageId, query);
  }

  @Get('events/:id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.historyService.findOne(id);
  }

  @Patch('events/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHistoricalEventDto,
    @ActorId() actorId: string,
  ) {
    return this.historyService.update(id, dto, actorId);
  }

  @Patch('events/:id/verify')
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyHistoricalEventDto,
    @ActorId() reviewerId: string,
  ) {
    return this.historyService.verify(id, reviewerId, dto.note);
  }

  @Patch('events/:id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectHistoricalEventDto,
    @ActorId() reviewerId: string,
  ) {
    return this.historyService.reject(id, reviewerId, dto.note);
  }
}

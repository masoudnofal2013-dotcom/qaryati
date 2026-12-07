import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';

import { Role } from '../../generated/prisma/client';
import { canReadUnverified, type ContentRequest } from '../../common/content-access';
import { ActorId } from '../../common/decorators/actor-id.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrors } from '../../common/swagger/api-error-responses';

import { CreateHistoricalEventDto } from './dto/create-historical-event.dto';
import { HistoricalEventDto, HistoricalEventsPageDto } from './dto/historical-event-response.dto';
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

const PUBLIC_READ =
  'Public. Visitors and contributors only see VERIFIED events whose source is VERIFIED and whose ' +
  'village is public. Editors and admins see everything.';

const REVIEW_RULES =
  'Only PENDING events can be reviewed. You cannot review an event you created or edited (403, checked ' +
  'from the audit log). If two editors review at the same time, only one succeeds (409). Send ' +
  '`expectedUpdatedAt` to refuse the review if the event changed after you loaded it (409). ' +
  'The note is stored in the audit log.';

const VILLAGE_PARAM = { name: 'villageId', format: 'uuid', description: 'Village id' };
const ID_PARAM = { name: 'id', format: 'uuid', description: 'Historical event id' };

@ApiTags('Historical events')
@ApiBearerAuth('JWT')
@Controller()
export class HistoryController {
  constructor(private readonly historyService: HistoryService) {}

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/events')
  @ApiOperation({
    summary: 'Add a historical event',
    description:
      'Roles: ADMIN, EDITOR, CONTRIBUTOR. Starts as PENDING. Send a year, a date, or both (they must ' +
      'match); no future dates. Audited.',
  })
  @ApiParam(VILLAGE_PARAM)
  @ApiCreatedResponse({ type: HistoricalEventDto })
  @ApiErrors(
    [400, 'Invalid body, year does not match date, or date in the future'],
    401,
    403,
    [404, 'Village or source not found'],
    [422, 'The cited source is REJECTED'],
    429,
  )
  create(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Body() dto: CreateHistoricalEventDto,
    @ActorId() actorId: string,
  ) {
    return this.historyService.create(villageId, dto, actorId);
  }

  @Public()
  @Get('villages/:villageId/events')
  @ApiOperation({
    summary: 'Timeline of a village',
    description: `${PUBLIC_READ} Oldest first, undated events last. Visitors get 404 for a village that is not public.`,
  })
  @ApiParam(VILLAGE_PARAM)
  @ApiOkResponse({ type: HistoricalEventsPageDto })
  @ApiErrors(400, 401, [404, 'Village not found, or not public for this reader'], 429)
  getTimeline(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Query() query: QueryHistoricalEventsDto,
    @Req() request: ContentRequest,
  ) {
    return this.historyService.getTimeline(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('events/:id')
  @ApiOperation({ summary: 'Get one historical event', description: `${PUBLIC_READ} Otherwise 404.` })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: HistoricalEventDto })
  @ApiErrors(400, 401, 404, 429)
  findOne(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.historyService.findOne(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('events/:id')
  @ApiOperation({
    summary: 'Edit a pending historical event',
    description:
      'Roles: ADMIN, EDITOR. Only PENDING events can be edited. If the event is reviewed while you edit it, ' +
      'nothing is changed (409). Year/date rules are re-checked on the final values. After editing, you ' +
      'cannot review this event yourself. Audited.',
  })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: HistoricalEventDto })
  @ApiErrors(
    [400, 'Invalid body, year does not match date, or date in the future'],
    401,
    403,
    [404, 'Event or source not found'],
    [409, 'Event is not pending, or was reviewed during the edit'],
    [422, 'The cited source is REJECTED'],
    429,
  )
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateHistoricalEventDto,
    @ActorId() actorId: string,
  ) {
    return this.historyService.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('events/:id/verify')
  @ApiOperation({ summary: 'Verify a historical event', description: `Roles: ADMIN, EDITOR. ${REVIEW_RULES} Audited.` })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: HistoricalEventDto })
  @ApiErrors(
    400,
    401,
    [403, 'Role not allowed, or you created/edited this event'],
    404,
    [409, 'Not pending anymore, reviewed concurrently, or changed since expectedUpdatedAt'],
    429,
  )
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyHistoricalEventDto,
    @ActorId() reviewerId: string,
  ) {
    return this.historyService.verify(id, reviewerId, dto.note, dto.expectedUpdatedAt);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('events/:id/reject')
  @ApiOperation({
    summary: 'Reject a historical event',
    description: `Roles: ADMIN, EDITOR. A reason (note) is required. ${REVIEW_RULES} Audited.`,
  })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: HistoricalEventDto })
  @ApiErrors(
    [400, 'Invalid body or missing reason (note)'],
    401,
    [403, 'Role not allowed, or you created/edited this event'],
    404,
    [409, 'Not pending anymore, reviewed concurrently, or changed since expectedUpdatedAt'],
    429,
  )
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectHistoricalEventDto,
    @ActorId() reviewerId: string,
  ) {
    return this.historyService.reject(id, reviewerId, dto.note, dto.expectedUpdatedAt);
  }
}

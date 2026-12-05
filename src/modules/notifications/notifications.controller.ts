import { Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';

import { ActorId } from '../../common/decorators/actor-id.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrors } from '../../common/swagger/api-error-responses';
import { Role } from '../../generated/prisma/client';
import {
  MarkedReadDto,
  NotificationDto,
  NotificationsPageDto,
  UnreadCountDto,
} from './dto/notification-response.dto';
import { QueryNotificationsDto } from './dto/query-notifications.dto';
import { NotificationsService } from './notifications.service';

const ID = { name: 'id', format: 'uuid', description: 'Notification id' };
const NOT_OWN: [number, string] = [404, 'Notification not found, or it belongs to someone else'];
const OWN = 'Any signed-in user. Only your own notifications.';

/** The user is always taken from the token: there is no way to name another recipient. */
@ApiTags('Notifications')
@ApiBearerAuth('JWT')
@Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List my notifications', description: `${OWN} Newest first.` })
  @ApiOkResponse({ type: NotificationsPageDto })
  @ApiErrors(400, 401, 403, 429)
  list(@ActorId() userId: string, @Query() query: QueryNotificationsDto) {
    return this.notifications.list(userId, query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Count my unread notifications', description: OWN })
  @ApiOkResponse({ type: UnreadCountDto })
  @ApiErrors(401, 403, 429)
  unreadCount(@ActorId() userId: string) {
    return this.notifications.unreadCount(userId);
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Mark all my notifications as read', description: OWN })
  @ApiOkResponse({ type: MarkedReadDto })
  @ApiErrors(401, 403, 429)
  markAllRead(@ActorId() userId: string) {
    return this.notifications.markAllRead(userId);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark one notification as read', description: OWN })
  @ApiParam(ID)
  @ApiOkResponse({ type: NotificationDto })
  @ApiErrors(400, 401, 403, NOT_OWN, 429)
  markRead(@ActorId() userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markRead(userId, id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete one notification', description: OWN })
  @ApiParam(ID)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiErrors(400, 401, 403, NOT_OWN, 429)
  remove(@ActorId() userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.remove(userId, id);
  }
}

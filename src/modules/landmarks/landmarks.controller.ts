import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { canReadUnverified, type ContentRequest } from '../../common/content-access';
import { ActorId } from '../../common/decorators/actor-id.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RejectContentDto, VerifyContentDto } from '../../common/dto/review-content.dto';
import { CreateLandmarkDto } from './dto/create-landmark.dto';
import { LandmarkQueryDto } from './dto/landmark-query.dto';
import { UpdateLandmarkDto } from './dto/update-landmark.dto';
import { LandmarksService } from './landmarks.service';

/**
 *   GET    /api/v1/villages/:villageId/landmarks   public (anonymous: VERIFIED only)
 *   GET    /api/v1/landmarks/:id                   public (anonymous: VERIFIED only)
 *   POST   /api/v1/villages/:villageId/landmarks   ADMIN, EDITOR, CONTRIBUTOR → always PENDING
 *   PATCH  /api/v1/landmarks/:id                   ADMIN, EDITOR
 *   PATCH  /api/v1/landmarks/:id/verify            ADMIN, EDITOR (not the submitter)
 *   PATCH  /api/v1/landmarks/:id/reject            ADMIN, EDITOR, not the submitter (note required)
 *   DELETE /api/v1/landmarks/:id                   ADMIN
 * Every write is audited in the same transaction.
 */
@Controller()
export class LandmarksController {
  constructor(private readonly service: LandmarksService) {}

  @Public()
  @Get('villages/:villageId/landmarks')
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: LandmarkQueryDto, @Req() request: ContentRequest) {
    return this.service.listForVillage(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('landmarks/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.service.getById(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/landmarks')
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateLandmarkDto, @ActorId() actorId: string) {
    return this.service.create(villageId, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('landmarks/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLandmarkDto, @ActorId() actorId: string) {
    return this.service.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('landmarks/:id/verify')
  verify(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyContentDto, @ActorId() actorId: string) {
    return this.service.verify(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('landmarks/:id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectContentDto, @ActorId() actorId: string) {
    return this.service.reject(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN)
  @Delete('landmarks/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.service.remove(id, actorId);
  }
}

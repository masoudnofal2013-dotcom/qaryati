import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { canReadUnverified, type ContentRequest } from '../../common/content-access';
import { ActorId } from '../../common/decorators/actor-id.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RejectContentDto, VerifyContentDto } from '../../common/dto/review-content.dto';
import { CreateHeritageDto } from './dto/create-heritage.dto';
import { HeritageQueryDto } from './dto/heritage-query.dto';
import { UpdateHeritageDto } from './dto/update-heritage.dto';
import { HeritageService } from './heritage.service';

/**
 *   GET    /api/v1/villages/:villageId/heritage-items   public (anonymous: VERIFIED only)
 *   GET    /api/v1/heritage-items/:id                   public (anonymous: VERIFIED only)
 *   POST   /api/v1/villages/:villageId/heritage-items   ADMIN, EDITOR, CONTRIBUTOR → always PENDING
 *   PATCH  /api/v1/heritage-items/:id                   ADMIN, EDITOR
 *   PATCH  /api/v1/heritage-items/:id/verify            ADMIN, EDITOR (not the submitter)
 *   PATCH  /api/v1/heritage-items/:id/reject            ADMIN, EDITOR, not the submitter (note required)
 *   DELETE /api/v1/heritage-items/:id                   ADMIN
 * Every write is audited in the same transaction.
 */
@Controller()
export class HeritageController {
  constructor(private readonly service: HeritageService) {}

  @Public()
  @Get('villages/:villageId/heritage-items')
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: HeritageQueryDto, @Req() request: ContentRequest) {
    return this.service.listForVillage(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('heritage-items/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.service.getById(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/heritage-items')
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateHeritageDto, @ActorId() actorId: string) {
    return this.service.create(villageId, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('heritage-items/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateHeritageDto, @ActorId() actorId: string) {
    return this.service.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('heritage-items/:id/verify')
  verify(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyContentDto, @ActorId() actorId: string) {
    return this.service.verify(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('heritage-items/:id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectContentDto, @ActorId() actorId: string) {
    return this.service.reject(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN)
  @Delete('heritage-items/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.service.remove(id, actorId);
  }
}

import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { canReadUnverified, type ContentRequest } from '../../common/content-access';
import { ActorId } from '../../common/decorators/actor-id.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RejectContentDto, VerifyContentDto } from '../../common/dto/review-content.dto';
import { CreateEconomyDto } from './dto/create-economy.dto';
import { EconomyQueryDto } from './dto/economy-query.dto';
import { UpdateEconomyDto } from './dto/update-economy.dto';
import { EconomyService } from './economy.service';

/**
 *   GET    /api/v1/villages/:villageId/economic-activities   public (anonymous: VERIFIED only)
 *   GET    /api/v1/economic-activities/:id                   public (anonymous: VERIFIED only)
 *   POST   /api/v1/villages/:villageId/economic-activities   ADMIN, EDITOR, CONTRIBUTOR → always PENDING
 *   PATCH  /api/v1/economic-activities/:id                   ADMIN, EDITOR
 *   PATCH  /api/v1/economic-activities/:id/verify            ADMIN, EDITOR (not the submitter)
 *   PATCH  /api/v1/economic-activities/:id/reject            ADMIN, EDITOR, not the submitter (note required)
 *   DELETE /api/v1/economic-activities/:id                   ADMIN
 * Every write is audited in the same transaction.
 */
@Controller()
export class EconomyController {
  constructor(private readonly service: EconomyService) {}

  @Public()
  @Get('villages/:villageId/economic-activities')
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: EconomyQueryDto, @Req() request: ContentRequest) {
    return this.service.listForVillage(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('economic-activities/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.service.getById(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/economic-activities')
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateEconomyDto, @ActorId() actorId: string) {
    return this.service.create(villageId, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('economic-activities/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEconomyDto, @ActorId() actorId: string) {
    return this.service.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('economic-activities/:id/verify')
  verify(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyContentDto, @ActorId() actorId: string) {
    return this.service.verify(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('economic-activities/:id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectContentDto, @ActorId() actorId: string) {
    return this.service.reject(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN)
  @Delete('economic-activities/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.service.remove(id, actorId);
  }
}

import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { canReadUnverified, type ContentRequest } from '../../common/content-access';
import { ActorId } from '../../common/decorators/actor-id.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RejectContentDto, VerifyContentDto } from '../../common/dto/review-content.dto';
import { CreateFacilitiesDto } from './dto/create-facilities.dto';
import { FacilitiesQueryDto } from './dto/facilities-query.dto';
import { UpdateFacilitiesDto } from './dto/update-facilities.dto';
import { FacilitiesService } from './facilities.service';

/**
 *   GET    /api/v1/villages/:villageId/facilities   public (anonymous: VERIFIED only)
 *   GET    /api/v1/facilities/:id                   public (anonymous: VERIFIED only)
 *   POST   /api/v1/villages/:villageId/facilities   ADMIN, EDITOR, CONTRIBUTOR → always PENDING
 *   PATCH  /api/v1/facilities/:id                   ADMIN, EDITOR
 *   PATCH  /api/v1/facilities/:id/verify            ADMIN, EDITOR (not the submitter)
 *   PATCH  /api/v1/facilities/:id/reject            ADMIN, EDITOR, not the submitter (note required)
 *   DELETE /api/v1/facilities/:id                   ADMIN
 * Every write is audited in the same transaction.
 */
@Controller()
export class FacilitiesController {
  constructor(private readonly service: FacilitiesService) {}

  @Public()
  @Get('villages/:villageId/facilities')
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: FacilitiesQueryDto, @Req() request: ContentRequest) {
    return this.service.listForVillage(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('facilities/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.service.getById(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/facilities')
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateFacilitiesDto, @ActorId() actorId: string) {
    return this.service.create(villageId, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('facilities/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateFacilitiesDto, @ActorId() actorId: string) {
    return this.service.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('facilities/:id/verify')
  verify(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyContentDto, @ActorId() actorId: string) {
    return this.service.verify(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('facilities/:id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectContentDto, @ActorId() actorId: string) {
    return this.service.reject(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN)
  @Delete('facilities/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.service.remove(id, actorId);
  }
}

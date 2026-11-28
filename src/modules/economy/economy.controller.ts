import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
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
import { ApiErrors } from '../../common/dto/api-docs.dto';
import { RejectContentDto, VerifyContentDto } from '../../common/dto/review-content.dto';
import { CreateEconomyDto } from './dto/create-economy.dto';
import { EconomyQueryDto } from './dto/economy-query.dto';
import { EconomyItemDto, EconomyPageDto } from './dto/economy-response.dto';
import { UpdateEconomyDto } from './dto/update-economy.dto';
import { EconomyService } from './economy.service';

const VILLAGE_ID = { name: 'villageId', format: 'uuid', description: 'Village the economic activities belong to' };
const ITEM_ID = { name: 'id', format: 'uuid', description: 'Economic activity id' };
const NOT_FOUND = { 404: 'Economic activity not found (ECONOMIC_ACTIVITY_NOT_FOUND). Anonymous users get 404 for anything not VERIFIED' };

/**
 * Economic activitys of a village: main crops, crafts, industries and livestock.
 * Every write is audited in the same transaction; new items always start as PENDING.
 */
@ApiTags('Economy & agriculture')
@Controller()
export class EconomyController {
  constructor(private readonly service: EconomyService) {}

  @Public()
  @Get('villages/:villageId/economic-activities')
  @ApiOperation({
    summary: 'List the economic activities of a village',
    description:
      'Public. Anonymous users see only VERIFIED economic activities of a VERIFIED village whose source (if any) is VERIFIED. ' +
      'EDITOR/ADMIN can filter by `status` to see PENDING or REJECTED items. Supports `type`, `sortBy`, `order`, `page`, `limit`.',
  })
  @ApiParam(VILLAGE_ID)
  @ApiOkResponse({ type: EconomyPageDto })
  @ApiErrors(400, { 404: 'Village not found (VILLAGE_NOT_FOUND)' }, 429)
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: EconomyQueryDto, @Req() request: ContentRequest) {
    return this.service.listForVillage(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('economic-activities/:id')
  @ApiOperation({ summary: 'Get one economic activity', description: 'Public. Anonymous users can only read VERIFIED items.' })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: EconomyItemDto })
  @ApiErrors(400, NOT_FOUND, 429)
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.service.getById(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/economic-activities')
  @ApiBearerAuth('JWT')
  @ApiOperation({
    summary: 'Add a economic activity to a village',
    description: 'ADMIN, EDITOR or CONTRIBUTOR. The item is always created as PENDING and waits for review. Audited (CREATE).',
  })
  @ApiParam(VILLAGE_ID)
  @ApiCreatedResponse({ type: EconomyItemDto, description: 'Created with status PENDING' })
  @ApiErrors({ 400: 'Validation failed (VALIDATION_ERROR)' }, 401, 403, { 404: 'Village not found (VILLAGE_NOT_FOUND)' }, 429)
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateEconomyDto, @ActorId() actorId: string) {
    return this.service.create(villageId, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('economic-activities/:id')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Update a economic activity', description: 'ADMIN or EDITOR. Audited (UPDATE) with the values before and after.' })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: EconomyItemDto })
  @ApiErrors({ 400: 'Validation failed (VALIDATION_ERROR)' }, 401, 403, NOT_FOUND, 429)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEconomyDto, @ActorId() actorId: string) {
    return this.service.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('economic-activities/:id/verify')
  @ApiBearerAuth('JWT')
  @ApiOperation({
    summary: 'Verify a pending economic activity',
    description: 'ADMIN or EDITOR who did not create or edit the item (four-eyes rule). Audited (VERIFY) with the optional note.',
  })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: EconomyItemDto, description: 'Now VERIFIED' })
  @ApiErrors(400, 401, { 403: 'Role not allowed, or you created/edited this item' }, NOT_FOUND, { 409: 'Item is not PENDING (NOT_PENDING)' }, 429)
  verify(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyContentDto, @ActorId() actorId: string) {
    return this.service.verify(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('economic-activities/:id/reject')
  @ApiBearerAuth('JWT')
  @ApiOperation({
    summary: 'Reject a pending economic activity',
    description: 'ADMIN or EDITOR who did not create or edit the item (four-eyes rule). A `note` explaining why is required. Audited (REJECT).',
  })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: EconomyItemDto, description: 'Now REJECTED' })
  @ApiErrors({ 400: 'Validation failed (VALIDATION_ERROR), e.g. missing note' }, 401, { 403: 'Role not allowed, or you created/edited this item' }, NOT_FOUND, { 409: 'Item is not PENDING (NOT_PENDING)' }, 429)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectContentDto, @ActorId() actorId: string) {
    return this.service.reject(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN)
  @Delete('economic-activities/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Delete a economic activity', description: 'ADMIN only. Audited (DELETE) with the deleted values.' })
  @ApiParam(ITEM_ID)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiErrors(400, 401, { 403: 'Only ADMIN can delete' }, NOT_FOUND, 429)
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.service.remove(id, actorId);
  }
}

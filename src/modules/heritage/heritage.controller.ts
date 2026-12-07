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
import { CreateHeritageDto } from './dto/create-heritage.dto';
import { HeritageQueryDto } from './dto/heritage-query.dto';
import { HeritageItemDto, HeritagePageDto } from './dto/heritage-response.dto';
import { UpdateHeritageDto } from './dto/update-heritage.dto';
import { HeritageService } from './heritage.service';

const VILLAGE_ID = { name: 'villageId', format: 'uuid', description: 'Village the heritage items belong to' };
const ITEM_ID = { name: 'id', format: 'uuid', description: 'Heritage item id' };
const NOT_FOUND = { 404: 'Heritage item not found (HERITAGE_ITEM_NOT_FOUND). Anonymous users get 404 for anything not VERIFIED' };

/**
 * Heritage items of a village: traditional crafts, foods, agricultural practices and traditions.
 * Every write is audited in the same transaction; new items always start as PENDING.
 */
@ApiTags('Heritage')
@Controller()
export class HeritageController {
  constructor(private readonly service: HeritageService) {}

  @Public()
  @Get('villages/:villageId/heritage-items')
  @ApiOperation({
    summary: 'List the heritage items of a village',
    description:
      'Public. Anonymous users see only VERIFIED heritage items of a VERIFIED village whose source (if any) is VERIFIED. ' +
      'EDITOR/ADMIN can filter by `status` to see PENDING or REJECTED items. Supports `type`, `sortBy`, `order`, `page`, `limit`.',
  })
  @ApiParam(VILLAGE_ID)
  @ApiOkResponse({ type: HeritagePageDto })
  @ApiErrors(400, { 404: 'Village not found (VILLAGE_NOT_FOUND)' }, 429)
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: HeritageQueryDto, @Req() request: ContentRequest) {
    return this.service.listForVillage(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('heritage-items/:id')
  @ApiOperation({ summary: 'Get one heritage item', description: 'Public. Anonymous users can only read VERIFIED items.' })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: HeritageItemDto })
  @ApiErrors(400, NOT_FOUND, 429)
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.service.getById(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/heritage-items')
  @ApiBearerAuth('JWT')
  @ApiOperation({
    summary: 'Add a heritage item to a village',
    description: 'ADMIN, EDITOR or CONTRIBUTOR. The item is always created as PENDING and waits for review. Audited (CREATE).',
  })
  @ApiParam(VILLAGE_ID)
  @ApiCreatedResponse({ type: HeritageItemDto, description: 'Created with status PENDING' })
  @ApiErrors({ 400: 'Validation failed (VALIDATION_ERROR)' }, 401, 403, { 404: 'Village not found (VILLAGE_NOT_FOUND)' }, 429)
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateHeritageDto, @ActorId() actorId: string) {
    return this.service.create(villageId, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('heritage-items/:id')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Update a heritage item', description: 'ADMIN or EDITOR. Audited (UPDATE) with the values before and after.' })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: HeritageItemDto })
  @ApiErrors({ 400: 'Validation failed (VALIDATION_ERROR)' }, 401, 403, NOT_FOUND, 429)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateHeritageDto, @ActorId() actorId: string) {
    return this.service.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('heritage-items/:id/verify')
  @ApiBearerAuth('JWT')
  @ApiOperation({
    summary: 'Verify a pending heritage item',
    description: 'ADMIN or EDITOR who did not create or edit the item (four-eyes rule). Audited (VERIFY) with the optional note.',
  })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: HeritageItemDto, description: 'Now VERIFIED' })
  @ApiErrors(400, 401, { 403: 'Role not allowed, or you created/edited this item' }, NOT_FOUND, { 409: 'Item is not PENDING (NOT_PENDING)' }, 429)
  verify(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyContentDto, @ActorId() actorId: string) {
    return this.service.verify(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('heritage-items/:id/reject')
  @ApiBearerAuth('JWT')
  @ApiOperation({
    summary: 'Reject a pending heritage item',
    description: 'ADMIN or EDITOR who did not create or edit the item (four-eyes rule). A `note` explaining why is required. Audited (REJECT).',
  })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: HeritageItemDto, description: 'Now REJECTED' })
  @ApiErrors({ 400: 'Validation failed (VALIDATION_ERROR), e.g. missing note' }, 401, { 403: 'Role not allowed, or you created/edited this item' }, NOT_FOUND, { 409: 'Item is not PENDING (NOT_PENDING)' }, 429)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectContentDto, @ActorId() actorId: string) {
    return this.service.reject(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN)
  @Delete('heritage-items/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Delete a heritage item', description: 'ADMIN only. Audited (DELETE) with the deleted values.' })
  @ApiParam(ITEM_ID)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiErrors(400, 401, { 403: 'Only ADMIN can delete' }, NOT_FOUND, 429)
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.service.remove(id, actorId);
  }
}

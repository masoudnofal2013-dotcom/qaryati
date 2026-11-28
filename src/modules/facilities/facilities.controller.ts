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
import { CreateFacilitiesDto } from './dto/create-facilities.dto';
import { FacilitiesQueryDto } from './dto/facilities-query.dto';
import { FacilitiesItemDto, FacilitiesPageDto } from './dto/facilities-response.dto';
import { UpdateFacilitiesDto } from './dto/update-facilities.dto';
import { FacilitiesService } from './facilities.service';

const VILLAGE_ID = { name: 'villageId', format: 'uuid', description: 'Village the public facilities belong to' };
const ITEM_ID = { name: 'id', format: 'uuid', description: 'Facility id' };
const NOT_FOUND = { 404: 'Facility not found (FACILITY_NOT_FOUND). Anonymous users get 404 for anything not VERIFIED' };

/**
 * Facilitys of a village: schools, clinics, libraries, community centers, parks and sports facilities (information only, not a complaint system).
 * Every write is audited in the same transaction; new items always start as PENDING.
 */
@ApiTags('Public facilities')
@Controller()
export class FacilitiesController {
  constructor(private readonly service: FacilitiesService) {}

  @Public()
  @Get('villages/:villageId/facilities')
  @ApiOperation({
    summary: 'List the public facilities of a village',
    description:
      'Public. Anonymous users see only VERIFIED public facilities of a VERIFIED village whose source (if any) is VERIFIED. ' +
      'EDITOR/ADMIN can filter by `status` to see PENDING or REJECTED items. Supports `type`, `sortBy`, `order`, `page`, `limit`.',
  })
  @ApiParam(VILLAGE_ID)
  @ApiOkResponse({ type: FacilitiesPageDto })
  @ApiErrors(400, { 404: 'Village not found (VILLAGE_NOT_FOUND)' }, 429)
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: FacilitiesQueryDto, @Req() request: ContentRequest) {
    return this.service.listForVillage(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('facilities/:id')
  @ApiOperation({ summary: 'Get one public facility', description: 'Public. Anonymous users can only read VERIFIED items.' })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: FacilitiesItemDto })
  @ApiErrors(400, NOT_FOUND, 429)
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.service.getById(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/facilities')
  @ApiBearerAuth('JWT')
  @ApiOperation({
    summary: 'Add a public facility to a village',
    description: 'ADMIN, EDITOR or CONTRIBUTOR. The item is always created as PENDING and waits for review. Audited (CREATE).',
  })
  @ApiParam(VILLAGE_ID)
  @ApiCreatedResponse({ type: FacilitiesItemDto, description: 'Created with status PENDING' })
  @ApiErrors({ 400: 'Validation failed (VALIDATION_ERROR) or latitude/longitude not given together (INVALID_COORDINATES)' }, 401, 403, { 404: 'Village not found (VILLAGE_NOT_FOUND)' }, 429)
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateFacilitiesDto, @ActorId() actorId: string) {
    return this.service.create(villageId, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('facilities/:id')
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Update a public facility', description: 'ADMIN or EDITOR. Audited (UPDATE) with the values before and after.' })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: FacilitiesItemDto })
  @ApiErrors({ 400: 'Validation failed (VALIDATION_ERROR) or latitude/longitude not given together (INVALID_COORDINATES)' }, 401, 403, NOT_FOUND, 429)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateFacilitiesDto, @ActorId() actorId: string) {
    return this.service.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('facilities/:id/verify')
  @ApiBearerAuth('JWT')
  @ApiOperation({
    summary: 'Verify a pending public facility',
    description: 'ADMIN or EDITOR who did not create or edit the item (four-eyes rule). Audited (VERIFY) with the optional note.',
  })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: FacilitiesItemDto, description: 'Now VERIFIED' })
  @ApiErrors(400, 401, { 403: 'Role not allowed, or you created/edited this item' }, NOT_FOUND, { 409: 'Item is not PENDING (NOT_PENDING)' }, 429)
  verify(@Param('id', ParseUUIDPipe) id: string, @Body() dto: VerifyContentDto, @ActorId() actorId: string) {
    return this.service.verify(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('facilities/:id/reject')
  @ApiBearerAuth('JWT')
  @ApiOperation({
    summary: 'Reject a pending public facility',
    description: 'ADMIN or EDITOR who did not create or edit the item (four-eyes rule). A `note` explaining why is required. Audited (REJECT).',
  })
  @ApiParam(ITEM_ID)
  @ApiOkResponse({ type: FacilitiesItemDto, description: 'Now REJECTED' })
  @ApiErrors({ 400: 'Validation failed (VALIDATION_ERROR), e.g. missing note' }, 401, { 403: 'Role not allowed, or you created/edited this item' }, NOT_FOUND, { 409: 'Item is not PENDING (NOT_PENDING)' }, 429)
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectContentDto, @ActorId() actorId: string) {
    return this.service.reject(id, actorId, dto.note);
  }

  @Roles(Role.ADMIN)
  @Delete('facilities/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT')
  @ApiOperation({ summary: 'Delete a public facility', description: 'ADMIN only. Audited (DELETE) with the deleted values.' })
  @ApiParam(ITEM_ID)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiErrors(400, 401, { 403: 'Only ADMIN can delete' }, NOT_FOUND, 429)
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.service.remove(id, actorId);
  }
}

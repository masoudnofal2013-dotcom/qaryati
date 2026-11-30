import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';

import {
  canReadUnverified,
  type ContentRequest,
} from '../../common/content-access';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrors } from '../../common/swagger/api-error-responses';
import { Role, VerificationStatus } from '../../generated/prisma/client';

import { ActorId } from './actor-id.decorator';
import { CreateVillageNameDto } from './dto/create-village-name.dto';
import { CreateVillageDto } from './dto/create-village.dto';
import { GeocodeVillageQueryDto } from './dto/geocode-village.dto';
import { QueryVillagesDto } from './dto/query-villages.dto';
import {
  RejectVillageRecordDto,
  VerifyVillageRecordDto,
} from './dto/review-content.dto';
import { UpdateVillageDto } from './dto/update-village.dto';
import {
  GeocodedVillageDto,
  VillageDetailDto,
  VillageDto,
  VillageNameDto,
  VillagesPageDto,
} from './dto/village-response.dto';
import { VillagesService } from './villages.service';

// Access rules (enforced by the global JwtAuthGuard + RolesGuard, tested in
// villages.permissions.spec.ts):
//   GET (all)                                   -> public; visitors and contributors see VERIFIED only
//   POST / PATCH, names, geocode, verify/reject -> EDITOR, ADMIN
//   DELETE village or name                      -> ADMIN

const PUBLIC_READ =
  'Public (token optional). Visitors and contributors only see public data: VERIFIED items whose ' +
  'source (if any) is VERIFIED and whose village is public. Editors and admins see everything, ' +
  'including PENDING and REJECTED.';

const REVIEW_RULES =
  'Roles: ADMIN, EDITOR. Only PENDING items can be reviewed (409). You cannot review an item you ' +
  'created, edited or geocoded (403, four-eyes rule checked from the audit log). If two editors review ' +
  'at the same time, only one succeeds (409). Send `expectedUpdatedAt` to refuse the review if the item ' +
  'changed after you loaded it (409). Audited.';

const REVIEW_403: [number, string] = [403, 'Role not allowed, or you created/edited this item'];
const REVIEW_409: [number, string] = [
  409,
  'Not PENDING, reviewed concurrently, or changed since expectedUpdatedAt',
];

const VILLAGE_ID = { name: 'id', format: 'uuid', description: 'Village id' };
const NAME_ID = {
  name: 'nameId',
  format: 'uuid',
  description: 'Name id. A name of another village is 404',
};

@ApiTags('Villages')
@ApiBearerAuth('JWT')
@Controller('villages')
export class VillagesController {
  constructor(private readonly villagesService: VillagesService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'List and search villages',
    description:
      `${PUBLIC_READ} \`status\` is forced to VERIFIED for visitors and contributors. ` +
      '`search` matches the Arabic, English and alternative/historical names in one raw SQL query.',
  })
  @ApiOkResponse({ type: VillagesPageDto })
  @ApiErrors(400, 401, 429)
  findAll(@Query() query: QueryVillagesDto, @Req() request: ContentRequest) {
    return this.villagesService.findAll(
      query,
      !canReadUnverified(request.user),
    );
  }

  @Public()
  @Get(':id')
  @ApiOperation({
    summary: 'Get a village with its names, nearby places and record counts',
    description: `${PUBLIC_READ} Names, nearby places and counts are filtered the same way.`,
  })
  @ApiParam(VILLAGE_ID)
  @ApiOkResponse({ type: VillageDetailDto })
  @ApiErrors(400, 401, [404, 'Village not found, or not public for this reader'], 429)
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: ContentRequest,
  ) {
    return this.villagesService.findOne(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Post()
  @ApiOperation({
    summary: 'Create a village',
    description: 'Roles: ADMIN, EDITOR. Starts as PENDING and waits for review by another user. Audited.',
  })
  @ApiCreatedResponse({ type: VillageDto, description: 'Created with status PENDING' })
  @ApiErrors(
    [400, 'Invalid body, unknown field, or latitude/longitude not sent together'],
    401,
    403,
    [404, 'Governorate, local authority or history source not found'],
    [422, 'Local authority does not belong to the governorate'],
    429,
  )
  create(@Body() dto: CreateVillageDto, @ActorId() actorId: string) {
    return this.villagesService.create(dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id')
  @ApiOperation({
    summary: 'Edit a village',
    description:
      'Roles: ADMIN, EDITOR. Any edit sets the village back to PENDING, even if it was VERIFIED, so it ' +
      'and everything under it are hidden from visitors until someone else verifies it. `status` cannot ' +
      'be sent (400). After editing, you cannot review this village yourself. Audited with before/after.',
  })
  @ApiParam(VILLAGE_ID)
  @ApiOkResponse({ type: VillageDto, description: 'Updated, status PENDING' })
  @ApiErrors(
    [400, 'Invalid body, unknown field (e.g. status), or latitude/longitude not sent together'],
    401,
    403,
    [404, 'Village, governorate, local authority or history source not found'],
    [422, 'Local authority does not belong to the governorate'],
    429,
  )
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVillageDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/verify')
  @ApiOperation({ summary: 'Verify a village', description: REVIEW_RULES })
  @ApiParam(VILLAGE_ID)
  @ApiOkResponse({ type: VillageDto, description: 'Now VERIFIED' })
  @ApiErrors(400, 401, REVIEW_403, 404, REVIEW_409, 429)
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyVillageRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.review(id, VerificationStatus.VERIFIED, actorId, dto);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/reject')
  @ApiOperation({
    summary: 'Reject a village',
    description: `A reason (note) is required. ${REVIEW_RULES}`,
  })
  @ApiParam(VILLAGE_ID)
  @ApiOkResponse({ type: VillageDto, description: 'Now REJECTED' })
  @ApiErrors([400, 'Invalid body or missing reason (note)'], 401, REVIEW_403, 404, REVIEW_409, 429)
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectVillageRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.review(id, VerificationStatus.REJECTED, actorId, dto);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a village', description: 'Role: ADMIN. Audited with the deleted values.' })
  @ApiParam(VILLAGE_ID)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiErrors(
    400,
    401,
    [403, 'Only ADMIN can delete'],
    404,
    [409, 'The village still has related records (names, population, history...)'],
    429,
  )
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.villagesService.remove(id, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Post(':id/geocode')
  @ApiOperation({
    summary: 'Fill the coordinates from Nominatim (external geocoding)',
    description:
      'Roles: ADMIN, EDITOR. Tries "<English or Arabic name>, <governorate>", then the English name, then ' +
      'the Arabic name, and keeps the first match (limited to Palestine). Each provider request has a 3 s ' +
      'timeout and at most 2 retries (timeouts, network errors, 429, 5xx); requests are spaced 1.1 s apart. ' +
      'Results are cached in Redis (found: 7 days, not found: 1 day). The village goes back to PENDING ' +
      'and the geocoder cannot verify it. Audited with the place the provider matched. ' +
      'See docs/adr/external-geocoding-integration.md.',
  })
  @ApiParam(VILLAGE_ID)
  @ApiCreatedResponse({ type: GeocodedVillageDto, description: 'Coordinates found and saved; village is PENDING' })
  @ApiErrors(
    [400, 'Invalid id or overwrite value'],
    401,
    403,
    [404, 'Village not found, or no query form found a location (the message lists what was tried)'],
    [409, 'The village already has coordinates and overwrite is not true'],
    429,
    [503, 'Geocoding provider unavailable after the retries; nothing is changed'],
  )
  geocode(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GeocodeVillageQueryDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.geocode(id, query.overwrite, actorId);
  }

  @Public()
  @Get(':id/names')
  @ApiOperation({
    summary: 'List the alternative and historical names of a village',
    description: `${PUBLIC_READ} A village that is not public is 404 for visitors (not an empty list).`,
  })
  @ApiParam(VILLAGE_ID)
  @ApiOkResponse({ type: [VillageNameDto] })
  @ApiErrors(400, 401, [404, 'Village not found, or not public for this reader'], 429)
  listNames(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: ContentRequest,
  ) {
    return this.villagesService.listNames(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Post(':id/names')
  @ApiOperation({
    summary: 'Add an alternative or historical name',
    description:
      'Roles: ADMIN, EDITOR. Starts as PENDING. Names have no edit endpoint: to correct one, an ADMIN ' +
      'deletes it and a new one is added. Audited.',
  })
  @ApiParam(VILLAGE_ID)
  @ApiCreatedResponse({ type: VillageNameDto, description: 'Created with status PENDING' })
  @ApiErrors(
    400,
    401,
    403,
    [404, 'Village or source not found'],
    [409, 'The same name and type are already recorded for this village (case-insensitive)'],
    429,
  )
  addName(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateVillageNameDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.addName(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/names/:nameId/verify')
  @ApiOperation({ summary: 'Verify a village name', description: REVIEW_RULES })
  @ApiParam(VILLAGE_ID)
  @ApiParam(NAME_ID)
  @ApiOkResponse({ type: VillageNameDto, description: 'Now VERIFIED' })
  @ApiErrors(400, 401, REVIEW_403, [404, 'Name not found for this village'], REVIEW_409, 429)
  verifyName(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('nameId', ParseUUIDPipe) nameId: string,
    @Body() dto: VerifyVillageRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.reviewName(
      id,
      nameId,
      VerificationStatus.VERIFIED,
      actorId,
      dto,
    );
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/names/:nameId/reject')
  @ApiOperation({
    summary: 'Reject a village name',
    description: `A reason (note) is required. ${REVIEW_RULES}`,
  })
  @ApiParam(VILLAGE_ID)
  @ApiParam(NAME_ID)
  @ApiOkResponse({ type: VillageNameDto, description: 'Now REJECTED' })
  @ApiErrors(
    [400, 'Invalid body or missing reason (note)'],
    401,
    REVIEW_403,
    [404, 'Name not found for this village'],
    REVIEW_409,
    429,
  )
  rejectName(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('nameId', ParseUUIDPipe) nameId: string,
    @Body() dto: RejectVillageRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.reviewName(
      id,
      nameId,
      VerificationStatus.REJECTED,
      actorId,
      dto,
    );
  }

  @Roles(Role.ADMIN)
  @Delete(':id/names/:nameId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a village name', description: 'Role: ADMIN. Audited with the deleted values.' })
  @ApiParam(VILLAGE_ID)
  @ApiParam(NAME_ID)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiErrors(400, 401, [403, 'Only ADMIN can delete'], [404, 'Name not found for this village'], 429)
  removeName(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('nameId', ParseUUIDPipe) nameId: string,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.removeName(id, nameId, actorId);
  }
}

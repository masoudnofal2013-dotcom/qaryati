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

import { ActorId } from '../villages/actor-id.decorator';
import {
  RejectVillageRecordDto,
  VerifyVillageRecordDto,
} from '../villages/dto/review-content.dto';
import { CreateNearbyPlaceDto } from './dto/create-nearby-place.dto';
import { NearbyPlaceDto } from './dto/nearby-place-response.dto';
import { NearbyPlacesService } from './nearby-places.service';

// Access rules: GET -> public (visitors and contributors see VERIFIED only);
// POST, verify/reject -> EDITOR, ADMIN; DELETE -> ADMIN.
// Tested in nearby-places.permissions.spec.ts.

const REVIEW_RULES =
  'Roles: ADMIN, EDITOR. Only PENDING places can be reviewed (409). You cannot review a place you ' +
  'added (403, four-eyes rule checked from the audit log). If two editors review at the same time, ' +
  'only one succeeds (409). Send `expectedUpdatedAt` to refuse the review if the place changed after ' +
  'you loaded it (409). Audited.';

const REVIEW_403: [number, string] = [403, 'Role not allowed, or you added this place'];
const REVIEW_409: [number, string] = [
  409,
  'Not PENDING, reviewed concurrently, or changed since expectedUpdatedAt',
];
const PLACE_404: [number, string] = [404, 'Nearby place not found for this village'];

const VILLAGE_ID = { name: 'villageId', format: 'uuid', description: 'Village id' };
const NEARBY_ID = {
  name: 'nearbyId',
  format: 'uuid',
  description: 'Nearby place id. A place of another village is 404',
};

@ApiTags('Geography')
@ApiBearerAuth('JWT')
@Controller('villages/:villageId/nearby')
export class NearbyPlacesController {
  constructor(private readonly nearbyPlacesService: NearbyPlacesService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'List the places near a village',
    description:
      'Public (token optional). Sorted by distance (unknown distances last), then by Arabic name. ' +
      'Visitors and contributors only see VERIFIED places whose related village (if any) is public; ' +
      'a village that is not public is 404 for them (not an empty list). Editors and admins see everything.',
  })
  @ApiParam(VILLAGE_ID)
  @ApiOkResponse({ type: [NearbyPlaceDto] })
  @ApiErrors(400, 401, [404, 'Village not found, or not public for this reader'], 429)
  list(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Req() request: ContentRequest,
  ) {
    return this.nearbyPlacesService.list(
      villageId,
      !canReadUnverified(request.user),
    );
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Post()
  @ApiOperation({
    summary: 'Add a nearby place',
    description:
      'Roles: ADMIN, EDITOR. Send `relatedVillageId` for a village stored in the system, or `nameAr` for ' +
      'any other place. When `distanceKm` is omitted and both villages have coordinates, the distance is ' +
      'calculated (haversine). `type` defaults to VILLAGE. Starts as PENDING. Places have no edit ' +
      'endpoint: an ADMIN deletes a wrong one and a new one is added. Audited.',
  })
  @ApiParam(VILLAGE_ID)
  @ApiCreatedResponse({ type: NearbyPlaceDto, description: 'Created with status PENDING' })
  @ApiErrors(
    [400, 'Invalid body, a village nearby to itself, or nameAr missing without relatedVillageId'],
    401,
    403,
    [404, 'Village or related village not found'],
    [409, 'This related village is already listed as nearby'],
    429,
  )
  add(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Body() dto: CreateNearbyPlaceDto,
    @ActorId() actorId: string,
  ) {
    return this.nearbyPlacesService.add(villageId, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':nearbyId/verify')
  @ApiOperation({ summary: 'Verify a nearby place', description: REVIEW_RULES })
  @ApiParam(VILLAGE_ID)
  @ApiParam(NEARBY_ID)
  @ApiOkResponse({ type: NearbyPlaceDto, description: 'Now VERIFIED' })
  @ApiErrors(400, 401, REVIEW_403, PLACE_404, REVIEW_409, 429)
  verify(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Param('nearbyId', ParseUUIDPipe) nearbyId: string,
    @Body() dto: VerifyVillageRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.nearbyPlacesService.review(
      villageId,
      nearbyId,
      VerificationStatus.VERIFIED,
      actorId,
      dto,
    );
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':nearbyId/reject')
  @ApiOperation({
    summary: 'Reject a nearby place',
    description: `A reason (note) is required. ${REVIEW_RULES}`,
  })
  @ApiParam(VILLAGE_ID)
  @ApiParam(NEARBY_ID)
  @ApiOkResponse({ type: NearbyPlaceDto, description: 'Now REJECTED' })
  @ApiErrors([400, 'Invalid body or missing reason (note)'], 401, REVIEW_403, PLACE_404, REVIEW_409, 429)
  reject(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Param('nearbyId', ParseUUIDPipe) nearbyId: string,
    @Body() dto: RejectVillageRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.nearbyPlacesService.review(
      villageId,
      nearbyId,
      VerificationStatus.REJECTED,
      actorId,
      dto,
    );
  }

  @Roles(Role.ADMIN)
  @Delete(':nearbyId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a nearby place', description: 'Role: ADMIN. Audited with the deleted values.' })
  @ApiParam(VILLAGE_ID)
  @ApiParam(NEARBY_ID)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiErrors(400, 401, [403, 'Only ADMIN can delete'], PLACE_404, 429)
  remove(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Param('nearbyId', ParseUUIDPipe) nearbyId: string,
    @ActorId() actorId: string,
  ) {
    return this.nearbyPlacesService.remove(villageId, nearbyId, actorId);
  }
}

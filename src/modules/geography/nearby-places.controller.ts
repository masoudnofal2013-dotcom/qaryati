import { Req } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import {
  canReadUnverified,
  type ContentRequest,
} from '../../common/content-access';

import { Roles } from '../../common/decorators/roles.decorator';
import { Role, VerificationStatus } from '../../generated/prisma/client';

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
} from '@nestjs/common';
import { ActorId } from '../villages/actor-id.decorator';
import {
  RejectContentDto,
  VerifyContentDto,
} from '../villages/dto/review-content.dto';
import { CreateNearbyPlaceDto } from './dto/create-nearby-place.dto';
import { NearbyPlacesService } from './nearby-places.service';

// Access rules: GET -> public (visitors and contributors see VERIFIED only);
// POST, verify/reject -> EDITOR, ADMIN; DELETE -> ADMIN.
@Controller('villages/:villageId/nearby')
export class NearbyPlacesController {
  constructor(private readonly nearbyPlacesService: NearbyPlacesService) {}

  @Public()
  @Get()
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
  add(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Body() dto: CreateNearbyPlaceDto,
    @ActorId() actorId: string,
  ) {
    return this.nearbyPlacesService.add(villageId, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':nearbyId/verify')
  verify(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Param('nearbyId', ParseUUIDPipe) nearbyId: string,
    @Body() dto: VerifyContentDto,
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
  reject(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Param('nearbyId', ParseUUIDPipe) nearbyId: string,
    @Body() dto: RejectContentDto,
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
  remove(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Param('nearbyId', ParseUUIDPipe) nearbyId: string,
    @ActorId() actorId: string,
  ) {
    return this.nearbyPlacesService.remove(villageId, nearbyId, actorId);
  }
}

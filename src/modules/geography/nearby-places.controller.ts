import { Req } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import {
  canReadUnverified,
  type ContentRequest,
} from '../../common/content-access';

import { Roles } from '../../common/decorators/roles.decorator';
import { Role } from '../../generated/prisma/client';

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ActorId } from '../villages/actor-id.decorator';
import { CreateNearbyPlaceDto } from './dto/create-nearby-place.dto';
import { NearbyPlacesService } from './nearby-places.service';

// TODO: add role guards once auth is merged: POST/DELETE -> EDITOR, ADMIN; GET -> public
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

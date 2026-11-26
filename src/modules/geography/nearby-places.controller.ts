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

  @Get()
  list(@Param('villageId', ParseUUIDPipe) villageId: string) {
    return this.nearbyPlacesService.list(villageId);
  }

  @Post()
  add(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Body() dto: CreateNearbyPlaceDto,
    @ActorId() actorId: string,
  ) {
    return this.nearbyPlacesService.add(villageId, dto, actorId);
  }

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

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
  Query,
} from '@nestjs/common';
import { ActorId } from './actor-id.decorator';
import { CreateVillageNameDto } from './dto/create-village-name.dto';
import { CreateVillageDto } from './dto/create-village.dto';
import { GeocodeVillageQueryDto } from './dto/geocode-village.dto';
import { QueryVillagesDto } from './dto/query-villages.dto';
import { RejectContentDto, VerifyContentDto } from './dto/review-content.dto';
import { UpdateVillageDto } from './dto/update-village.dto';
import { VillagesService } from './villages.service';

// Access rules (enforced by the global JwtAuthGuard + RolesGuard):
//   GET (all)                                   -> public; visitors and contributors see VERIFIED only
//   POST / PATCH, names, geocode, verify/reject -> EDITOR, ADMIN
//   DELETE village or name                      -> ADMIN
@Controller('villages')
export class VillagesController {
  constructor(private readonly villagesService: VillagesService) {}

  @Public()
  @Get()
  findAll(@Query() query: QueryVillagesDto, @Req() request: ContentRequest) {
    return this.villagesService.findAll(
      query,
      !canReadUnverified(request.user),
    );
  }

  @Public()
  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: ContentRequest,
  ) {
    return this.villagesService.findOne(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Post()
  create(@Body() dto: CreateVillageDto, @ActorId() actorId: string) {
    return this.villagesService.create(dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVillageDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/verify')
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyContentDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.review(id, VerificationStatus.VERIFIED, actorId, dto);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectContentDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.review(id, VerificationStatus.REJECTED, actorId, dto);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.villagesService.remove(id, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Post(':id/geocode')
  geocode(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: GeocodeVillageQueryDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.geocode(id, query.overwrite, actorId);
  }

  @Public()
  @Get(':id/names')
  listNames(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: ContentRequest,
  ) {
    return this.villagesService.listNames(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Post(':id/names')
  addName(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateVillageNameDto,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.addName(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/names/:nameId/verify')
  verifyName(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('nameId', ParseUUIDPipe) nameId: string,
    @Body() dto: VerifyContentDto,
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
  rejectName(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('nameId', ParseUUIDPipe) nameId: string,
    @Body() dto: RejectContentDto,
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
  removeName(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('nameId', ParseUUIDPipe) nameId: string,
    @ActorId() actorId: string,
  ) {
    return this.villagesService.removeName(id, nameId, actorId);
  }
}

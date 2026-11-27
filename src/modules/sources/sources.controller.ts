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

import { Role, VerificationStatus } from '../../generated/prisma/client';

import { Roles } from '../../common/decorators/roles.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { ActorId } from '../../common/decorators/actor-id.decorator';

import {
  canReadUnverified,
  type ContentRequest,
} from '../../common/content-access';

import { CreateSourceDto } from './dto/create-source.dto';
import { QuerySourcesDto } from './dto/query-sources.dto';
import { UpdateSourceDto } from './dto/update-source.dto';

import { VerifySourceDto, RejectSourceDto } from './dto/review-source.dto';

import { SourcesService } from './sources.service';

@Controller('sources')
export class SourcesController {
  constructor(private readonly sourcesService: SourcesService) {}

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post()
  create(@Body() dto: CreateSourceDto, @ActorId() actorId: string) {
    return this.sourcesService.create(dto, actorId);
  }

  @Public()
  @Get()
  findAll(@Query() query: QuerySourcesDto, @Req() request: ContentRequest) {
    if (!canReadUnverified(request.user)) {
      query.status = VerificationStatus.VERIFIED;
    }

    return this.sourcesService.findAll(query);
  }

  @Public()
  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: ContentRequest,
  ) {
    return this.sourcesService.findOne(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSourceDto,
    @ActorId() actorId: string,
  ) {
    return this.sourcesService.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/verify')
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifySourceDto,
    @ActorId() actorId: string,
  ) {
    return this.sourcesService.verify(id, actorId, dto.note, dto.expectedUpdatedAt);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectSourceDto,
    @ActorId() actorId: string,
  ) {
    return this.sourcesService.reject(id, actorId, dto.note, dto.expectedUpdatedAt);
  }

  @Roles(Role.ADMIN)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.sourcesService.remove(id, actorId);
  }
}

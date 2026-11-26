import { Req } from '@nestjs/common';
import { Public } from '../../common/decorators/public.decorator';
import { canReadUnverified, type ContentRequest } from '../../common/content-access';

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
  Patch,
  Post,
  Query,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { CreateLandmarkDto } from './dto/create-landmark.dto';
import { LandmarkQueryDto } from './dto/landmark-query.dto';
import { UpdateLandmarkDto } from './dto/update-landmark.dto';
import { LandmarksService } from './landmarks.service';

/**
 *   GET    villages/:villageId/landmarks   public
 *   POST   villages/:villageId/landmarks   TODO(auth): ADMIN, EDITOR, CONTRIBUTOR
 *   GET    landmarks/:id                   public
 *   PATCH  landmarks/:id                   TODO(auth): ADMIN, EDITOR
 *   DELETE landmarks/:id                   TODO(auth): ADMIN
 * The /api/v1 prefix comes from setGlobalPrefix in main.ts.
 */
@Controller()
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
export class LandmarksController {
  constructor(private readonly service: LandmarksService) {}

  @Public()
  @Get('villages/:villageId/landmarks')
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: LandmarkQueryDto, @Req() request: ContentRequest) {
    return this.service.listForVillage(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('landmarks/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.service.getById(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/landmarks')
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateLandmarkDto) {
    return this.service.create(villageId, dto);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('landmarks/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateLandmarkDto) {
    return this.service.update(id, dto);
  }

  @Roles(Role.ADMIN)
  @Delete('landmarks/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}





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
import { CreateHeritageDto } from './dto/create-heritage.dto';
import { HeritageQueryDto } from './dto/heritage-query.dto';
import { UpdateHeritageDto } from './dto/update-heritage.dto';
import { HeritageService } from './heritage.service';

/**
 *   GET    villages/:villageId/heritage-items   public
 *   POST   villages/:villageId/heritage-items   TODO(auth): ADMIN, EDITOR, CONTRIBUTOR
 *   GET    heritage-items/:id                   public
 *   PATCH  heritage-items/:id                   TODO(auth): ADMIN, EDITOR
 *   DELETE heritage-items/:id                   TODO(auth): ADMIN
 * The /api/v1 prefix comes from setGlobalPrefix in main.ts.
 */
@Controller()
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
export class HeritageController {
  constructor(private readonly service: HeritageService) {}

  @Public()
  @Get('villages/:villageId/heritage-items')
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: HeritageQueryDto, @Req() request: ContentRequest) {
    return this.service.listForVillage(villageId, query, !canReadUnverified(request.user));
  }

  @Public()
  @Get('heritage-items/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.service.getById(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/heritage-items')
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateHeritageDto) {
    return this.service.create(villageId, dto);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('heritage-items/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateHeritageDto) {
    return this.service.update(id, dto);
  }

  @Roles(Role.ADMIN)
  @Delete('heritage-items/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}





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

  @Get('villages/:villageId/heritage-items')
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: HeritageQueryDto) {
    return this.service.listForVillage(villageId, query);
  }

  @Get('heritage-items/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getById(id);
  }

  @Post('villages/:villageId/heritage-items')
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateHeritageDto) {
    return this.service.create(villageId, dto);
  }

  @Patch('heritage-items/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateHeritageDto) {
    return this.service.update(id, dto);
  }

  @Delete('heritage-items/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}

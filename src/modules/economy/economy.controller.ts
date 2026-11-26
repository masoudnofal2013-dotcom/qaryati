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
import { CreateEconomyDto } from './dto/create-economy.dto';
import { EconomyQueryDto } from './dto/economy-query.dto';
import { UpdateEconomyDto } from './dto/update-economy.dto';
import { EconomyService } from './economy.service';

/**
 *   GET    villages/:villageId/economic-activities   public
 *   POST   villages/:villageId/economic-activities   TODO(auth): ADMIN, EDITOR, CONTRIBUTOR
 *   GET    economic-activities/:id                   public
 *   PATCH  economic-activities/:id                   TODO(auth): ADMIN, EDITOR
 *   DELETE economic-activities/:id                   TODO(auth): ADMIN
 * The /api/v1 prefix comes from setGlobalPrefix in main.ts.
 */
@Controller()
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
export class EconomyController {
  constructor(private readonly service: EconomyService) {}

  @Get('villages/:villageId/economic-activities')
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: EconomyQueryDto) {
    return this.service.listForVillage(villageId, query);
  }

  @Get('economic-activities/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getById(id);
  }

  @Post('villages/:villageId/economic-activities')
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateEconomyDto) {
    return this.service.create(villageId, dto);
  }

  @Patch('economic-activities/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEconomyDto) {
    return this.service.update(id, dto);
  }

  @Delete('economic-activities/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}

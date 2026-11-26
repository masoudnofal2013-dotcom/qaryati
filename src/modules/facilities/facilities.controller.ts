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
import { CreateFacilitiesDto } from './dto/create-facilities.dto';
import { FacilitiesQueryDto } from './dto/facilities-query.dto';
import { UpdateFacilitiesDto } from './dto/update-facilities.dto';
import { FacilitiesService } from './facilities.service';

/**
 *   GET    villages/:villageId/facilities   public
 *   POST   villages/:villageId/facilities   TODO(auth): ADMIN, EDITOR, CONTRIBUTOR
 *   GET    facilities/:id                   public
 *   PATCH  facilities/:id                   TODO(auth): ADMIN, EDITOR
 *   DELETE facilities/:id                   TODO(auth): ADMIN
 * The /api/v1 prefix comes from setGlobalPrefix in main.ts.
 */
@Controller()
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
export class FacilitiesController {
  constructor(private readonly service: FacilitiesService) {}

  @Get('villages/:villageId/facilities')
  list(@Param('villageId', ParseUUIDPipe) villageId: string, @Query() query: FacilitiesQueryDto) {
    return this.service.listForVillage(villageId, query);
  }

  @Get('facilities/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getById(id);
  }

  @Post('villages/:villageId/facilities')
  create(@Param('villageId', ParseUUIDPipe) villageId: string, @Body() dto: CreateFacilitiesDto) {
    return this.service.create(villageId, dto);
  }

  @Patch('facilities/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateFacilitiesDto) {
    return this.service.update(id, dto);
  }

  @Delete('facilities/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}

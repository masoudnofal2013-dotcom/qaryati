import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { ActorId } from '../../../common/decorators/actor-id.decorator';
import { RestoreVillageVersionDto } from './dto/restore-version.dto';
import { Roles } from '../../../common/decorators/roles.decorator';
import { ApiErrors } from '../../../common/swagger/api-error-responses';
import { Role } from '../../../generated/prisma/client';
import { CompareVersionsDto } from './dto/compare-versions.dto';
import { QueryVersionsDto } from './dto/query-versions.dto';
import {
  VillageVersionDetailDto,
  VillageVersionsPageDto,
  VillageVersionsComparisonDto,
  VillageVersionRestoreResultDto,
} from './dto/version-response.dto';
import { VillageVersionsService } from './village-versions.service';

@ApiTags('Village Versions')
@ApiBearerAuth('JWT')
@ApiParam({ name: 'id', format: 'uuid' })
@Roles(Role.ADMIN, Role.EDITOR)
@Controller('villages/:id/versions')
export class VillageVersionsController {
  constructor(private readonly versions: VillageVersionsService) {}

  @Get()
  @ApiOperation({ summary: 'List village version history' })
  @ApiOkResponse({ type: VillageVersionsPageDto, description: 'Paginated audit history, including incomplete snapshots' })
  @ApiErrors(400, 401, 403, 404, 429, 503)
  findAll(@Param('id', ParseUUIDPipe) id: string, @Query() query: QueryVersionsDto) {
    return this.versions.findAll(id, query);
  }

  // Static route must be registered before the dynamic versionId route.
  @Get('compare')
  @ApiOperation({ summary: 'Compare two complete village snapshots' })
  @ApiOkResponse({ type: VillageVersionsComparisonDto, description: 'Changed editable fields' })
  @ApiErrors(400, 401, 403, 404, 409, 429, 503)
  compare(@Param('id', ParseUUIDPipe) id: string, @Query() query: CompareVersionsDto) {
    return this.versions.compare(id, query.fromVersionId, query.toVersionId);
  }

  @Get(':versionId')
  @ApiParam({ name: 'versionId', format: 'uuid' })
  @ApiOperation({ summary: 'Get a village version snapshot' })
  @ApiOkResponse({ type: VillageVersionDetailDto, description: 'Version metadata and complete editable snapshot, or null if incomplete' })
  @ApiErrors(400, 401, 403, 404, 429, 503)
  findOne(@Param('id', ParseUUIDPipe) id: string, @Param('versionId', ParseUUIDPipe) versionId: string) {
    return this.versions.findOne(id, versionId);
  }
  @Roles(Role.ADMIN)
  @Post(':versionId/restore')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'versionId', format: 'uuid' })
  @ApiOperation({ summary: 'Restore a complete village snapshot', description: 'ADMIN only. Creates an audited edit in PENDING status. Requires the current updatedAt and a reason.' })
  @ApiOkResponse({ type: VillageVersionRestoreResultDto, description: 'Restored village and new audit version identifiers' })
  @ApiErrors(400, 401, 403, 404, 409, 422, 429, 503)
  restore(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('versionId', ParseUUIDPipe) versionId: string,
    @Body() dto: RestoreVillageVersionDto,
    @ActorId() actorId: string,
  ) {
    return this.versions.restore(id, versionId, dto, actorId);
  }
}

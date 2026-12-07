import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';

import { Role } from '../../generated/prisma/client';
import {
  canReadUnverified,
  type ContentRequest,
} from '../../common/content-access';
import { ActorId } from '../../common/decorators/actor-id.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrors } from '../../common/swagger/api-error-responses';

import { CreatePopulationRecordDto } from './dto/create-population-record.dto';
import {
  GovernoratePopulationDto,
  PopulationHistoryDto,
  PopulationRecordDto,
  PopulationRecordPublicDto,
} from './dto/population-response.dto';
import { QueryPopulationDto } from './dto/query-population.dto';
import {
  RejectPopulationRecordDto,
  VerifyPopulationRecordDto,
} from './dto/review-population-record.dto';
import { UpdatePopulationRecordDto } from './dto/update-population-record.dto';
import { PopulationService } from './population.service';
import { publicPopulationRecord } from './public-population';

// Access rules (enforced by the global JwtAuthGuard + RolesGuard, tested in
// population.permissions.spec.ts):
//   POST   villages/:villageId/population  -> ADMIN, EDITOR, CONTRIBUTOR
//   PATCH  population/:id                  -> ADMIN, EDITOR
//   PATCH  population/:id/verify|reject    -> ADMIN, EDITOR (never the author)
//   GET    (all)                           -> public; visitors and contributors see verified data only

const PUBLIC_READ =
  'Public. Visitors and contributors only see VERIFIED records whose source is VERIFIED and whose ' +
  'village is public; review fields (submittedById, reviewedById, reviewNote) are removed for them. ' +
  'Editors and admins see everything.';

const REVIEW_RULES =
  'Only PENDING records can be reviewed. You cannot review a record you submitted or edited (403). ' +
  'If two editors review at the same time, only one succeeds (409). Send `expectedUpdatedAt` to refuse ' +
  'the review if the record changed after you loaded it (409).';

const VILLAGE_PARAM = { name: 'villageId', format: 'uuid', description: 'Village id' };
const ID_PARAM = { name: 'id', format: 'uuid', description: 'Population record id' };

@ApiTags('Population')
@ApiBearerAuth('JWT')
@ApiExtraModels(PopulationRecordPublicDto)
@Controller()
export class PopulationController {
  constructor(private readonly populationService: PopulationService) {}

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post('villages/:villageId/population')
  @ApiOperation({
    summary: 'Submit a population record',
    description:
      'Roles: ADMIN, EDITOR, CONTRIBUTOR. Starts as PENDING. A different number for the same year from ' +
      'another source is stored next to it (never overwritten). Audited.',
  })
  @ApiParam(VILLAGE_PARAM)
  @ApiCreatedResponse({ type: PopulationRecordDto })
  @ApiErrors(
    400,
    401,
    403,
    [404, 'Village or source not found'],
    [409, 'An identical record (village, year, source, population) already exists'],
    [422, 'The cited source is REJECTED'],
    429,
  )
  create(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Body() dto: CreatePopulationRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.populationService.create(villageId, dto, actorId);
  }

  @Public()
  @Get('villages/:villageId/population')
  @ApiOperation({
    summary: 'Population history of a village',
    description: `${PUBLIC_READ} Grouped by year; a year whose records disagree has hasConflict = true. Visitors get 404 for a village that is not public.`,
  })
  @ApiParam(VILLAGE_PARAM)
  @ApiOkResponse({ type: PopulationHistoryDto })
  @ApiErrors(400, 401, [404, 'Village not found, or not public for this reader'], 429)
  async getHistory(
    @Param('villageId', ParseUUIDPipe) villageId: string,
    @Query() query: QueryPopulationDto,
    @Req() request: ContentRequest,
  ) {
    const verifiedOnly = !canReadUnverified(request.user);

    const result = await this.populationService.getHistory(
      villageId,
      query,
      verifiedOnly,
    );

    if (!verifiedOnly) {
      return result;
    }

    return {
      ...result,
      years: result.years.map((year) => ({
        ...year,
        records: year.records.map(publicPopulationRecord),
      })),
    };
  }

  // Declared before `population/:id` so "stats" is not treated as an id.
  @Public()
  @Get('population/stats/by-governorate')
  @ApiOperation({
    summary: 'Population per governorate (raw SQL report)',
    description:
      "Public data only. Uses each village's latest verified year. When verified sources disagree for that " +
      'year, the report gives a min/max range and counts the village in villagesWithConflict instead of ' +
      'silently picking one value.',
  })
  @ApiOkResponse({ type: [GovernoratePopulationDto] })
  @ApiErrors(401, 429)
  populationByGovernorate() {
    return this.populationService.populationByGovernorate();
  }

  @Public()
  @Get('population/:id')
  @ApiOperation({ summary: 'Get one population record', description: `${PUBLIC_READ} Otherwise 404.` })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({
    type: PopulationRecordDto,
    description: 'Visitors and contributors receive PopulationRecordPublicDto (without review fields)',
  })
  @ApiErrors(400, 401, 404, 429)
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: ContentRequest,
  ) {
    const verifiedOnly = !canReadUnverified(request.user);

    const record = await this.populationService.findOne(id, verifiedOnly);

    return verifiedOnly ? publicPopulationRecord(record) : record;
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('population/:id')
  @ApiOperation({
    summary: 'Edit a pending population record',
    description:
      'Roles: ADMIN, EDITOR. Only PENDING records can be edited; a reviewed record is corrected by ' +
      'submitting a new one. If the record is reviewed while you edit it, nothing is changed (409). ' +
      'After editing, you cannot review this record yourself. Audited.',
  })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: PopulationRecordDto })
  @ApiErrors(
    400,
    401,
    403,
    [404, 'Record or source not found'],
    [409, 'Record is not pending (or was reviewed during the edit), or duplicates an existing record'],
    [422, 'The cited source is REJECTED'],
    429,
  )
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePopulationRecordDto,
    @ActorId() actorId: string,
  ) {
    return this.populationService.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('population/:id/verify')
  @ApiOperation({ summary: 'Verify a population record', description: `Roles: ADMIN, EDITOR. ${REVIEW_RULES} Audited.` })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: PopulationRecordDto })
  @ApiErrors(
    400,
    401,
    [403, 'Role not allowed, or you submitted/edited this record'],
    404,
    [409, 'Not pending anymore, reviewed concurrently, or changed since expectedUpdatedAt'],
    429,
  )
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifyPopulationRecordDto,
    @ActorId() reviewerId: string,
  ) {
    return this.populationService.verify(id, reviewerId, dto.note, dto.expectedUpdatedAt);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch('population/:id/reject')
  @ApiOperation({
    summary: 'Reject a population record',
    description: `Roles: ADMIN, EDITOR. A reason (note) is required. ${REVIEW_RULES} Audited.`,
  })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: PopulationRecordDto })
  @ApiErrors(
    [400, 'Invalid body or missing reason (note)'],
    401,
    [403, 'Role not allowed, or you submitted/edited this record'],
    404,
    [409, 'Not pending anymore, reviewed concurrently, or changed since expectedUpdatedAt'],
    429,
  )
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectPopulationRecordDto,
    @ActorId() reviewerId: string,
  ) {
    return this.populationService.reject(id, reviewerId, dto.note, dto.expectedUpdatedAt);
  }
}

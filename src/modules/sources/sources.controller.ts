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
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';

import { Role, VerificationStatus } from '../../generated/prisma/client';

import { Roles } from '../../common/decorators/roles.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { ActorId } from '../../common/decorators/actor-id.decorator';
import { ApiErrors } from '../../common/swagger/api-error-responses';

import {
  canReadUnverified,
  type ContentRequest,
} from '../../common/content-access';

import { CreateSourceDto } from './dto/create-source.dto';
import { QuerySourcesDto } from './dto/query-sources.dto';
import { UpdateSourceDto } from './dto/update-source.dto';
import { VerifySourceDto, RejectSourceDto } from './dto/review-source.dto';
import { SourceResponseDto, SourcesPageDto } from './dto/source-response.dto';

import { SourcesService } from './sources.service';

const REVIEW_RULES =
  'Only PENDING sources can be reviewed. You cannot review a source you created or edited (403). ' +
  'If two editors review at the same time, only one succeeds (409). Send `expectedUpdatedAt` to refuse ' +
  'the review if the source changed after you loaded it (409).';

const ID_PARAM = { name: 'id', format: 'uuid', description: 'Source id' };

@ApiTags('Sources')
@ApiBearerAuth('JWT')
@Controller('sources')
export class SourcesController {
  constructor(private readonly sourcesService: SourcesService) {}

  @Roles(Role.ADMIN, Role.EDITOR, Role.CONTRIBUTOR)
  @Post()
  @ApiOperation({
    summary: 'Add a source',
    description: 'Roles: ADMIN, EDITOR, CONTRIBUTOR. New sources start as PENDING. Audited.',
  })
  @ApiCreatedResponse({ type: SourceResponseDto })
  @ApiErrors(400, 401, 403, 429)
  create(@Body() dto: CreateSourceDto, @ActorId() actorId: string) {
    return this.sourcesService.create(dto, actorId);
  }

  @Public()
  @Get()
  @ApiOperation({
    summary: 'List sources',
    description:
      'Public. Visitors and contributors only get VERIFIED sources (the `status` filter is ignored for them). ' +
      'Editors and admins can filter by any status.',
  })
  @ApiOkResponse({ type: SourcesPageDto })
  @ApiErrors(400, 401, 429)
  findAll(@Query() query: QuerySourcesDto, @Req() request: ContentRequest) {
    if (!canReadUnverified(request.user)) {
      query.status = VerificationStatus.VERIFIED;
    }

    return this.sourcesService.findAll(query);
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'Get one source', description: 'Public. 404 for visitors if the source is not VERIFIED.' })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: SourceResponseDto })
  @ApiErrors(400, 401, 404, 429)
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: ContentRequest,
  ) {
    return this.sourcesService.findOne(id, !canReadUnverified(request.user));
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id')
  @ApiOperation({
    summary: 'Edit a source',
    description:
      'Roles: ADMIN, EDITOR. Any edit sets the source back to PENDING, so every record that cites it ' +
      '(population, events, landmarks, heritage, economy, facilities) is hidden from visitors until the ' +
      'source is verified again. Audited.',
  })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: SourceResponseDto })
  @ApiErrors(400, 401, 403, 404, [409, 'Changed concurrently (serialization conflict), try again'], 429)
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSourceDto,
    @ActorId() actorId: string,
  ) {
    return this.sourcesService.update(id, dto, actorId);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/verify')
  @ApiOperation({ summary: 'Verify a source', description: `Roles: ADMIN, EDITOR. ${REVIEW_RULES} Audited.` })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: SourceResponseDto })
  @ApiErrors(
    400,
    401,
    [403, 'Role not allowed, or you created/edited this source'],
    404,
    [409, 'Not pending anymore, reviewed concurrently, or changed since expectedUpdatedAt'],
    429,
  )
  verify(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VerifySourceDto,
    @ActorId() actorId: string,
  ) {
    return this.sourcesService.verify(id, actorId, dto.note, dto.expectedUpdatedAt);
  }

  @Roles(Role.ADMIN, Role.EDITOR)
  @Patch(':id/reject')
  @ApiOperation({
    summary: 'Reject a source',
    description: `Roles: ADMIN, EDITOR. A reason (note) is required. ${REVIEW_RULES} Audited.`,
  })
  @ApiParam(ID_PARAM)
  @ApiOkResponse({ type: SourceResponseDto })
  @ApiErrors(
    [400, 'Invalid body or missing reason (note)'],
    401,
    [403, 'Role not allowed, or you created/edited this source'],
    404,
    [409, 'Not pending anymore, reviewed concurrently, or changed since expectedUpdatedAt'],
    429,
  )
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
  @ApiOperation({ summary: 'Delete a source', description: 'Role: ADMIN. Audited.' })
  @ApiParam(ID_PARAM)
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiErrors(400, 401, 403, 404, [409, 'The source is still cited by other records'], 429)
  remove(@Param('id', ParseUUIDPipe) id: string, @ActorId() actorId: string) {
    return this.sourcesService.remove(id, actorId);
  }
}

import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { Roles } from '../../common/decorators/roles.decorator';
import { ApiErrors } from '../../common/swagger/api-error-responses';
import { Role } from '../../generated/prisma/client';
import { ActorId } from './actor-id.decorator';
import { BULK_MAX_VILLAGES, BulkCreateVillagesDto } from './dto/bulk-create-villages.dto';
import { BulkCreatedVillagesDto } from './dto/bulk-village-response.dto';
import { VillageBulkService } from './village-bulk.service';

@ApiTags('Villages')
@ApiBearerAuth('JWT')
@Controller('villages')
export class VillageBulkController {
  constructor(private readonly bulkService: VillageBulkService) {}

  @Roles(Role.ADMIN, Role.EDITOR)
  @Post('bulk')
  @ApiOperation({
    summary: 'Create many villages in one request (all or nothing)',
    description:
      `Roles: ADMIN, EDITOR. 1 to ${BULK_MAX_VILLAGES} villages with the same rules as POST /villages. All start ` +
      'as PENDING and are audited one by one, in one transaction: if any row is invalid, nothing is created. ' +
      'A field error gives 400 with messages like `villages.3.nameAr ...`; a broken reference or coordinate ' +
      'pair gives 422 with `details: [{ index, field, message }]` for every bad row (index starts at 0). ' +
      'The body limit is 1 MB (413). See docs/adr/ADR-bulk-village-creation.md.',
  })
  @ApiCreatedResponse({ type: BulkCreatedVillagesDto })
  @ApiErrors(
    [400, 'Invalid body, unknown field, or not between 1 and 200 villages'],
    401,
    403,
    [413, 'Body larger than 1 MB'],
    [422, 'A referenced record is missing or rows are inconsistent; nothing was created'],
    429,
  )
  create(@Body() dto: BulkCreateVillagesDto, @ActorId() actorId: string) {
    return this.bulkService.createMany(dto.villages, actorId);
  }
}

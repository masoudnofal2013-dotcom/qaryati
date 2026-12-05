import { Controller, Get, Param, ParseUUIDPipe, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';

import { canReadUnverified, type ContentRequest } from '../../common/content-access';
import { Public } from '../../common/decorators/public.decorator';
import { ApiErrors } from '../../common/swagger/api-error-responses';
import { VillageProfileDto } from './dto/village-profile-response.dto';
import { VillageProfileService } from './village-profile.service';

@ApiTags('Villages')
@ApiBearerAuth('JWT')
@Controller('villages')
export class VillageProfileController {
  constructor(private readonly profileService: VillageProfileService) {}

  @Public()
  @Get(':id/profile')
  @ApiOperation({
    summary: 'Get the whole village page in one request',
    description:
      'Public (token optional). The village with its names and nearby places, plus population, historical ' +
      'events, landmarks, heritage items, economic activities and public facilities: at most 10 items per ' +
      'section with the total. Visitors and contributors only see public data, exactly as on the ' +
      'single-resource endpoints; editors and admins see every status. Use those endpoints for more pages. ' +
      'See docs/adr/ADR-village-profile-facade.md.',
  })
  @ApiParam({ name: 'id', format: 'uuid', description: 'Village id' })
  @ApiOkResponse({ type: VillageProfileDto })
  @ApiErrors(400, 401, [404, 'Village not found, or not public for this reader'], 429)
  getProfile(@Param('id', ParseUUIDPipe) id: string, @Req() request: ContentRequest) {
    return this.profileService.getProfile(id, !canReadUnverified(request.user));
  }
}

import { Controller, Get, Query, Req, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';

import { canReadUnverified, type ContentRequest } from '../../common/content-access';
import { Public } from '../../common/decorators/public.decorator';
import { ApiErrors } from '../../common/swagger/api-error-responses';
import { QueryVillageMapDto } from './dto/query-village-map.dto';
import { VillageFeatureCollectionDto } from './dto/village-map-response.dto';
import { VillageMapService } from './village-map.service';

export const GEOJSON_CONTENT_TYPE = 'application/geo+json; charset=utf-8';

/** Must be registered before VillagesController, otherwise `geojson` is read as a village id. */
@ApiTags('Villages')
@ApiBearerAuth('JWT')
@Controller('villages')
export class VillageMapController {
  constructor(private readonly mapService: VillageMapService) {}

  @Public()
  @Get('geojson')
  @ApiOperation({
    summary: 'All villages with coordinates as GeoJSON, for a map',
    description:
      'Public (token optional). A GeoJSON FeatureCollection of points ([longitude, latitude]) that map ' +
      'libraries such as Leaflet read directly. Visitors and contributors only get public villages; ' +
      'editors and admins get every status and can filter with `status`. The response is streamed in ' +
      'batches and has no pagination. See docs/adr/ADR-village-map-streaming.md.',
  })
  @ApiProduces('application/geo+json')
  @ApiOkResponse({ type: VillageFeatureCollectionDto })
  @ApiErrors(400, 401, 429)
  async geojson(@Query() query: QueryVillageMapDto, @Req() request: ContentRequest) {
    const stream = await this.mapService.openFeatureCollection(query, !canReadUnverified(request.user));
    return new StreamableFile(stream, { type: GEOJSON_CONTENT_TYPE });
  }
}

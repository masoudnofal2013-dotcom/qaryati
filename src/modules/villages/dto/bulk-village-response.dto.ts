import { ApiProperty } from '@nestjs/swagger';

import { VillageDto } from './village-response.dto';

export class BulkCreatedVillagesDto {
  @ApiProperty({ example: 2 })
  count!: number;

  @ApiProperty({ type: () => [VillageDto], description: 'Same order as in the request, all PENDING' })
  data!: VillageDto[];
}

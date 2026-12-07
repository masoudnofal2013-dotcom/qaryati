// PartialType from @nestjs/swagger keeps both the validation rules and the Swagger docs.
import { PartialType } from '@nestjs/swagger';
import { CreateVillageDto } from './create-village.dto';

/** Any edit sets the village back to PENDING; `status` cannot be sent (400). */
export class UpdateVillageDto extends PartialType(CreateVillageDto) {}

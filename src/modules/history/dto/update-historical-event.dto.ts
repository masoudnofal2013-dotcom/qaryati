// PartialType from @nestjs/swagger keeps both the validation rules and the Swagger docs.
import { PartialType } from '@nestjs/swagger';
import { CreateHistoricalEventDto } from './create-historical-event.dto';

/** Only PENDING events can be edited. Year/date consistency is re-checked on the final values. */
export class UpdateHistoricalEventDto extends PartialType(CreateHistoricalEventDto) {}

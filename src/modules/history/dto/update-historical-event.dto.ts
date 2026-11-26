import { PartialType } from '@nestjs/mapped-types';
import { CreateHistoricalEventDto } from './create-historical-event.dto';

export class UpdateHistoricalEventDto extends PartialType(CreateHistoricalEventDto) {}

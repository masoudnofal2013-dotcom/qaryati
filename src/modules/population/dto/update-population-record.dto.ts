// PartialType from @nestjs/swagger keeps both the validation rules and the Swagger docs.
import { PartialType } from '@nestjs/swagger';
import { CreatePopulationRecordDto } from './create-population-record.dto';

/** Only PENDING records can be edited; reviewed records are corrected with a new record. */
export class UpdatePopulationRecordDto extends PartialType(CreatePopulationRecordDto) {}

import { PartialType } from '@nestjs/mapped-types';
import { CreatePopulationRecordDto } from './create-population-record.dto';

export class UpdatePopulationRecordDto extends PartialType(CreatePopulationRecordDto) {}

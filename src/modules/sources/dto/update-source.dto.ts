// PartialType from @nestjs/swagger keeps both the validation rules and the Swagger docs.
import { PartialType } from '@nestjs/swagger';
import { CreateSourceDto } from './create-source.dto';

/** Any change sets the source back to PENDING (see docs/adr/review-workflow-for-conflicting-data.md). */
export class UpdateSourceDto extends PartialType(CreateSourceDto) {}

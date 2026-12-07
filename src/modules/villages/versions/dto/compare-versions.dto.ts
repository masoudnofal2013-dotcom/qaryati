import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class CompareVersionsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  fromVersionId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  toVersionId!: string;
}

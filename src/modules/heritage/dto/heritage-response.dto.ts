import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HeritageType, VerificationStatus } from '../../../generated/prisma/client';
import { PageMetaDto } from '../../../common/dto/api-docs.dto';

/** Response body of one heritage item (Swagger schema). */
export class HeritageItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  villageId!: string;

  @ApiProperty({ example: 'المسخّن' })
  name!: string;

  @ApiProperty({ enum: HeritageType, enumName: 'HeritageType', example: HeritageType.FOOD })
  type!: HeritageType;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Reference (Source) the information comes from' })
  sourceId!: string | null;

  @ApiProperty({ enum: VerificationStatus, enumName: 'VerificationStatus', example: VerificationStatus.PENDING })
  status!: VerificationStatus;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class HeritagePageDto {
  @ApiProperty({ type: [HeritageItemDto] })
  data!: HeritageItemDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}

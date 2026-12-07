import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EconomicType, VerificationStatus } from '../../../generated/prisma/client';
import { PageMetaDto } from '../../../common/dto/api-docs.dto';

/** Response body of one economic activity (Swagger schema). */
export class EconomyItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  villageId!: string;

  @ApiProperty({ example: 'زيت الزيتون' })
  name!: string;

  @ApiProperty({ enum: EconomicType, enumName: 'EconomicType', example: EconomicType.CROP })
  type!: EconomicType;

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

export class EconomyPageDto {
  @ApiProperty({ type: [EconomyItemDto] })
  data!: EconomyItemDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}

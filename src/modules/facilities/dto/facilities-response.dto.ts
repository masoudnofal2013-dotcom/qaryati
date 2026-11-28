import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FacilityType, VerificationStatus } from '../../../generated/prisma/client';
import { PageMetaDto } from '../../../common/dto/api-docs.dto';

/** Response body of one public facility (Swagger schema). */
export class FacilitiesItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  villageId!: string;

  @ApiProperty({ example: 'مدرسة القرية' })
  name!: string;

  @ApiProperty({ enum: FacilityType, enumName: 'FacilityType', example: FacilityType.SCHOOL })
  type!: FacilityType;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ example: 32.2211, nullable: true })
  latitude!: number | null;

  @ApiPropertyOptional({ example: 35.2544, nullable: true })
  longitude!: number | null;

  @ApiPropertyOptional({ format: 'uuid', nullable: true, description: 'Reference (Source) the information comes from' })
  sourceId!: string | null;

  @ApiProperty({ enum: VerificationStatus, enumName: 'VerificationStatus', example: VerificationStatus.PENDING })
  status!: VerificationStatus;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class FacilitiesPageDto {
  @ApiProperty({ type: [FacilitiesItemDto] })
  data!: FacilitiesItemDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}

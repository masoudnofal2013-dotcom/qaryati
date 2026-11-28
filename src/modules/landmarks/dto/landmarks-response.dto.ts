import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { LandmarkType, VerificationStatus } from '../../../generated/prisma/client';
import { PageMetaDto } from '../../../common/dto/api-docs.dto';

/** Response body of one landmark (Swagger schema). */
export class LandmarksItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  villageId!: string;

  @ApiProperty({ example: 'عين البلد' })
  name!: string;

  @ApiProperty({ enum: LandmarkType, enumName: 'LandmarkType', example: LandmarkType.SPRING })
  type!: LandmarkType;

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

export class LandmarksPageDto {
  @ApiProperty({ type: [LandmarksItemDto] })
  data!: LandmarksItemDto[];

  @ApiProperty({ type: PageMetaDto })
  meta!: PageMetaDto;
}

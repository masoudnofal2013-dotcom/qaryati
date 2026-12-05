import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { NotificationType } from '../../../generated/prisma/client';
import { PaginationMetaDto } from '../../../common/swagger/pagination-meta.dto';

// Documentation only: these classes describe what the notification endpoints return.

export class NotificationDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: NotificationType, enumName: 'NotificationType' })
  type!: NotificationType;

  @ApiProperty({ example: 'Landmark', description: 'Kind of record the notification is about' })
  entityType!: string;

  @ApiProperty({ format: 'uuid', description: 'The record; for a batch, the first one' })
  entityId!: string;

  @ApiPropertyOptional({ format: 'uuid', nullable: true })
  villageId!: string | null;

  @ApiProperty({ example: 1, description: 'Greater than 1 when one message covers a batch' })
  itemCount!: number;

  @ApiProperty({ example: 'Your landmark "عين البلد" was rejected' })
  message!: string;

  @ApiPropertyOptional({ nullable: true, description: 'The reviewer\'s reason, for rejections' })
  reason!: string | null;

  @ApiPropertyOptional({ format: 'date-time', nullable: true, description: 'null while unread' })
  readAt!: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class NotificationsPageDto {
  @ApiProperty({ type: () => [NotificationDto], description: 'Newest first' })
  data!: NotificationDto[];

  @ApiProperty({ type: () => PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class UnreadCountDto {
  @ApiProperty({ example: 3 })
  count!: number;
}

export class MarkedReadDto {
  @ApiProperty({ example: 3 })
  updated!: number;
}

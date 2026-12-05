import { Injectable, NotFoundException } from '@nestjs/common';

import { toPaginated } from '../../common/pagination-query.dto';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { QueryNotificationsDto } from './dto/query-notifications.dto';

/** What a user sees of a notification; delivery details stay inside. */
const PUBLIC_FIELDS = {
  id: true,
  type: true,
  entityType: true,
  entityId: true,
  villageId: true,
  itemCount: true,
  message: true,
  reason: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

/**
 * A user's own notifications. Every query is scoped by recipientId, so someone else's
 * notification is indistinguishable from one that does not exist.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(recipientId: string, query: QueryNotificationsDto) {
    const where: Prisma.NotificationWhereInput = {
      recipientId,
      ...(query.unreadOnly ? { readAt: null } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        select: PUBLIC_FIELDS,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.notification.count({ where }),
    ]);
    return toPaginated(rows, total, query.page, query.limit);
  }

  async unreadCount(recipientId: string) {
    return { count: await this.prisma.notification.count({ where: { recipientId, readAt: null } }) };
  }

  /** Marking an already read notification again keeps the first read time. */
  async markRead(recipientId: string, id: string) {
    await this.prisma.notification.updateMany({
      where: { id, recipientId, readAt: null },
      data: { readAt: new Date() },
    });
    const notification = await this.prisma.notification.findFirst({
      where: { id, recipientId },
      select: PUBLIC_FIELDS,
    });
    if (!notification) {
      throw this.notFound(id);
    }
    return notification;
  }

  async markAllRead(recipientId: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { recipientId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: count };
  }

  async remove(recipientId: string, id: string): Promise<void> {
    const { count } = await this.prisma.notification.deleteMany({ where: { id, recipientId } });
    if (count === 0) {
      throw this.notFound(id);
    }
  }

  private notFound(id: string) {
    return new NotFoundException(`Notification ${id} not found`);
  }
}

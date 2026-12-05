import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';

import { CHANGES_COMMITTED, Change, type ChangesCommittedEvent } from '../../common/events/committed-changes';
import { PrismaService } from '../../database/prisma.service';
import { NOTIFICATION_RULES, type NotificationRule } from './notification-rules';

export const MAX_DELIVERY_ATTEMPTS = 3;

/**
 * The observer of committed changes: asks every rule for notifications and stores them.
 *
 * Delivery runs after the response is on its way, so it adds nothing to the request that
 * made the change. Failures are retried; the unique (auditLogId, recipientId) pair makes a
 * retry safe. Events live in memory: see docs/adr/ADR-notifications-observer.md for what
 * is lost if the process is killed, and what would remove that gap.
 */
@Injectable()
export class NotificationDispatcher implements OnModuleDestroy {
  private readonly logger = new Logger(NotificationDispatcher.name);
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(NOTIFICATION_RULES) private readonly rules: NotificationRule[],
  ) {}

  @OnEvent(CHANGES_COMMITTED)
  onChangesCommitted(event: ChangesCommittedEvent): void {
    const delivery: Promise<void> = this.deliver(event.changes).finally(() =>
      this.inFlight.delete(delivery),
    );
    this.inFlight.add(delivery);
  }

  /** Resolves when every delivery started so far has finished. */
  async idle(): Promise<void> {
    while (this.inFlight.size > 0) {
      await Promise.all(this.inFlight);
    }
  }

  /** A normal shutdown waits for pending notifications before the database is closed. */
  onModuleDestroy() {
    return this.idle();
  }

  /** Never rejects: a notification problem must not become anybody else's error. */
  async deliver(changes: Change[]): Promise<void> {
    // Rules run one by one, so a broken rule does not hold back the others.
    for (const rule of this.rules) {
      await this.withRetry(changes, async () => {
        const drafts = await rule.draft(changes);
        if (drafts.length > 0) {
          await this.prisma.notification.createMany({ data: drafts, skipDuplicates: true });
        }
      });
    }
  }

  private async withRetry(changes: Change[], task: () => Promise<void>) {
    for (let attempt = 1; attempt <= MAX_DELIVERY_ATTEMPTS; attempt++) {
      try {
        return await task();
      } catch (error) {
        if (attempt === MAX_DELIVERY_ATTEMPTS) {
          this.logger.error(
            `Notifications lost after ${attempt} attempts (${(error as Error).name}); audit entries: ` +
              changes.slice(0, 5).map((c) => c.auditId).join(', '),
          );
          return;
        }
        await this.sleep(200 * 2 ** (attempt - 1));
      }
    }
  }

  protected sleep(ms: number) {
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
  }
}

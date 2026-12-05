import { Module } from '@nestjs/common';

import { DatabaseModule } from '../../database/database.module';
import { NotificationDispatcher } from './notification-dispatcher';
import {
  NOTIFICATION_RULES,
  NewSubmissionRule,
  NotificationRule,
  ReviewOutcomeRule,
} from './notification-rules';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

/** Depends on the database only: no content module knows that notifications exist. */
@Module({
  imports: [DatabaseModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationDispatcher,
    ReviewOutcomeRule,
    NewSubmissionRule,
    // A new kind of notification: write a rule and add it here.
    {
      provide: NOTIFICATION_RULES,
      useFactory: (...rules: NotificationRule[]) => rules,
      inject: [ReviewOutcomeRule, NewSubmissionRule],
    },
  ],
})
export class NotificationsModule {}

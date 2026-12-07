import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
  Optional,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  CHANGES_COMMITTED,
  Change,
  collectChanges,
} from '../common/events/committed-changes';
import { PrismaClient } from '../generated/prisma/client';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor(configService: ConfigService, @Optional() events?: EventEmitter2) {
    const connectionString =
      configService.getOrThrow<string>('DATABASE_URL');

    const adapter = new PrismaPg({ connectionString });

    super({ adapter });

    if (events) {
      this.publishChangesAfterCommit(events);
    }
  }

  /**
   * Wraps interactive transactions: the changes audited inside one are published as a single
   * event after it commits, and dropped if it rolls back. Services do not have to know who
   * listens, and a listener can never fail or slow down the write.
   */
  private publishChangesAfterCommit(events: EventEmitter2) {
    const transaction = this.$transaction.bind(this) as (
      input: unknown,
      options?: unknown,
    ) => Promise<unknown>;

    const publishing = async (input: unknown, options?: unknown) => {
      if (typeof input !== 'function') {
        return transaction(input, options);
      }
      const changes: Change[] = [];
      const result = await transaction(
        (tx: unknown) => collectChanges(changes, () => input(tx) as unknown),
        options,
      );
      if (changes.length > 0) {
        try {
          events.emit(CHANGES_COMMITTED, { changes });
        } catch (error) {
          this.logger.error(`Publishing committed changes failed: ${(error as Error).name}`);
        }
      }
      return result;
    };

    this.$transaction = publishing as unknown as this['$transaction'];
  }

  async onModuleInit() {
    await this.$connect();
    await this.$queryRaw`SELECT 1`;

    this.logger.log('PostgreSQL connected successfully');
  }

  async onModuleDestroy() {
    await this.$disconnect();

    this.logger.log('PostgreSQL disconnected');
  }
}
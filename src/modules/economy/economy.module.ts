import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuditModule } from '../audit/audit.module';
import { EconomyController } from './economy.controller';
import { EconomyRepository } from './economy.repository';
import { EconomyService } from './economy.service';

@Module({
  imports: [DatabaseModule, AuditModule],
  controllers: [EconomyController],
  providers: [EconomyService, EconomyRepository],
  exports: [EconomyService],
})
export class EconomyModule {}

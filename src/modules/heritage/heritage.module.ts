import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuditModule } from '../audit/audit.module';
import { HeritageController } from './heritage.controller';
import { HeritageRepository } from './heritage.repository';
import { HeritageService } from './heritage.service';

@Module({
  imports: [DatabaseModule, AuditModule],
  controllers: [HeritageController],
  providers: [HeritageService, HeritageRepository],
  exports: [HeritageService],
})
export class HeritageModule {}

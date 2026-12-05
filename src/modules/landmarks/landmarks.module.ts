import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { AuditModule } from '../audit/audit.module';
import { LandmarksController } from './landmarks.controller';
import { LandmarksRepository } from './landmarks.repository';
import { LandmarksService } from './landmarks.service';

@Module({
  imports: [DatabaseModule, AuditModule],
  controllers: [LandmarksController],
  providers: [LandmarksService, LandmarksRepository],
  exports: [LandmarksService],
})
export class LandmarksModule {}

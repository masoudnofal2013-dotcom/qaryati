import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { LandmarksController } from './landmarks.controller';
import { LandmarksRepository } from './landmarks.repository';
import { LandmarksService } from './landmarks.service';

@Module({
  imports: [DatabaseModule],
  controllers: [LandmarksController],
  providers: [LandmarksService, LandmarksRepository],
})
export class LandmarksModule {}
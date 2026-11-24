import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { HeritageController } from './heritage.controller';
import { HeritageRepository } from './heritage.repository';
import { HeritageService } from './heritage.service';

@Module({
  imports: [DatabaseModule],
  controllers: [HeritageController],
  providers: [HeritageService, HeritageRepository],
})
export class HeritageModule {}

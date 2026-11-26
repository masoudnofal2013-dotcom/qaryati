import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { GeographyModule } from '../geography/geography.module';
import { VillagesController } from './villages.controller';
import { VillagesService } from './villages.service';

@Module({
  imports: [DatabaseModule, GeographyModule],
  controllers: [VillagesController],
  providers: [VillagesService],
  exports: [VillagesService],
})
export class VillagesModule {}

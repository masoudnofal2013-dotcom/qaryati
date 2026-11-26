import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { PopulationController } from './population.controller';
import { PopulationService } from './population.service';

@Module({
  imports: [DatabaseModule],
  controllers: [PopulationController],
  providers: [PopulationService],
  exports: [PopulationService],
})
export class PopulationModule {}

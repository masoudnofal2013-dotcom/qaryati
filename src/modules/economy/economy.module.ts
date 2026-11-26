import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { EconomyController } from './economy.controller';
import { EconomyRepository } from './economy.repository';
import { EconomyService } from './economy.service';

@Module({
  imports: [DatabaseModule],
  controllers: [EconomyController],
  providers: [EconomyService, EconomyRepository],
})
export class EconomyModule {}

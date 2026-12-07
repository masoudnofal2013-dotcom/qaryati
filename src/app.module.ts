import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';

import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { AuditModule } from './modules/audit/audit.module';
import { VillagesModule } from './modules/villages/villages.module';
import { GeographyModule } from './modules/geography/geography.module';
import { SourcesModule } from './modules/sources/sources.module';
import { PopulationModule } from './modules/population/population.module';
import { HistoryModule } from './modules/history/history.module';
import { LandmarksModule } from './modules/landmarks/landmarks.module';
import { HeritageModule } from './modules/heritage/heritage.module';
import { EconomyModule } from './modules/economy/economy.module';
import { FacilitiesModule } from './modules/facilities/facilities.module';
import { DatabaseModule } from './database/database.module';
import { VillageProfileModule } from './modules/village-profile/village-profile.module';
import { NotificationsModule } from './modules/notifications/notifications.module';

import { ConfigModule } from '@nestjs/config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { validateEnv } from './config/env.validation';

import { RateLimitModule } from './common/rate-limit/rate-limit.module';
import { PublicCacheModule } from './common/public-cache/public-cache.module';

@Module({
  imports: [
    RateLimitModule,
    EventEmitterModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: process.env.NODE_ENV === 'test' ? '.env.test' : '.env',
      ignoreEnvFile: process.env.NODE_ENV === 'production',
      validate: validateEnv,
    }),
    AuthModule,
    UsersModule,
    AuditModule,
    VillagesModule,
    GeographyModule,
    SourcesModule,
    PopulationModule,
    HistoryModule,
    LandmarksModule,
    HeritageModule,
    EconomyModule,
    FacilitiesModule,
    VillageProfileModule,
    NotificationsModule,
    DatabaseModule,
    PublicCacheModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';

import { DatabaseModule } from '../../database/database.module';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

import { APP_GUARD } from '@nestjs/core';
import { RolesGuard } from '../../common/guards/roles.guard';

@Module({
  imports: [
    DatabaseModule,

    JwtModule.registerAsync({
      inject: [ConfigService],

      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),

        signOptions: {
          expiresIn: 900,
          algorithm: 'HS256',
        },

        verifyOptions: {
          algorithms: ['HS256'],
        },
      }),
    }),
  ],

  controllers: [AuthController],

 providers: [
  AuthService,
  JwtAuthGuard,
  RolesGuard,

  {
    provide: APP_GUARD,
    useExisting: JwtAuthGuard,
  },

  {
    provide: APP_GUARD,
    useExisting: RolesGuard,
  },
],

  exports: [AuthService, JwtAuthGuard, JwtModule],
})
export class AuthModule {}
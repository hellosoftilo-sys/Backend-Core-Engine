import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { HttpExceptionFilter } from './common/filters/index.js';
import { JwtAuthGuard, RolesGuard } from './common/guards/index.js';
import { TransformInterceptor } from './common/interceptors/index.js';
import { PrismaModule } from './database/prisma.module.js';
import { AiGatewayModule } from './modules/ai-gateway/ai-gateway.module.js';
import { AuditLogInterceptor } from './modules/audit-log/audit-log.interceptor.js';
import { AuditLogModule } from './modules/audit-log/audit-log.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { PermissionsGuard } from './modules/permissions/permissions.guard.js';
import { PermissionsModule } from './modules/permissions/permissions.module.js';
import { SystemHealthModule } from './modules/system-health/system-health.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [
        {
          ttl: 60_000,
          limit: 100,
        },
      ],
    }),
    PrismaModule,
    AuthModule,
    UsersModule,
    DashboardModule,
    AiGatewayModule,
    MediaModule,
    NotificationsModule,
    AuditLogModule,
    PermissionsModule,
    SystemHealthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PermissionsGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditLogInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
  ],
  exports: [
    PrismaModule,
    AuthModule,
    UsersModule,
    DashboardModule,
    AiGatewayModule,
    MediaModule,
    NotificationsModule,
    AuditLogModule,
    PermissionsModule,
    SystemHealthModule,
  ],
})
export class CoreModule {}

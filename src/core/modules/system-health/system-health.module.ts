import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from '../../database/prisma.module.js';
import { BackupService } from './services/backup.service.js';
import { SystemHealthService } from './services/system-health.service.js';
import { SystemHealthController } from './system-health.controller.js';

@Module({
  imports: [ScheduleModule.forRoot(), PrismaModule],
  controllers: [SystemHealthController],
  providers: [SystemHealthService, BackupService],
  exports: [SystemHealthService, BackupService],
})
export class SystemHealthModule {}

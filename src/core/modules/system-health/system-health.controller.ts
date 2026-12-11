import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  RequirePermissions,
  ResponseMessage,
} from '../../common/decorators/index.js';
import { RestoreBackupDto } from './dto/restore-backup.dto.js';
import { BackupService } from './services/backup.service.js';
import { SystemHealthService } from './services/system-health.service.js';

@Controller('system-health')
@RequirePermissions('system.manage')
export class SystemHealthController {
  constructor(
    private readonly systemHealthService: SystemHealthService,
    private readonly backupService: BackupService,
  ) {}

  @Get()
  @ResponseMessage('System health metrics fetched successfully')
  async getHealth() {
    return this.systemHealthService.getHealthMetrics();
  }

  @Get('backups')
  @ResponseMessage('Backups listed successfully')
  async listBackups() {
    return this.backupService.listBackups();
  }

  @Post('backups')
  @HttpCode(HttpStatus.CREATED)
  @ResponseMessage('Backup created successfully')
  async createBackup() {
    return this.backupService.createBackup('manual');
  }

  @Get('backups/:filename/download')
  async downloadBackup(
    @Param('filename') filename: string,
    @Res() res: Response,
  ): Promise<void> {
    const download = await this.backupService.getBackupStream(filename);

    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${download.filename}"`,
    );
    res.setHeader('Content-Length', String(download.sizeBytes));
    res.setHeader('Cache-Control', 'no-store');

    download.stream.on('error', () => {
      if (!res.headersSent) {
        res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
          success: false,
          message: 'Failed to stream backup archive',
        });
      } else {
        res.destroy();
      }
    });

    download.stream.pipe(res);
  }

  @Post('backups/restore')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Database restored from backup successfully')
  async restoreBackup(@Body() dto: RestoreBackupDto) {
    return this.backupService.restoreBackup(dto.filename);
  }
}

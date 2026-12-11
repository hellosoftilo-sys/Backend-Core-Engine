import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import { appConfig } from '../../../../config/app.config.js';
import { PrismaService } from '../../../database/prisma.service.js';

export interface SystemHealthMetrics {
  status: 'healthy' | 'degraded';
  timestamp: string;
  system: {
    platform: string;
    arch: string;
    nodeVersion: string;
    uptimeSeconds: number;
    osUptimeSeconds: number;
  };
  cpu: {
    cores: number;
    loadAverage: {
      '1m': number;
      '5m': number;
      '15m': number;
    };
  };
  memory: {
    totalBytes: number;
    freeBytes: number;
    usedBytes: number;
    usagePercent: number;
    process: {
      rssBytes: number;
      heapTotalBytes: number;
      heapUsedBytes: number;
      externalBytes: number;
    };
  };
  database: {
    status: 'up' | 'down';
    latencyMs: number;
    error?: string;
  };
  storage: {
    uploadsDir: string;
    exists: boolean;
    totalBytes: number;
    totalMb: number;
    fileCount: number;
  };
}

@Injectable()
export class SystemHealthService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  async getHealthMetrics(): Promise<SystemHealthMetrics> {
    const [database, storage] = await Promise.all([
      this.checkDatabaseLatency(),
      this.calculateUploadsUsage(),
    ]);

    const totalBytes = os.totalmem();
    const freeBytes = os.freemem();
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const usagePercent =
      totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(2)) : 0;

    const procMem = process.memoryUsage();
    const [load1m = 0, load5m = 0, load15m = 0] = os.loadavg();

    return {
      status: database.status === 'up' ? 'healthy' : 'degraded',
      timestamp: new Date().toISOString(),
      system: {
        platform: os.platform(),
        arch: os.arch(),
        nodeVersion: process.version,
        uptimeSeconds: Math.floor(process.uptime()),
        osUptimeSeconds: Math.floor(os.uptime()),
      },
      cpu: {
        cores: os.cpus().length,
        loadAverage: {
          '1m': Number(load1m.toFixed(2)),
          '5m': Number(load5m.toFixed(2)),
          '15m': Number(load15m.toFixed(2)),
        },
      },
      memory: {
        totalBytes,
        freeBytes,
        usedBytes,
        usagePercent,
        process: {
          rssBytes: procMem.rss,
          heapTotalBytes: procMem.heapTotal,
          heapUsedBytes: procMem.heapUsed,
          externalBytes: procMem.external,
        },
      },
      database,
      storage,
    };
  }

  async checkDatabaseLatency(): Promise<SystemHealthMetrics['database']> {
    const start = performance.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      const latencyMs = Number((performance.now() - start).toFixed(2));
      return {
        status: 'up',
        latencyMs,
      };
    } catch (error) {
      const latencyMs = Number((performance.now() - start).toFixed(2));
      return {
        status: 'down',
        latencyMs,
        error: error instanceof Error ? error.message : 'Database ping failed',
      };
    }
  }

  async calculateUploadsUsage(): Promise<SystemHealthMetrics['storage']> {
    const uploadDirConfig =
      this.config.storage.local.uploadDir.replace(/^[/\\]+|[/\\]+$/g, '') ||
      'uploads';
    const resolvedDir = path.resolve(process.cwd(), uploadDirConfig);

    try {
      const stat = await fs.stat(resolvedDir);
      if (!stat.isDirectory()) {
        return {
          uploadsDir: uploadDirConfig,
          exists: false,
          totalBytes: 0,
          totalMb: 0,
          fileCount: 0,
        };
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return {
          uploadsDir: uploadDirConfig,
          exists: false,
          totalBytes: 0,
          totalMb: 0,
          fileCount: 0,
        };
      }
      throw error;
    }

    const { totalBytes, fileCount } = await this.walkDirectory(resolvedDir);
    return {
      uploadsDir: uploadDirConfig,
      exists: true,
      totalBytes,
      totalMb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
      fileCount,
    };
  }

  private async walkDirectory(
    dirPath: string,
  ): Promise<{ totalBytes: number; fileCount: number }> {
    let totalBytes = 0;
    let fileCount = 0;

    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      // Skip symlinks to prevent directory traversal loops
      if (entry.isSymbolicLink()) {
        continue;
      }

      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        const sub = await this.walkDirectory(fullPath);
        totalBytes += sub.totalBytes;
        fileCount += sub.fileCount;
      } else if (entry.isFile()) {
        const stat = await fs.stat(fullPath);
        totalBytes += stat.size;
        fileCount += 1;
      }
    }

    return { totalBytes, fileCount };
  }
}

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../../../config/app.config.js';
import type { PrismaService } from '../../../database/prisma.service.js';
import { SystemHealthService } from './system-health.service.js';

describe('SystemHealthService', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  const createConfig = (uploadDir: string): AppConfig =>
    ({
      storage: {
        local: {
          uploadDir,
        },
      },
    }) as unknown as AppConfig;

  it('returns healthy metrics including OS, DB latency, and recursive uploads usage', async () => {
    const tempBase = await fs.mkdtemp(path.join(os.tmpdir(), 'sys-health-'));
    tempDirs.push(tempBase);

    const nestedDir = path.join(tempBase, 'avatars');
    await fs.mkdir(nestedDir, { recursive: true });
    await fs.writeFile(path.join(tempBase, 'a.txt'), '12345'); // 5 bytes
    await fs.writeFile(path.join(nestedDir, 'b.txt'), '1234567890'); // 10 bytes

    const relativeUploadDir = path.relative(process.cwd(), tempBase);

    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as unknown as PrismaService;

    const service = new SystemHealthService(
      prisma,
      createConfig(relativeUploadDir),
    );

    const metrics = await service.getHealthMetrics();

    expect(metrics.status).toBe('healthy');
    expect(metrics.database.status).toBe('up');
    expect(metrics.database.latencyMs).toBeGreaterThanOrEqual(0);
    expect(metrics.cpu.cores).toBeGreaterThan(0);
    expect(metrics.memory.totalBytes).toBeGreaterThan(0);
    expect(metrics.storage.exists).toBe(true);
    expect(metrics.storage.fileCount).toBe(2);
    expect(metrics.storage.totalBytes).toBe(15);
  });

  it('returns degraded status when database ping fails and handles missing uploads dir', async () => {
    const prisma = {
      $queryRaw: vi.fn().mockRejectedValue(new Error('Connection refused')),
    } as unknown as PrismaService;

    const service = new SystemHealthService(
      prisma,
      createConfig('non-existent-uploads-dir-xyz'),
    );

    const metrics = await service.getHealthMetrics();

    expect(metrics.status).toBe('degraded');
    expect(metrics.database.status).toBe('down');
    expect(metrics.database.error).toBe('Connection refused');
    expect(metrics.storage.exists).toBe(false);
    expect(metrics.storage.totalBytes).toBe(0);
    expect(metrics.storage.fileCount).toBe(0);
  });
});

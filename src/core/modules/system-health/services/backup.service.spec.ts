import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../database/prisma.service.js';
import { BackupService, type BackupSnapshot } from './backup.service.js';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

describe('BackupService', () => {
  let tempDir: string;
  let originalBackupDir: string | undefined;

  const createMockTx = () => ({
    customRole: {
      findMany: vi.fn().mockResolvedValue([{ id: 'role-1', name: 'Manager' }]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    permission: {
      findMany: vi.fn().mockResolvedValue([{ id: 'perm-1', key: 'system.manage' }]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([{ id: 'user-1', email: 'a@b.com' }]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    rolePermission: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    userPermission: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    auditLog: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'log-1', action: 'POST', oldData: null, newData: { ok: true } },
      ]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  });

  const createMockPrisma = (tx = createMockTx()) =>
    ({
      $transaction: vi.fn(
        async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
      ),
      __tx: tx,
    }) as unknown as PrismaService & { __tx: typeof tx };

  beforeEach(async () => {
    originalBackupDir = process.env.BACKUP_DIR;
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'backup-svc-'));
    process.env.BACKUP_DIR = tempDir;
  });

  afterEach(async () => {
    if (originalBackupDir === undefined) {
      delete process.env.BACKUP_DIR;
    } else {
      process.env.BACKUP_DIR = originalBackupDir;
    }
    await fs.rm(tempDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('creates a gzipped JSON snapshot and lists it', async () => {
    const prisma = createMockPrisma();
    const service = new BackupService(prisma);

    const meta = await service.createBackup('manual');

    expect(meta.filename).toMatch(/^backup-manual-.*\.json\.gz$/);
    expect(meta.trigger).toBe('manual');
    expect(meta.recordCounts).toEqual({
      customRoles: 1,
      permissions: 1,
      users: 1,
      rolePermissions: 0,
      userPermissions: 0,
      auditLogs: 1,
    });

    const compressed = await fs.readFile(path.join(tempDir, meta.filename));
    const parsed = JSON.parse(
      (await gunzipAsync(compressed)).toString('utf8'),
    ) as BackupSnapshot;
    expect(parsed.version).toBe(1);
    expect(parsed.tables.users).toHaveLength(1);

    const list = await service.listBackups();
    expect(list).toHaveLength(1);
    expect(list[0].filename).toBe(meta.filename);
  });

  it('restores a valid snapshot inside a transaction', async () => {
    const prisma = createMockPrisma();
    const service = new BackupService(prisma);

    const meta = await service.createBackup('manual');
    const result = await service.restoreBackup(meta.filename);

    expect(result.filename).toBe(meta.filename);
    expect(result.recordCounts.users).toBe(1);
    expect(prisma.__tx.auditLog.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.__tx.customRole.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.__tx.customRole.createMany).toHaveBeenCalledTimes(1);
    expect(prisma.__tx.auditLog.createMany).toHaveBeenCalledTimes(1);
  });

  it('rejects path traversal and missing backup files', async () => {
    const prisma = createMockPrisma();
    const service = new BackupService(prisma);

    await expect(service.getBackupStream('../evil.json.gz')).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.restoreBackup('backup-manual-missing.json.gz'),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects corrupt or invalid snapshot archives during restore', async () => {
    const prisma = createMockPrisma();
    const service = new BackupService(prisma);

    const corruptName = 'backup-manual-corrupt.json.gz';
    await fs.writeFile(
      path.join(tempDir, corruptName),
      await gzipAsync(Buffer.from(JSON.stringify({ version: 99 }))),
    );

    await expect(service.restoreBackup(corruptName)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('deletes backups older than 7 days during retention cleanup', async () => {
    const prisma = createMockPrisma();
    const service = new BackupService(prisma);

    const oldFile = path.join(tempDir, 'backup-scheduled-old.json.gz');
    const freshFile = path.join(tempDir, 'backup-scheduled-fresh.json.gz');
    await fs.writeFile(oldFile, 'old');
    await fs.writeFile(freshFile, 'fresh');

    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await fs.utimes(oldFile, eightDaysAgo, eightDaysAgo);

    const { deletedFiles } = await service.enforceRetentionPolicy(7);

    expect(deletedFiles).toEqual(['backup-scheduled-old.json.gz']);
    const remaining = await fs.readdir(tempDir);
    expect(remaining).toEqual(['backup-scheduled-fresh.json.gz']);
  });
});

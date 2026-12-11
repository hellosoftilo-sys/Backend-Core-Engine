import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../../../generated/prisma/client.js';
import type { PrismaService } from '../../../database/prisma.service.js';
import * as prismaDmmfOrderUtil from '../utils/prisma-dmmf-order.util.js';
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
      findMany: vi
        .fn()
        .mockResolvedValue([{ id: 'perm-1', key: 'system.manage' }]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    user: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'user-1',
          email: 'a@b.com',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
        },
      ]),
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
        {
          id: 'log-1',
          action: 'POST',
          oldData: null,
          newData: { ok: true },
          createdAt: new Date('2026-01-02T00:00:00.000Z'),
        },
      ]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    notification: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'notif-1', userId: 'user-1', title: 'Hi', metadata: null },
      ]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    pushSubscription: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    emailTemplate: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    mailConfig: {
      findMany: vi.fn().mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  });

  const createMockPrisma = <T extends Record<string, unknown>>(tx: T) =>
    ({
      ...tx,
      $transaction: vi.fn(
        async (fn: (client: T) => Promise<unknown>) => fn(tx),
      ),
      __tx: tx,
    }) as unknown as PrismaService & { __tx: T };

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

  it('creates a dynamic gzipped JSON snapshot with modelOrder and lists it', async () => {
    const prisma = createMockPrisma(createMockTx());
    const service = new BackupService(prisma);

    const meta = await service.createBackup('manual');

    expect(meta.filename).toMatch(/^backup-manual-.*\.json\.gz$/);
    expect(meta.trigger).toBe('manual');
    expect(meta.recordCounts).toEqual({
      customRole: 1,
      permission: 1,
      emailTemplate: 0,
      mailConfig: 0,
      user: 1,
      rolePermission: 0,
      userPermission: 0,
      auditLog: 1,
      notification: 1,
      pushSubscription: 0,
    });

    const compressed = await fs.readFile(path.join(tempDir, meta.filename));
    const parsed = JSON.parse(
      (await gunzipAsync(compressed)).toString('utf8'),
    ) as BackupSnapshot;
    expect(parsed.version).toBe(1);
    expect(parsed.modelOrder).toBeDefined();
    expect(parsed.modelOrder!.indexOf('customRole')).toBeLessThan(
      parsed.modelOrder!.indexOf('user'),
    );
    expect(parsed.modelOrder!.indexOf('user')).toBeLessThan(
      parsed.modelOrder!.indexOf('auditLog'),
    );
    expect(parsed.tables.user).toHaveLength(1);
    expect(parsed.tables.notification).toHaveLength(1);

    const list = await service.listBackups();
    expect(list).toHaveLength(1);
    expect(list[0].filename).toBe(meta.filename);
  });

  it('restores a valid snapshot in FK-safe order and converts DateTime and Json null fields', async () => {
    const tx = createMockTx();
    const callOrder: string[] = [];

    for (const [key, delegate] of Object.entries(tx)) {
      const origDelete = delegate.deleteMany;
      delegate.deleteMany = vi.fn(async () => {
        callOrder.push(`delete:${key}`);
        return origDelete();
      });
      const origCreate = delegate.createMany;
      delegate.createMany = vi.fn(async (args?: unknown) => {
        callOrder.push(`create:${key}`);
        return origCreate(args as never);
      });
    }

    const prisma = createMockPrisma(tx);
    const service = new BackupService(prisma);

    const meta = await service.createBackup('manual');
    const result = await service.restoreBackup(meta.filename);

    expect(result.filename).toBe(meta.filename);
    expect(result.recordCounts.user).toBe(1);
    expect(result.recordCounts.notification).toBe(1);

    // Children deleted before parents
    expect(callOrder.indexOf('delete:auditLog')).toBeLessThan(
      callOrder.indexOf('delete:user'),
    );
    expect(callOrder.indexOf('delete:user')).toBeLessThan(
      callOrder.indexOf('delete:customRole'),
    );

    // Parents created before children
    expect(callOrder.indexOf('create:customRole')).toBeLessThan(
      callOrder.indexOf('create:user'),
    );
    expect(callOrder.indexOf('create:user')).toBeLessThan(
      callOrder.indexOf('create:auditLog'),
    );

    // DateTime strings converted back to Date instances
    const userCreateArg = tx.user.createMany.mock.calls[0][0] as {
      data: Array<{ createdAt: unknown }>;
    };
    expect(userCreateArg.data[0].createdAt).toBeInstanceOf(Date);

    // Json null converted to Prisma.DbNull
    const auditCreateArg = tx.auditLog.createMany.mock.calls[0][0] as {
      data: Array<{ oldData: unknown; newData: unknown }>;
    };
    expect(auditCreateArg.data[0].oldData).toBe(Prisma.DbNull);
    expect(auditCreateArg.data[0].newData).toEqual({ ok: true });
  });

  it('gracefully skips unknown or legacy table keys during restore', async () => {
    const prisma = createMockPrisma(createMockTx());
    const service = new BackupService(prisma);

    const legacyFilename = 'backup-manual-legacy.json.gz';
    const snapshot: BackupSnapshot = {
      version: 1,
      createdAt: new Date().toISOString(),
      trigger: 'manual',
      tables: {
        customRole: [{ id: 'role-1', name: 'Manager' }],
        removedLegacyTable: [{ id: 'old-1' }],
      },
    };
    await fs.writeFile(
      path.join(tempDir, legacyFilename),
      await gzipAsync(Buffer.from(JSON.stringify(snapshot))),
    );

    const result = await service.restoreBackup(legacyFilename);

    expect(result.recordCounts).toEqual({ customRole: 1 });
    expect(prisma.__tx.customRole.deleteMany).toHaveBeenCalledTimes(1);
    expect(prisma.__tx.customRole.createMany).toHaveBeenCalledTimes(1);
    // Tables not in the snapshot are not wiped
    expect(prisma.__tx.user.deleteMany).not.toHaveBeenCalled();
  });

  it('supports simulated custom models and two-pass self-referential restore', async () => {
    const callOrder: string[] = [];
    const customTx = {
      category: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'cat-child', name: 'Laptops', parentId: 'cat-root' },
          { id: 'cat-root', name: 'Electronics', parentId: null },
        ]),
        deleteMany: vi.fn(async () => {
          callOrder.push('delete:category');
          return { count: 2 };
        }),
        createMany: vi.fn(async () => {
          callOrder.push('create:category');
          return { count: 2 };
        }),
        update: vi.fn(async () => {
          callOrder.push('update:category');
          return {};
        }),
      },
      customer: {
        findMany: vi.fn().mockResolvedValue([{ id: 'cust-1', name: 'Acme' }]),
        deleteMany: vi.fn(async () => {
          callOrder.push('delete:customer');
          return { count: 1 };
        }),
        createMany: vi.fn(async () => {
          callOrder.push('create:customer');
          return { count: 1 };
        }),
      },
      invoice: {
        findMany: vi
          .fn()
          .mockResolvedValue([
            { id: 'inv-1', customerId: 'cust-1', issuedAt: '2026-02-01T00:00:00.000Z' },
          ]),
        deleteMany: vi.fn(async () => {
          callOrder.push('delete:invoice');
          return { count: 1 };
        }),
        createMany: vi.fn(async () => {
          callOrder.push('create:invoice');
          return { count: 1 };
        }),
      },
      invoiceItem: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: 'item-1', invoiceId: 'inv-1', qty: 2 }]),
        deleteMany: vi.fn(async () => {
          callOrder.push('delete:invoiceItem');
          return { count: 1 };
        }),
        createMany: vi.fn(async () => {
          callOrder.push('create:invoiceItem');
          return { count: 1 };
        }),
      },
    };

    vi.spyOn(prismaDmmfOrderUtil, 'buildPrismaDependencyPlan').mockReturnValue({
      models: [
        {
          modelName: 'Category',
          delegateKey: 'category',
          dateTimeFields: [],
          jsonFields: [],
          selfReferenceFields: ['parentId'],
          primaryKeyFields: ['id'],
        },
        {
          modelName: 'Customer',
          delegateKey: 'customer',
          dateTimeFields: [],
          jsonFields: [],
          selfReferenceFields: [],
          primaryKeyFields: ['id'],
        },
        {
          modelName: 'Invoice',
          delegateKey: 'invoice',
          dateTimeFields: ['issuedAt'],
          jsonFields: [],
          selfReferenceFields: [],
          primaryKeyFields: ['id'],
        },
        {
          modelName: 'InvoiceItem',
          delegateKey: 'invoiceItem',
          dateTimeFields: [],
          jsonFields: [],
          selfReferenceFields: [],
          primaryKeyFields: ['id'],
        },
      ],
      insertOrder: ['category', 'customer', 'invoice', 'invoiceItem'],
      deleteOrder: ['invoiceItem', 'invoice', 'customer', 'category'],
      byDelegateKey: {
        category: {
          modelName: 'Category',
          delegateKey: 'category',
          dateTimeFields: [],
          jsonFields: [],
          selfReferenceFields: ['parentId'],
          primaryKeyFields: ['id'],
        },
        customer: {
          modelName: 'Customer',
          delegateKey: 'customer',
          dateTimeFields: [],
          jsonFields: [],
          selfReferenceFields: [],
          primaryKeyFields: ['id'],
        },
        invoice: {
          modelName: 'Invoice',
          delegateKey: 'invoice',
          dateTimeFields: ['issuedAt'],
          jsonFields: [],
          selfReferenceFields: [],
          primaryKeyFields: ['id'],
        },
        invoiceItem: {
          modelName: 'InvoiceItem',
          delegateKey: 'invoiceItem',
          dateTimeFields: [],
          jsonFields: [],
          selfReferenceFields: [],
          primaryKeyFields: ['id'],
        },
      },
    });

    const prisma = createMockPrisma(customTx);
    const service = new BackupService(prisma);

    const meta = await service.createBackup('manual');
    expect(meta.recordCounts).toEqual({
      category: 2,
      customer: 1,
      invoice: 1,
      invoiceItem: 1,
    });

    await service.restoreBackup(meta.filename);

    expect(callOrder).toEqual([
      'delete:invoiceItem',
      'delete:invoice',
      'delete:customer',
      'delete:category',
      'create:category',
      'update:category',
      'create:customer',
      'create:invoice',
      'create:invoiceItem',
    ]);

    // First pass inserts self-FK as null, second pass updates parentId
    const categoryCreateArg = customTx.category.createMany.mock.calls[0][0] as {
      data: Array<{ id: string; parentId: string | null }>;
    };
    expect(categoryCreateArg.data[0].parentId).toBeNull();
    expect(customTx.category.update).toHaveBeenCalledWith({
      where: { id: 'cat-child' },
      data: { parentId: 'cat-root' },
    });
  });

  it('rejects path traversal and missing backup files', async () => {
    const prisma = createMockPrisma(createMockTx());
    const service = new BackupService(prisma);

    await expect(service.getBackupStream('../evil.json.gz')).rejects.toThrow(
      BadRequestException,
    );
    await expect(
      service.restoreBackup('backup-manual-missing.json.gz'),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects corrupt or invalid snapshot archives during restore', async () => {
    const prisma = createMockPrisma(createMockTx());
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
    const prisma = createMockPrisma(createMockTx());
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

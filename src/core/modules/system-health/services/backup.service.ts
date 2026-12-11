import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { createReadStream, type ReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { BACKUP_FILENAME_PATTERN } from '../dto/restore-backup.dto.js';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

const RETENTION_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type BackupTrigger = 'manual' | 'scheduled';

export interface BackupRecordCounts {
  customRoles: number;
  permissions: number;
  users: number;
  rolePermissions: number;
  userPermissions: number;
  auditLogs: number;
}

export interface BackupSnapshot {
  version: 1;
  createdAt: string;
  trigger: BackupTrigger;
  tables: {
    customRoles: Prisma.CustomRoleCreateManyInput[];
    permissions: Prisma.PermissionCreateManyInput[];
    users: Prisma.UserCreateManyInput[];
    rolePermissions: Prisma.RolePermissionCreateManyInput[];
    userPermissions: Prisma.UserPermissionCreateManyInput[];
    auditLogs: Array<
      Omit<Prisma.AuditLogCreateManyInput, 'oldData' | 'newData'> & {
        oldData?: Prisma.InputJsonValue | null;
        newData?: Prisma.InputJsonValue | null;
      }
    >;
  };
}

export interface BackupMetadata {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  trigger: BackupTrigger;
  recordCounts: BackupRecordCounts;
}

export interface BackupListItem {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export interface BackupDownload {
  filename: string;
  sizeBytes: number;
  stream: ReadStream;
}

export interface RestoreResult {
  filename: string;
  restoredAt: string;
  recordCounts: BackupRecordCounts;
}

@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name);
  private readonly backupDir: string;
  private isOperationInProgress = false;

  constructor(private readonly prisma: PrismaService) {
    const configuredDir = process.env.BACKUP_DIR?.trim() || 'backups';
    this.backupDir = path.resolve(process.cwd(), configuredDir);
  }

  getBackupDirectory(): string {
    return this.backupDir;
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM, { name: 'daily-database-backup' })
  async handleScheduledBackup(): Promise<void> {
    if (this.isOperationInProgress) {
      this.logger.warn(
        'Skipping scheduled 3:00 AM backup because another backup/restore operation is in progress',
      );
      return;
    }

    try {
      const metadata = await this.createBackup('scheduled');
      this.logger.log(
        `Scheduled backup completed: ${metadata.filename} (${metadata.sizeBytes} bytes)`,
      );
    } catch (error) {
      this.logger.error(
        'Scheduled 3:00 AM backup failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  async createBackup(
    trigger: BackupTrigger = 'manual',
  ): Promise<BackupMetadata> {
    this.acquireLock();
    try {
      await fs.mkdir(this.backupDir, { recursive: true });

      const createdAt = new Date().toISOString();
      const safeTimestamp = createdAt.replace(/[:.]/g, '-');
      const filename = `backup-${trigger}-${safeTimestamp}.json.gz`;
      const targetPath = this.resolveSafePath(filename);
      const tempPath = `${targetPath}.tmp`;

      const tables = await this.prisma.$transaction(async (tx) => {
        const [
          customRoles,
          permissions,
          users,
          rolePermissions,
          userPermissions,
          auditLogs,
        ] = await Promise.all([
          tx.customRole.findMany(),
          tx.permission.findMany(),
          tx.user.findMany(),
          tx.rolePermission.findMany(),
          tx.userPermission.findMany(),
          tx.auditLog.findMany(),
        ]);

        return {
          customRoles,
          permissions,
          users,
          rolePermissions,
          userPermissions,
          auditLogs,
        };
      });

      const snapshot: BackupSnapshot = {
        version: 1,
        createdAt,
        trigger,
        tables: tables as BackupSnapshot['tables'],
      };

      const compressed = await gzipAsync(
        Buffer.from(JSON.stringify(snapshot), 'utf8'),
      );

      await fs.writeFile(tempPath, compressed);
      await fs.rename(tempPath, targetPath);

      const stat = await fs.stat(targetPath);

      await this.enforceRetentionPolicy();

      const recordCounts: BackupRecordCounts = {
        customRoles: tables.customRoles.length,
        permissions: tables.permissions.length,
        users: tables.users.length,
        rolePermissions: tables.rolePermissions.length,
        userPermissions: tables.userPermissions.length,
        auditLogs: tables.auditLogs.length,
      };

      this.logger.log(
        `Created ${trigger} backup ${filename} (${stat.size} bytes)`,
      );

      return {
        filename,
        sizeBytes: stat.size,
        createdAt,
        trigger,
        recordCounts,
      };
    } finally {
      this.releaseLock();
    }
  }

  async listBackups(): Promise<BackupListItem[]> {
    try {
      const entries = await fs.readdir(this.backupDir, { withFileTypes: true });
      const items: BackupListItem[] = [];

      for (const entry of entries) {
        if (!entry.isFile() || !BACKUP_FILENAME_PATTERN.test(entry.name)) {
          continue;
        }
        const filePath = this.resolveSafePath(entry.name);
        const stat = await fs.stat(filePath);
        items.push({
          filename: entry.name,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
        });
      }

      return items.sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  async getBackupStream(filename: string): Promise<BackupDownload> {
    const filePath = await this.assertExistingBackupFile(filename);
    const stat = await fs.stat(filePath);
    return {
      filename,
      sizeBytes: stat.size,
      stream: createReadStream(filePath),
    };
  }

  async restoreBackup(filename: string): Promise<RestoreResult> {
    this.acquireLock();
    try {
      const filePath = await this.assertExistingBackupFile(filename);
      const compressed = await fs.readFile(filePath);

      let snapshot: BackupSnapshot;
      try {
        const decompressed = await gunzipAsync(compressed);
        snapshot = JSON.parse(decompressed.toString('utf8')) as BackupSnapshot;
      } catch {
        throw new BadRequestException(
          'Backup archive is corrupt or not a valid gzipped JSON snapshot',
        );
      }

      this.validateSnapshotStructure(snapshot);

      const { tables } = snapshot;

      await this.prisma.$transaction(async (tx) => {
        // Delete in reverse foreign-key dependency order
        await tx.auditLog.deleteMany();
        await tx.userPermission.deleteMany();
        await tx.rolePermission.deleteMany();
        await tx.user.deleteMany();
        await tx.permission.deleteMany();
        await tx.customRole.deleteMany();

        // Restore in foreign-key dependency order
        if (tables.customRoles.length > 0) {
          await tx.customRole.createMany({ data: tables.customRoles });
        }
        if (tables.permissions.length > 0) {
          await tx.permission.createMany({ data: tables.permissions });
        }
        if (tables.users.length > 0) {
          await tx.user.createMany({ data: tables.users });
        }
        if (tables.rolePermissions.length > 0) {
          await tx.rolePermission.createMany({ data: tables.rolePermissions });
        }
        if (tables.userPermissions.length > 0) {
          await tx.userPermission.createMany({ data: tables.userPermissions });
        }
        if (tables.auditLogs.length > 0) {
          const auditLogRows: Prisma.AuditLogCreateManyInput[] =
            tables.auditLogs.map((row) => ({
              ...row,
              oldData:
                row.oldData === null || row.oldData === undefined
                  ? Prisma.DbNull
                  : row.oldData,
              newData:
                row.newData === null || row.newData === undefined
                  ? Prisma.DbNull
                  : row.newData,
            }));
          await tx.auditLog.createMany({ data: auditLogRows });
        }
      });

      const recordCounts: BackupRecordCounts = {
        customRoles: tables.customRoles.length,
        permissions: tables.permissions.length,
        users: tables.users.length,
        rolePermissions: tables.rolePermissions.length,
        userPermissions: tables.userPermissions.length,
        auditLogs: tables.auditLogs.length,
      };

      this.logger.warn(`Database restored from backup ${filename}`);

      return {
        filename,
        restoredAt: new Date().toISOString(),
        recordCounts,
      };
    } finally {
      this.releaseLock();
    }
  }

  async enforceRetentionPolicy(
    retentionDays: number = RETENTION_DAYS,
  ): Promise<{ deletedFiles: string[] }> {
    const cutoffMs = Date.now() - retentionDays * MS_PER_DAY;
    const deletedFiles: string[] = [];

    try {
      const entries = await fs.readdir(this.backupDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || !BACKUP_FILENAME_PATTERN.test(entry.name)) {
          continue;
        }
        const filePath = this.resolveSafePath(entry.name);
        const stat = await fs.stat(filePath);
        if (stat.mtimeMs < cutoffMs) {
          await fs.unlink(filePath);
          deletedFiles.push(entry.name);
        }
      }

      if (deletedFiles.length > 0) {
        this.logger.log(
          `Retention cleanup removed ${deletedFiles.length} backup(s) older than ${retentionDays} days`,
        );
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }

    return { deletedFiles };
  }

  private resolveSafePath(filename: string): string {
    if (!BACKUP_FILENAME_PATTERN.test(filename)) {
      throw new BadRequestException('Invalid backup filename format');
    }

    const resolved = path.resolve(this.backupDir, filename);
    const dirWithSep = this.backupDir.endsWith(path.sep)
      ? this.backupDir
      : `${this.backupDir}${path.sep}`;

    if (!resolved.startsWith(dirWithSep)) {
      throw new BadRequestException('Invalid backup file path');
    }

    return resolved;
  }

  private async assertExistingBackupFile(filename: string): Promise<string> {
    const filePath = this.resolveSafePath(filename);
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) {
        throw new NotFoundException(`Backup file not found: ${filename}`);
      }
      return filePath;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new NotFoundException(`Backup file not found: ${filename}`);
      }
      throw error;
    }
  }

  private validateSnapshotStructure(
    snapshot: unknown,
  ): asserts snapshot is BackupSnapshot {
    if (
      !snapshot ||
      typeof snapshot !== 'object' ||
      (snapshot as BackupSnapshot).version !== 1 ||
      !(snapshot as BackupSnapshot).tables ||
      typeof (snapshot as BackupSnapshot).tables !== 'object'
    ) {
      throw new BadRequestException('Invalid backup snapshot structure');
    }

    const tables = (snapshot as BackupSnapshot).tables;
    const requiredKeys: Array<keyof BackupSnapshot['tables']> = [
      'customRoles',
      'permissions',
      'users',
      'rolePermissions',
      'userPermissions',
      'auditLogs',
    ];

    for (const key of requiredKeys) {
      if (!Array.isArray(tables[key])) {
        throw new BadRequestException(
          `Backup snapshot is missing valid array for table: ${key}`,
        );
      }
    }
  }

  private acquireLock(): void {
    if (this.isOperationInProgress) {
      throw new ConflictException(
        'A backup or restore operation is already in progress',
      );
    }
    this.isOperationInProgress = true;
  }

  private releaseLock(): void {
    this.isOperationInProgress = false;
  }
}

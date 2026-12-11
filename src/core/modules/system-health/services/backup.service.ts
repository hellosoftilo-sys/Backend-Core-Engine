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
import {
  buildPrismaDependencyPlan,
  type DiscoveredPrismaModel,
} from '../utils/prisma-dmmf-order.util.js';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

const RETENTION_DAYS = 7;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type BackupTrigger = 'manual' | 'scheduled';

export type BackupRecordCounts = Record<string, number>;

export type SnapshotRow = Record<string, unknown>;

export interface BackupSnapshot {
  version: 1;
  createdAt: string;
  trigger: BackupTrigger;
  modelOrder?: string[];
  tables: Record<string, SnapshotRow[]>;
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

interface DynamicPrismaDelegate {
  findMany: () => Promise<SnapshotRow[]>;
  deleteMany: () => Promise<unknown>;
  createMany: (args: { data: SnapshotRow[] }) => Promise<unknown>;
  update?: (args: {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  }) => Promise<unknown>;
}

interface SelfReferencePatch {
  where: Record<string, unknown>;
  data: Record<string, unknown>;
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

      const plan = buildPrismaDependencyPlan(this.prisma);
      const createdAt = new Date().toISOString();
      const safeTimestamp = createdAt.replace(/[:.]/g, '-');
      const filename = `backup-${trigger}-${safeTimestamp}.json.gz`;
      const targetPath = this.resolveSafePath(filename);
      const tempPath = `${targetPath}.tmp`;

      const tables = await this.prisma.$transaction(async (tx) => {
        const txRecord = tx as unknown as Record<string, DynamicPrismaDelegate>;
        const collected: Record<string, SnapshotRow[]> = {};

        for (const delegateKey of plan.insertOrder) {
          const delegate = txRecord[delegateKey];
          collected[delegateKey] = await delegate.findMany();
        }

        return collected;
      });

      const snapshot: BackupSnapshot = {
        version: 1,
        createdAt,
        trigger,
        modelOrder: plan.insertOrder,
        tables,
      };

      const compressed = await gzipAsync(
        Buffer.from(JSON.stringify(snapshot), 'utf8'),
      );

      await fs.writeFile(tempPath, compressed);
      await fs.rename(tempPath, targetPath);

      const stat = await fs.stat(targetPath);

      await this.enforceRetentionPolicy();

      const recordCounts: BackupRecordCounts = {};
      for (const delegateKey of plan.insertOrder) {
        recordCounts[delegateKey] = tables[delegateKey]?.length ?? 0;
      }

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

      const plan = buildPrismaDependencyPlan(this.prisma);
      const snapshotTableKeys = Object.keys(snapshot.tables);

      for (const key of snapshotTableKeys) {
        if (!plan.byDelegateKey[key]) {
          this.logger.warn(
            `Skipping unknown or legacy backup table "${key}" not present in current Prisma schema`,
          );
        }
      }

      const activeKeys = new Set(
        snapshotTableKeys.filter((key) => Boolean(plan.byDelegateKey[key])),
      );
      const activeDeleteOrder = plan.deleteOrder.filter((key) =>
        activeKeys.has(key),
      );
      const activeInsertOrder = plan.insertOrder.filter((key) =>
        activeKeys.has(key),
      );

      await this.prisma.$transaction(async (tx) => {
        const txRecord = tx as unknown as Record<string, DynamicPrismaDelegate>;

        // 1. Delete in reverse foreign-key dependency order (children before parents)
        for (const delegateKey of activeDeleteOrder) {
          await txRecord[delegateKey].deleteMany();
        }

        // 2. Restore in foreign-key dependency order (parents before children)
        for (const delegateKey of activeInsertOrder) {
          const rawRows = snapshot.tables[delegateKey];
          if (!rawRows || rawRows.length === 0) {
            continue;
          }

          const modelMeta = plan.byDelegateKey[delegateKey];
          const delegate = txRecord[delegateKey];
          const canUpdateSelfRefs =
            modelMeta.selfReferenceFields.length > 0 &&
            typeof delegate.update === 'function';

          const { normalizedRows, selfRefPatches } =
            this.prepareRowsForRestore(
              rawRows,
              modelMeta,
              canUpdateSelfRefs,
            );

          await delegate.createMany({ data: normalizedRows });

          if (canUpdateSelfRefs && selfRefPatches.length > 0) {
            for (const patch of selfRefPatches) {
              await delegate.update!({
                where: patch.where,
                data: patch.data,
              });
            }
          }
        }
      });

      const recordCounts: BackupRecordCounts = {};
      for (const delegateKey of activeInsertOrder) {
        recordCounts[delegateKey] = snapshot.tables[delegateKey]?.length ?? 0;
      }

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

  private prepareRowsForRestore(
    rows: SnapshotRow[],
    modelMeta: DiscoveredPrismaModel,
    deferSelfReferences: boolean,
  ): {
    normalizedRows: SnapshotRow[];
    selfRefPatches: SelfReferencePatch[];
  } {
    const selfRefPatches: SelfReferencePatch[] = [];

    const normalizedRows = rows.map((row) => {
      const normalized: SnapshotRow = { ...row };

      for (const dateField of modelMeta.dateTimeFields) {
        const val = normalized[dateField];
        if (typeof val === 'string' && val.length > 0) {
          const parsed = new Date(val);
          if (!Number.isNaN(parsed.getTime())) {
            normalized[dateField] = parsed;
          }
        } else if (Array.isArray(val)) {
          normalized[dateField] = val.map((item) => {
            if (typeof item === 'string' && item.length > 0) {
              const parsed = new Date(item);
              return Number.isNaN(parsed.getTime()) ? item : parsed;
            }
            return item;
          });
        }
      }

      for (const jsonField of modelMeta.jsonFields) {
        if (
          normalized[jsonField] === null ||
          normalized[jsonField] === undefined
        ) {
          normalized[jsonField] = Prisma.DbNull;
        }
      }

      if (deferSelfReferences) {
        const patchData: Record<string, unknown> = {};
        let hasSelfRef = false;

        for (const fkField of modelMeta.selfReferenceFields) {
          if (normalized[fkField] !== null && normalized[fkField] !== undefined) {
            patchData[fkField] = normalized[fkField];
            normalized[fkField] = null;
            hasSelfRef = true;
          }
        }

        if (hasSelfRef) {
          const where = this.buildPrimaryKeyWhere(
            normalized,
            modelMeta.primaryKeyFields,
          );
          if (where) {
            selfRefPatches.push({ where, data: patchData });
          }
        }
      }

      return normalized;
    });

    return { normalizedRows, selfRefPatches };
  }

  private buildPrimaryKeyWhere(
    row: SnapshotRow,
    primaryKeyFields: readonly string[],
  ): Record<string, unknown> | null {
    if (primaryKeyFields.length === 1) {
      const pk = primaryKeyFields[0];
      return row[pk] !== undefined ? { [pk]: row[pk] } : null;
    }

    const compositeKeyName = primaryKeyFields.join('_');
    const compositeValue: Record<string, unknown> = {};
    for (const pk of primaryKeyFields) {
      if (row[pk] === undefined) {
        return null;
      }
      compositeValue[pk] = row[pk];
    }

    return { [compositeKeyName]: compositeValue };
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
      typeof (snapshot as BackupSnapshot).tables !== 'object' ||
      Array.isArray((snapshot as BackupSnapshot).tables)
    ) {
      throw new BadRequestException('Invalid backup snapshot structure');
    }

    const { tables, modelOrder } = snapshot as BackupSnapshot;

    if (
      modelOrder !== undefined &&
      (!Array.isArray(modelOrder) ||
        modelOrder.some((entry) => typeof entry !== 'string'))
    ) {
      throw new BadRequestException(
        'Backup snapshot has invalid modelOrder metadata',
      );
    }

    for (const [key, rows] of Object.entries(tables)) {
      if (!Array.isArray(rows)) {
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

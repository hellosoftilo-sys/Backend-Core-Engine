import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { appConfig } from '../../../../config/app.config.js';
import type {
  StorageProvider,
  UploadFileInput,
  UploadResult,
} from '../interfaces/storage-provider.interface.js';
import { buildSafeFilename, sanitizeFolder } from '../media.utils.js';

@Injectable()
export class LocalStorageAdapter implements StorageProvider {
  readonly providerName = 'local' as const;
  private readonly logger = new Logger(LocalStorageAdapter.name);

  constructor(
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  private getBaseDir(): string {
    return path.resolve(process.cwd(), this.config.storage.local.uploadDir);
  }

  async upload(file: UploadFileInput): Promise<UploadResult> {
    const folder = sanitizeFolder(file.folder);
    const { fileName } = buildSafeFilename(file.originalName, file.mimeType);
    const baseDir = this.getBaseDir();
    const targetDir = path.resolve(baseDir, folder);
    const targetPath = path.resolve(targetDir, fileName);

    await mkdir(targetDir, { recursive: true });
    await writeFile(targetPath, file.buffer);

    const key = `${folder}/${fileName}`;
    const publicPrefix = this.config.storage.local.uploadDir
      .replace(/^[/\\]+|[/\\]+$/g, '')
      .replace(/\\/g, '/');
    const url = `${this.config.storage.local.appUrl}/${publicPrefix}/${key}`;

    return {
      url,
      key,
      provider: this.providerName,
      originalName: file.originalName,
      mimeType: file.mimeType,
      size: file.size,
      folder,
    };
  }

  async delete(key: string): Promise<void> {
    const baseDir = this.getBaseDir();
    const resolvedPath = path.resolve(baseDir, key);

    if (
      resolvedPath !== baseDir &&
      !resolvedPath.startsWith(`${baseDir}${path.sep}`)
    ) {
      throw new BadRequestException('Invalid storage key');
    }

    try {
      await unlink(resolvedPath);
    } catch (error) {
      const nodeError = error as NodeJS.ErrnoException;
      if (nodeError.code === 'ENOENT') {
        this.logger.debug(`File already absent on local disk: ${key}`);
        return;
      }
      throw error;
    }
  }
}

import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { appConfig } from '../../../../config/app.config.js';
import type {
  StorageProvider,
  UploadFileInput,
  UploadResult,
} from '../interfaces/storage-provider.interface.js';
import { buildSafeFilename, sanitizeFolder } from '../media.utils.js';

@Injectable()
export class S3StorageAdapter implements StorageProvider {
  readonly providerName = 's3' as const;
  private client: S3Client | null = null;

  constructor(
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  private getClient(): S3Client {
    if (this.client) return this.client;

    const { region, accessKeyId, secretAccessKey, endpoint } =
      this.config.storage.s3;

    this.client = new S3Client({
      region,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
      ...(endpoint
        ? {
            endpoint,
            forcePathStyle: true,
          }
        : {}),
    });

    return this.client;
  }

  private buildPublicUrl(key: string): string {
    const { bucket, region, endpoint, publicUrl } = this.config.storage.s3;

    if (publicUrl) {
      return `${publicUrl.replace(/\/+$/, '')}/${key}`;
    }
    if (endpoint) {
      return `${endpoint.replace(/\/+$/, '')}/${bucket}/${key}`;
    }
    return `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
  }

  async upload(file: UploadFileInput): Promise<UploadResult> {
    const folder = sanitizeFolder(file.folder);
    const { fileName } = buildSafeFilename(file.originalName, file.mimeType);
    const key = `${folder}/${fileName}`;
    const { bucket } = this.config.storage.s3;

    await this.getClient().send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimeType,
      }),
    );

    return {
      url: this.buildPublicUrl(key),
      key,
      provider: this.providerName,
      originalName: file.originalName,
      mimeType: file.mimeType,
      size: file.size,
      folder,
    };
  }

  async delete(key: string): Promise<void> {
    const { bucket } = this.config.storage.s3;

    await this.getClient().send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );
  }
}

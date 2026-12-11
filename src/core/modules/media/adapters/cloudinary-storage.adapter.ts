import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';
import { appConfig } from '../../../../config/app.config.js';
import type {
  StorageProvider,
  UploadFileInput,
  UploadResult,
} from '../interfaces/storage-provider.interface.js';
import {
  buildSafeFilename,
  sanitizeFolder,
  slugifyAppName,
} from '../media.utils.js';

@Injectable()
export class CloudinaryStorageAdapter implements StorageProvider {
  readonly providerName = 'cloudinary' as const;
  private readonly logger = new Logger(CloudinaryStorageAdapter.name);
  private configured = false;

  constructor(
    @Inject(appConfig.KEY)
    private readonly config: ConfigType<typeof appConfig>,
  ) {}

  private ensureConfigured(): void {
    if (this.configured) return;

    const { cloudName, apiKey, apiSecret } = this.config.storage.cloudinary;
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
    this.configured = true;
  }

  async upload(file: UploadFileInput): Promise<UploadResult> {
    this.ensureConfigured();

    const folder = sanitizeFolder(file.folder);
    const appPrefix = slugifyAppName(this.config.appName);
    const cloudinaryFolder = `${appPrefix}/${folder}`;
    const { stem } = buildSafeFilename(file.originalName, file.mimeType);

    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: cloudinaryFolder,
          public_id: stem,
          resource_type: 'auto',
        },
        (error, response) => {
          if (error) {
            reject(error);
            return;
          }
          if (!response) {
            reject(new Error('Cloudinary returned an empty upload response'));
            return;
          }
          resolve(response);
        },
      );

      uploadStream.end(file.buffer);
    });

    return {
      url: result.secure_url,
      key: result.public_id,
      provider: this.providerName,
      originalName: file.originalName,
      mimeType: file.mimeType,
      size: file.size,
      folder,
    };
  }

  async delete(key: string): Promise<void> {
    this.ensureConfigured();

    for (const resourceType of ['image', 'raw', 'video'] as const) {
      const response = (await cloudinary.uploader.destroy(key, {
        resource_type: resourceType,
        invalidate: true,
      })) as { result?: string };

      if (response?.result === 'ok') {
        return;
      }
    }

    this.logger.debug(`Cloudinary asset not found during delete: ${key}`);
  }
}

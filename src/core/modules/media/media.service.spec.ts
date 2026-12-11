import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../../config/app.config.js';
import { CloudinaryStorageAdapter } from './adapters/cloudinary-storage.adapter.js';
import { LocalStorageAdapter } from './adapters/local-storage.adapter.js';
import { S3StorageAdapter } from './adapters/s3-storage.adapter.js';
import type { UploadedMediaFile } from './interfaces/storage-provider.interface.js';
import { MediaService } from './media.service.js';

function createConfig(
  provider: 'local' | 'cloudinary' | 's3' = 'local',
  uploadDir = 'uploads',
): AppConfig {
  return {
    nodeEnv: 'test',
    isProduction: false,
    port: 3000,
    appName: 'FDE Core Engine',
    appUrl: 'http://localhost:3000',
    frontendUrl: 'http://localhost:3001',
    features: { allowPublicRegistration: false },
    cors: { origin: ['http://localhost:3001'], credentials: true },
    jwt: {
      accessSecret: 'a'.repeat(32),
      refreshSecret: 'b'.repeat(32),
      accessExpiry: '15m',
      refreshExpiry: '7d',
    },
    cookies: {
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/',
      accessMaxAgeMs: 900_000,
      refreshMaxAgeMs: 604_800_000,
    },
    smtp: {
      host: '',
      port: 587,
      user: '',
      pass: '',
      from: 'noreply@fde-core.local',
      secure: false,
    },
    storage: {
      provider,
      maxFileSizeMb: 1,
      maxFileSizeBytes: 1024 * 1024,
      local: {
        uploadDir,
        appUrl: 'http://localhost:3000',
      },
      cloudinary: {
        cloudName: 'demo',
        apiKey: 'key',
        apiSecret: 'secret',
      },
      s3: {
        bucket: 'test-bucket',
        region: 'us-east-1',
        accessKeyId: 'access',
        secretAccessKey: 'secret',
      },
    },
  };
}

function createMulterFile(
  overrides: Partial<UploadedMediaFile> = {},
): UploadedMediaFile {
  const buffer = overrides.buffer ?? Buffer.from('hello world');
  return {
    originalname: 'Company Logo!.png',
    mimetype: 'image/png',
    size: buffer.length,
    buffer,
    ...overrides,
  };
}

describe('MediaService', () => {
  let tempDir: string;
  let localAdapter: LocalStorageAdapter;
  let cloudinaryAdapter: CloudinaryStorageAdapter;
  let s3Adapter: S3StorageAdapter;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'fde-media-test-'));
    const relativeUploadDir = path.relative(process.cwd(), tempDir);
    const config = createConfig('local', relativeUploadDir);
    localAdapter = new LocalStorageAdapter(config);
    cloudinaryAdapter = new CloudinaryStorageAdapter(config);
    s3Adapter = new S3StorageAdapter(config);
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it('selects the configured storage provider', () => {
    const localService = new MediaService(
      createConfig('local'),
      localAdapter,
      cloudinaryAdapter,
      s3Adapter,
    );
    expect(localService.getActiveProvider().providerName).toBe('local');

    const cloudinaryService = new MediaService(
      createConfig('cloudinary'),
      localAdapter,
      cloudinaryAdapter,
      s3Adapter,
    );
    expect(cloudinaryService.getActiveProvider().providerName).toBe(
      'cloudinary',
    );

    const s3Service = new MediaService(
      createConfig('s3'),
      localAdapter,
      cloudinaryAdapter,
      s3Adapter,
    );
    expect(s3Service.getActiveProvider().providerName).toBe('s3');
  });

  it('uploads and deletes a file using LocalStorageAdapter', async () => {
    const relativeUploadDir = path.relative(process.cwd(), tempDir);
    const service = new MediaService(
      createConfig('local', relativeUploadDir),
      localAdapter,
      cloudinaryAdapter,
      s3Adapter,
    );

    const result = await service.upload(createMulterFile(), {
      folder: 'logos',
    });

    expect(result.provider).toBe('local');
    expect(result.folder).toBe('logos');
    expect(result.key).toMatch(/^logos\/[0-9a-f-]+-company-logo\.png$/);
    expect(result.url).toContain(`/${result.key}`);

    const savedPath = path.resolve(tempDir, result.key);
    expect(existsSync(savedPath)).toBe(true);

    await service.delete(result.key);
    expect(existsSync(savedPath)).toBe(false);
  });

  it('rejects path traversal on local delete', async () => {
    await expect(localAdapter.delete('../../etc/passwd')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects missing files, oversized files, and unsupported MIME types', async () => {
    const service = new MediaService(
      createConfig('local'),
      localAdapter,
      cloudinaryAdapter,
      s3Adapter,
    );

    await expect(service.upload(undefined)).rejects.toThrow(
      BadRequestException,
    );

    await expect(
      service.upload(
        createMulterFile({
          size: 2 * 1024 * 1024,
        }),
      ),
    ).rejects.toThrow(PayloadTooLargeException);

    await expect(
      service.upload(
        createMulterFile({
          mimetype: 'application/x-msdownload',
          originalname: 'malware.exe',
        }),
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('delegates uploads to the active adapter when using s3 or cloudinary', async () => {
    const mockUpload = vi.fn().mockResolvedValue({
      url: 'https://cdn.example.com/avatars/file.png',
      key: 'avatars/file.png',
      provider: 's3',
      originalName: 'avatar.png',
      mimeType: 'image/png',
      size: 11,
      folder: 'avatars',
    });
    s3Adapter.upload = mockUpload;

    const service = new MediaService(
      createConfig('s3'),
      localAdapter,
      cloudinaryAdapter,
      s3Adapter,
    );

    const result = await service.upload(
      createMulterFile({ originalname: 'avatar.png' }),
      { folder: 'avatars' },
    );

    expect(mockUpload).toHaveBeenCalledTimes(1);
    expect(result.url).toBe('https://cdn.example.com/avatars/file.png');
  });
});

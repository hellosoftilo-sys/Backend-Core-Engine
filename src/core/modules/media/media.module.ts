import { Global, Module } from '@nestjs/common';
import { CloudinaryStorageAdapter } from './adapters/cloudinary-storage.adapter.js';
import { LocalStorageAdapter } from './adapters/local-storage.adapter.js';
import { S3StorageAdapter } from './adapters/s3-storage.adapter.js';
import { STORAGE_PROVIDER_TOKEN } from './interfaces/storage-provider.interface.js';
import { MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';

@Global()
@Module({
  controllers: [MediaController],
  providers: [
    LocalStorageAdapter,
    CloudinaryStorageAdapter,
    S3StorageAdapter,
    MediaService,
    {
      provide: STORAGE_PROVIDER_TOKEN,
      useFactory: (mediaService: MediaService) =>
        mediaService.getActiveProvider(),
      inject: [MediaService],
    },
  ],
  exports: [MediaService, STORAGE_PROVIDER_TOKEN],
})
export class MediaModule {}

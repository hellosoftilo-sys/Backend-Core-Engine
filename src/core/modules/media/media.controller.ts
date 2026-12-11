import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ResponseMessage } from '../../common/decorators/index.js';
import { DeleteMediaDto, UploadMediaDto } from './dto/upload-media.dto.js';
import type { UploadedMediaFile } from './interfaces/storage-provider.interface.js';
import { MediaService } from './media.service.js';

@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('upload')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('file'))
  @ResponseMessage('File uploaded successfully')
  async upload(
    @UploadedFile() file: UploadedMediaFile,
    @Query() query: UploadMediaDto,
    @Body() body: UploadMediaDto,
  ) {
    return this.mediaService.upload(file, {
      folder: body.folder ?? query.folder,
    });
  }

  @Post('upload-many')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FilesInterceptor('files', 10))
  @ResponseMessage('Files uploaded successfully')
  async uploadMany(
    @UploadedFiles() files: UploadedMediaFile[],
    @Query() query: UploadMediaDto,
    @Body() body: UploadMediaDto,
  ) {
    return this.mediaService.uploadMany(files, {
      folder: body.folder ?? query.folder,
    });
  }

  @Delete()
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('File deleted successfully')
  async remove(@Query() query: DeleteMediaDto) {
    await this.mediaService.delete(query.key);
    return null;
  }
}

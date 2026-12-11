import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class UploadMediaDto {
  @ValidateIf((_, value) => value !== undefined && value !== '')
  @IsString()
  @MaxLength(50)
  @Matches(/^[a-zA-Z0-9_-]+$/, {
    message:
      'folder may only contain letters, numbers, hyphens, and underscores',
  })
  folder?: string;
}

export class DeleteMediaDto {
  @IsString()
  @IsNotEmpty({ message: 'key is required' })
  @MaxLength(512)
  key!: string;
}

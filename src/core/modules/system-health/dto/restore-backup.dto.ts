import { Equals, IsBoolean, IsNotEmpty, IsString, Matches } from 'class-validator';

export const BACKUP_FILENAME_PATTERN = /^backup-[a-zA-Z0-9_-]+\.json\.gz$/;

export class RestoreBackupDto {
  @IsString()
  @IsNotEmpty({ message: 'Backup filename is required' })
  @Matches(BACKUP_FILENAME_PATTERN, {
    message:
      'filename must be a valid backup archive name (e.g. backup-manual-2026-12-11T03-00-00-000Z.json.gz)',
  })
  filename: string;

  @IsBoolean({ message: 'confirm must be a boolean' })
  @Equals(true, {
    message: 'Restore requires explicit confirmation (confirm: true)',
  })
  confirm: boolean;
}

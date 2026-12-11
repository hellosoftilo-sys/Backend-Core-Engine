import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { RestoreBackupDto } from './restore-backup.dto.js';

describe('RestoreBackupDto', () => {
  it('accepts a valid backup filename and confirm: true', async () => {
    const dto = plainToInstance(RestoreBackupDto, {
      filename: 'backup-manual-2026-12-11T03-00-00-000Z.json.gz',
      confirm: true,
    });

    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('rejects path traversal and invalid filenames', async () => {
    const invalidNames = [
      '../secret.json.gz',
      '../../etc/passwd',
      'subdir/backup-manual-1.json.gz',
      'backup-manual-1.json',
      'not-a-backup.json.gz',
      'backup-..test.json.gz',
      '',
    ];

    for (const filename of invalidNames) {
      const dto = plainToInstance(RestoreBackupDto, {
        filename,
        confirm: true,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
    }
  });

  it('rejects when confirm is false or missing', async () => {
    for (const confirm of [false, undefined, 'true']) {
      const dto = plainToInstance(RestoreBackupDto, {
        filename: 'backup-manual-2026-12-11T03-00-00-000Z.json.gz',
        confirm,
      });
      const errors = await validate(dto);
      expect(errors.length).toBeGreaterThan(0);
    }
  });
});

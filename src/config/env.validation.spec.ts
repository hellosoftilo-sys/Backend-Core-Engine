import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.validation.js';

describe('validateEnv', () => {
  const validEnv = {
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/fde_core',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
  };

  it('parses valid environment variables with defaults', () => {
    const result = validateEnv(validEnv);
    expect(result.PORT).toBe(3000);
    expect(result.ALLOW_PUBLIC_REGISTRATION).toBe(false);
    expect(result.APP_NAME).toBe('FDE Core Engine');
  });

  it('coerces ALLOW_PUBLIC_REGISTRATION string "false" to false', () => {
    const result = validateEnv({
      ...validEnv,
      ALLOW_PUBLIC_REGISTRATION: 'false',
    });
    expect(result.ALLOW_PUBLIC_REGISTRATION).toBe(false);
  });

  it('coerces ALLOW_PUBLIC_REGISTRATION string "true" to true', () => {
    const result = validateEnv({
      ...validEnv,
      ALLOW_PUBLIC_REGISTRATION: 'true',
    });
    expect(result.ALLOW_PUBLIC_REGISTRATION).toBe(true);
  });

  it('throws when JWT secrets are shorter than 32 characters', () => {
    expect(() =>
      validateEnv({
        ...validEnv,
        JWT_ACCESS_SECRET: 'too-short',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('defaults STORAGE_PROVIDER to local and MAX_FILE_SIZE_MB to 10', () => {
    const result = validateEnv(validEnv);
    expect(result.STORAGE_PROVIDER).toBe('local');
    expect(result.MAX_FILE_SIZE_MB).toBe(10);
    expect(result.LOCAL_UPLOAD_DIR).toBe('uploads');
  });

  it('requires Cloudinary credentials when STORAGE_PROVIDER is cloudinary', () => {
    expect(() =>
      validateEnv({
        ...validEnv,
        STORAGE_PROVIDER: 'cloudinary',
      }),
    ).toThrow(/CLOUDINARY_CLOUD_NAME/);

    const result = validateEnv({
      ...validEnv,
      STORAGE_PROVIDER: 'cloudinary',
      CLOUDINARY_CLOUD_NAME: 'demo',
      CLOUDINARY_API_KEY: 'key',
      CLOUDINARY_API_SECRET: 'secret',
    });
    expect(result.STORAGE_PROVIDER).toBe('cloudinary');
  });

  it('requires S3 credentials when STORAGE_PROVIDER is s3', () => {
    expect(() =>
      validateEnv({
        ...validEnv,
        STORAGE_PROVIDER: 's3',
      }),
    ).toThrow(/AWS_S3_BUCKET/);

    const result = validateEnv({
      ...validEnv,
      STORAGE_PROVIDER: 's3',
      AWS_S3_BUCKET: 'my-bucket',
      AWS_S3_REGION: 'us-east-1',
      AWS_ACCESS_KEY_ID: 'access-key',
      AWS_SECRET_ACCESS_KEY: 'secret-key',
    });
    expect(result.STORAGE_PROVIDER).toBe('s3');
  });
});

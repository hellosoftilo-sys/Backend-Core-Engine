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
});

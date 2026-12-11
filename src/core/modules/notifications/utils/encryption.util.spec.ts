import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret } from './encryption.util.js';

describe('encryption.util', () => {
  const secret = 'super-secret-encryption-key-at-least-32-chars';

  it('encrypts and decrypts a secret round-trip', () => {
    const plaintext = 'smtp-app-password-!@#123';
    const encrypted = encryptSecret(plaintext, secret);

    expect(encrypted).not.toBe(plaintext);
    expect(encrypted.split(':')).toHaveLength(3);
    expect(decryptSecret(encrypted, secret)).toBe(plaintext);
  });

  it('returns empty string for empty plaintext', () => {
    expect(encryptSecret('', secret)).toBe('');
    expect(decryptSecret('', secret)).toBe('');
  });

  it('fails to decrypt with a different key', () => {
    const encrypted = encryptSecret('my-password', secret);
    expect(() =>
      decryptSecret(encrypted, 'wrong-key-that-is-also-32-characters-long'),
    ).toThrow();
  });

  it('throws on malformed encrypted payload', () => {
    expect(() => decryptSecret('invalid-payload', secret)).toThrow(
      'Invalid encrypted secret format',
    );
  });
});

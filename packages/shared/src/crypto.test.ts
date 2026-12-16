import { describe, expect, it } from 'vitest';
import {
  CredentialKeyError,
  decryptJson,
  encryptJson,
  generateCredentialKey,
  maskEmail,
} from './crypto';

describe('credential encryption', () => {
  const key = generateCredentialKey();
  const secret = { email: 'jane@example.com', password: 'p@ss w0rd ✓' };

  it('round-trips', () => {
    expect(decryptJson(encryptJson(secret, key), key)).toEqual(secret);
  });
  it('does not contain the plaintext and differs each time', () => {
    const a = encryptJson(secret, key);
    expect(a).not.toContain('p@ss');
    expect(a).not.toContain('jane');
    expect(encryptJson(secret, key)).not.toBe(a);
  });
  it('fails with the wrong key or a tampered value', () => {
    const blob = encryptJson(secret, key);
    expect(() => decryptJson(blob, generateCredentialKey())).toThrow();
    const parts = blob.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => decryptJson(parts.join('.'), key)).toThrow();
  });
  it('explains a missing or bad key', () => {
    expect(() => encryptJson(secret, undefined)).toThrow(CredentialKeyError);
    expect(() => encryptJson(secret, 'c2hvcnQ=')).toThrow(/32 bytes/);
  });
  it('masks emails', () => {
    expect(maskEmail('jane.doe@example.com')).toBe('j***@example.com');
  });
});

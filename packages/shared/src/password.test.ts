import { describe, expect, it } from 'vitest';
import { hashPassword, normalizeEmail, verifyPassword } from './password';

describe('portal passwords', () => {
  it('verifies the right password and rejects others', async () => {
    const stored = await hashPassword('Correct Horse 123!');
    expect(stored.startsWith('scrypt$')).toBe(true);
    expect(stored).not.toContain('Correct');
    expect(await verifyPassword('Correct Horse 123!', stored)).toBe(true);
    expect(await verifyPassword('correct horse 123!', stored)).toBe(false);
    expect(await verifyPassword('', stored)).toBe(false);
  });
  it('salts every hash', async () => {
    expect(await hashPassword('same')).not.toBe(await hashPassword('same'));
  });
  it('rejects unknown users without throwing', async () => {
    expect(await verifyPassword('anything', null)).toBe(false);
  });
  it('rejects a malformed stored value', async () => {
    expect(await verifyPassword('x', 'plaintext')).toBe(false);
  });
  it('normalizes emails', () => {
    expect(normalizeEmail('  Tirth@NineGravity.co ')).toBe('tirth@ninegravity.co');
  });
});

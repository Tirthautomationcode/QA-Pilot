import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM for secrets that must sit in the database for a short time (login credentials).
 * The key comes from CREDENTIAL_KEY (32 bytes, base64). Output: "v1.<iv>.<tag>.<ciphertext>" (base64url).
 */
const PREFIX = 'v1';

export class CredentialKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CredentialKeyError';
  }
}

function keyFrom(base64Key: string | undefined): Buffer {
  if (!base64Key)
    throw new CredentialKeyError(
      'CREDENTIAL_KEY is not set. Run "pnpm run setup" to create one, then restart.',
    );
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32)
    throw new CredentialKeyError('CREDENTIAL_KEY must be 32 bytes, base64-encoded.');
  return key;
}

export function encryptJson(value: unknown, base64Key: string | undefined): string {
  const key = keyFrom(base64Key);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return [PREFIX, iv, cipher.getAuthTag(), data]
    .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
    .join('.');
}

export function decryptJson<T>(blob: string, base64Key: string | undefined): T {
  const key = keyFrom(base64Key);
  const [version, iv, tag, data] = blob.split('.');
  if (version !== PREFIX || !iv || !tag || !data) throw new Error('Unsupported credential format.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const text = Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
  return JSON.parse(text) as T;
}

export const generateCredentialKey = (): string => randomBytes(32).toString('base64');

/** "jane.doe@example.com" -> "j***@example.com" (safe to show and store). */
export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

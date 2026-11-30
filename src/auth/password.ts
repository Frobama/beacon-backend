import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * Password hashing for the minimal auth layer, built on Node's scrypt so no
 * extra dependency is required. The stored format is:
 *
 *   scrypt$<salt-base64>$<hash-base64>
 *
 * `hashPassword` is deterministic only with respect to a fresh random salt; the
 * same password yields different hashes across calls, which is what we want.
 */

const PREFIX = 'scrypt';
const SALT_BYTES = 16;
const KEY_BYTES = 64;

export function hashPassword(plain: string): string {
  const salt = randomBytes(SALT_BYTES);
  const derived = scryptSync(plain, salt, KEY_BYTES);
  return `${PREFIX}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export function isPasswordHash(value: string): boolean {
  return value.startsWith(`${PREFIX}$`);
}

/** Verifies a plain password against a stored scrypt hash. Never throws. */
export function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== PREFIX) {
    return false;
  }
  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(parts[1], 'base64');
    expected = Buffer.from(parts[2], 'base64');
  } catch {
    return false;
  }
  if (expected.length === 0) {
    return false;
  }
  let derived: Buffer;
  try {
    derived = scryptSync(plain, salt, expected.length);
  } catch {
    return false;
  }
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

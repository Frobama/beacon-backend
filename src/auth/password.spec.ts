import { hashPassword, isPasswordHash, verifyPassword } from './password.js';

describe('password', () => {
  it('hashes and verifies a password', () => {
    const hash = hashPassword('s3cret');
    expect(isPasswordHash(hash)).toBe(true);
    expect(verifyPassword('s3cret', hash)).toBe(true);
    expect(verifyPassword('wrong', hash)).toBe(false);
  });

  it('produces a different salt each time', () => {
    expect(hashPassword('same')).not.toBe(hashPassword('same'));
  });

  it('rejects malformed stored values', () => {
    expect(verifyPassword('x', 'not-a-hash')).toBe(false);
    expect(verifyPassword('x', 'scrypt$onlytwo')).toBe(false);
    expect(verifyPassword('x', 'bcrypt$c2FsdA==$aGFzaA==')).toBe(false);
  });

  it('detects the scrypt prefix', () => {
    expect(isPasswordHash('scrypt$abc$def')).toBe(true);
    expect(isPasswordHash('plain')).toBe(false);
  });
});

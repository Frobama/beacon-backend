import { createHmac } from 'node:crypto';
import { jest } from '@jest/globals';
import { signJwt, verifyJwt } from './jwt.js';

function b64(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

describe('jwt', () => {
  const secret = 'super-secret';

  it('signs and verifies a token', () => {
    const token = signJwt('ana', ['viewer', 'approver'], secret, {
      expiresInSeconds: 60,
      nowSeconds: 1000,
    });
    const payload = verifyJwt(token, secret, 1001);
    expect(payload.sub).toBe('ana');
    expect(payload.roles).toEqual(['viewer', 'approver']);
    expect(payload.iat).toBe(1000);
    expect(payload.exp).toBe(1060);
  });

  it('rejects an expired token', () => {
    const token = signJwt('ana', ['viewer'], secret, {
      expiresInSeconds: 10,
      nowSeconds: 1000,
    });
    expect(() => verifyJwt(token, secret, 2000)).toThrow(/expired/);
  });

  it('rejects a tampered signature', () => {
    const token = signJwt('ana', ['viewer'], secret, { expiresInSeconds: 60 });
    const [header, payload] = token.split('.');
    const forged = `${header}.${payload}.deadbeef`;
    expect(() => verifyJwt(forged, secret)).toThrow(/signature/);
  });

  it('rejects a token signed with another secret', () => {
    const token = signJwt('ana', ['viewer'], secret, { expiresInSeconds: 60 });
    expect(() => verifyJwt(token, 'other-secret')).toThrow(/signature/);
  });

  it('rejects malformed tokens', () => {
    expect(() => verifyJwt('not-a-token', secret)).toThrow(/malformed/);
    expect(() => verifyJwt('a.b', secret)).toThrow(/malformed/);
  });

  it('rejects an unsupported algorithm', () => {
    const header = b64({ alg: 'none', typ: 'JWT' });
    const payload = b64({ sub: 'ana', roles: ['viewer'], iat: 1, exp: 9999999999 });
    const signature = createHmac('sha256', secret)
      .update(`${header}.${payload}`)
      .digest('base64url');
    expect(() => verifyJwt(`${header}.${payload}.${signature}`, secret)).toThrow(
      /algorithm/,
    );
  });

  it('rejects a payload without a subject', () => {
    const header = b64({ alg: 'HS256', typ: 'JWT' });
    const payload = b64({ roles: [], iat: 1, exp: 9999999999 });
    const signature = createHmac('sha256', secret)
      .update(`${header}.${payload}`)
      .digest('base64url');
    expect(() => verifyJwt(`${header}.${payload}.${signature}`, secret)).toThrow(
      /subject/,
    );
  });

  it('filters unknown roles out of the payload', () => {
    const header = b64({ alg: 'HS256', typ: 'JWT' });
    const payload = b64({ sub: 'ana', roles: ['admin', 'viewer'], iat: 1, exp: 9999999999 });
    const signature = createHmac('sha256', secret)
      .update(`${header}.${payload}`)
      .digest('base64url');
    const verified = verifyJwt(`${header}.${payload}.${signature}`, secret);
    expect(verified.roles).toEqual(['viewer']);
  });
});

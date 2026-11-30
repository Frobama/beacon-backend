import { createHmac, timingSafeEqual } from 'node:crypto';
import { isRole, type JwtPayload, type Role } from './auth.types.js';

/**
 * Tiny HS256 JWT implementation on top of `node:crypto`, so the minimal auth
 * layer does not pull in an extra dependency. Only the pieces we need are
 * implemented: sign and verify with an expiry check.
 */

interface JwtHeader {
  alg: 'HS256';
  typ: 'JWT';
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(secret: string, data: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export interface SignOptions {
  /** Time-to-live in seconds. */
  expiresInSeconds: number;
  /** Injectable clock (seconds since epoch) for tests. */
  nowSeconds?: number;
}

export function signJwt(
  subject: string,
  roles: Role[],
  secret: string,
  options: SignOptions,
): string {
  const header: JwtHeader = { alg: 'HS256', typ: 'JWT' };
  const issuedAt = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const payload: JwtPayload = {
    sub: subject,
    roles,
    iat: issuedAt,
    exp: issuedAt + options.expiresInSeconds,
  };
  const encodedHeader = base64url(JSON.stringify(header));
  const encodedPayload = base64url(JSON.stringify(payload));
  const signature = sign(secret, `${encodedHeader}.${encodedPayload}`);
  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

/**
 * Verifies a token's structure, signature and expiry. Throws a plain `Error`
 * with a short reason; callers translate it into an HTTP/GraphQL error.
 */
export function verifyJwt(
  token: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): JwtPayload {
  const segments = token.split('.');
  if (segments.length !== 3) {
    throw new Error('malformed token');
  }
  const [encodedHeader, encodedPayload, providedSignature] = segments;

  const expectedSignature = sign(secret, `${encodedHeader}.${encodedPayload}`);
  if (!safeEqual(providedSignature, expectedSignature)) {
    throw new Error('invalid signature');
  }

  let header: Partial<JwtHeader>;
  try {
    header = JSON.parse(Buffer.from(encodedHeader, 'base64url').toString('utf8'));
  } catch {
    throw new Error('malformed header');
  }
  if (header.alg !== 'HS256') {
    throw new Error('unsupported algorithm');
  }

  let payload: Partial<JwtPayload>;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new Error('malformed payload');
  }

  if (typeof payload.sub !== 'string' || payload.sub === '') {
    throw new Error('missing subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) {
    throw new Error('token expired');
  }
  const roles = Array.isArray(payload.roles) ? payload.roles.filter(isRole) : [];

  return {
    sub: payload.sub,
    roles,
    iat: typeof payload.iat === 'number' ? payload.iat : 0,
    exp: payload.exp,
  };
}

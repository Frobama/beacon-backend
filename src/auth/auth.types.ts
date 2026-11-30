/**
 * Minimal authentication model for Fase 5B.
 *
 * Users live in configuration (`AUTH_USERS`), passwords are stored hashed with
 * scrypt and sessions are short-lived HS256 JWTs. This is intentionally small:
 * no external identity provider, no refresh tokens, no password reset. It is
 * enough to know *who* requests and approves a destructive action, which is a
 * hard requirement for an auditable runbook flow.
 */

export const ALL_ROLES = ['viewer', 'operator', 'approver'] as const;

export type Role = (typeof ALL_ROLES)[number];

/** The identity attached to a request after the token has been verified. */
export interface AuthUser {
  username: string;
  displayName: string;
  roles: Role[];
}

/** A user as declared in configuration, before password verification. */
export interface ConfiguredUser {
  username: string;
  displayName: string;
  roles: Role[];
  /** scrypt hash in the `scrypt$<salt>$<hash>` format. */
  passwordHash?: string;
  /** Plain password (dev convenience only); hashed in memory at startup. */
  password?: string;
}

export interface JwtPayload {
  sub: string;
  roles: Role[];
  iat: number;
  exp: number;
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ALL_ROLES as readonly string[]).includes(value);
}

export function hasRole(user: AuthUser | undefined, role: Role): boolean {
  return !!user && user.roles.includes(role);
}

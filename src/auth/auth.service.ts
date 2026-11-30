import {
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ALL_ROLES,
  hasRole,
  isRole,
  type AuthUser,
  type ConfiguredUser,
  type Role,
} from './auth.types.js';
import { hashPassword, isPasswordHash, verifyPassword } from './password.js';
import { signJwt, verifyJwt } from './jwt.js';

const DEV_JWT_SECRET = 'beacon-dev-insecure-secret';
const DEFAULT_TTL_SECONDS = 3600;

interface StoredUser {
  username: string;
  displayName: string;
  roles: Role[];
  passwordHash: string;
}

export interface LoginResult {
  token: string;
  user: AuthUser;
}

/**
 * Minimal authentication service.
 *
 * Authentication is *enabled* only when both `JWT_SECRET` and a non-empty
 * `AUTH_USERS` are configured. When disabled (the default for local demos) a
 * single synthetic user with every role is attached to each request, so the
 * dashboard keeps working without a login step while still exercising the
 * role checks in code.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly users = new Map<string, StoredUser>();
  private readonly enabled: boolean;
  private readonly secret: string;
  private readonly ttlSeconds: number;
  private readonly defaultUser: AuthUser;

  constructor(private readonly config: ConfigService) {
    this.secret = (config.get<string>('JWT_SECRET', '') ?? '').trim() || DEV_JWT_SECRET;
    const rawTtl = Number(config.get<string>('JWT_EXPIRES_IN_SECONDS', ''));
    this.ttlSeconds =
      Number.isFinite(rawTtl) && rawTtl > 0 ? rawTtl : DEFAULT_TTL_SECONDS;

    this.loadUsers(config.get<string>('AUTH_USERS', '') ?? '');

    const jwtConfigured = (config.get<string>('JWT_SECRET', '') ?? '').trim().length > 0;
    this.enabled = jwtConfigured && this.users.size > 0;
    if (jwtConfigured && this.users.size === 0) {
      this.logger.warn(
        'JWT_SECRET is set but AUTH_USERS is empty: authentication stays disabled',
      );
    }

    this.defaultUser = {
      username: config.get<string>('AUTH_DEFAULT_USER', 'demo') || 'demo',
      displayName: 'Demo User',
      roles: [...ALL_ROLES],
    };
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** The synthetic user used when authentication is disabled. */
  anonymousUser(): AuthUser {
    return { ...this.defaultUser, roles: [...this.defaultUser.roles] };
  }

  /**
   * Authenticates a bearer token. When auth is disabled the token is ignored
   * and the default user is returned; otherwise an invalid token is rejected.
   */
  authenticate(token: string | undefined): AuthUser {
    if (!this.enabled) {
      return this.anonymousUser();
    }
    if (!token) {
      throw new UnauthorizedException('Missing bearer token');
    }
    let payload;
    try {
      payload = verifyJwt(token, this.secret);
    } catch (error) {
      throw new UnauthorizedException(
        `Invalid token: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
    const stored = this.users.get(payload.sub);
    if (!stored) {
      throw new UnauthorizedException('Unknown user');
    }
    // Trust the current configured roles, not the ones baked into the token.
    return this.toAuthUser(stored);
  }

  /** Validates credentials and issues a token. */
  login(username: string, password: string): LoginResult {
    if (!this.enabled) {
      const user = this.anonymousUser();
      return {
        token: signJwt(user.username, user.roles, this.secret, {
          expiresInSeconds: this.ttlSeconds,
        }),
        user,
      };
    }

    const stored = this.users.get((username ?? '').trim());
    if (!stored || !verifyPassword(password ?? '', stored.passwordHash)) {
      throw new UnauthorizedException('Invalid username or password');
    }
    const user = this.toAuthUser(stored);
    return {
      token: signJwt(user.username, user.roles, this.secret, {
        expiresInSeconds: this.ttlSeconds,
      }),
      user,
    };
  }

  /** Whether a user holds a given role (used by guards and the resolver). */
  userHasRole(user: AuthUser | undefined, role: Role): boolean {
    if (!this.enabled) {
      return true;
    }
    return hasRole(user, role);
  }

  private toAuthUser(stored: StoredUser): AuthUser {
    return {
      username: stored.username,
      displayName: stored.displayName,
      roles: [...stored.roles],
    };
  }

  private loadUsers(raw: string): void {
    const trimmed = raw.trim();
    if (!trimmed) {
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      this.logger.error('AUTH_USERS is not valid JSON; ignoring configured users');
      return;
    }
    if (!Array.isArray(parsed)) {
      this.logger.error('AUTH_USERS must be a JSON array; ignoring configured users');
      return;
    }

    for (const entry of parsed) {
      const user = this.parseUser(entry);
      if (!user) {
        continue;
      }
      if (this.users.has(user.username)) {
        this.logger.warn(`Duplicate AUTH_USERS entry for "${user.username}"; keeping the first`);
        continue;
      }
      this.users.set(user.username, user);
    }
  }

  private parseUser(entry: unknown): StoredUser | undefined {
    if (typeof entry !== 'object' || entry === null) {
      return undefined;
    }
    const candidate = entry as Partial<ConfiguredUser> & Record<string, unknown>;
    const username = typeof candidate.username === 'string' ? candidate.username.trim() : '';
    if (!username) {
      this.logger.warn('AUTH_USERS entry without a username was ignored');
      return undefined;
    }

    const roles = Array.isArray(candidate.roles)
      ? candidate.roles.filter(isRole)
      : [];
    if (roles.length === 0) {
      this.logger.warn(`AUTH_USERS entry "${username}" has no valid roles; defaulting to viewer`);
      roles.push('viewer');
    }

    let passwordHash = '';
    if (typeof candidate.passwordHash === 'string' && candidate.passwordHash) {
      passwordHash = candidate.passwordHash;
    } else if (typeof candidate.password === 'string' && candidate.password) {
      passwordHash = hashPassword(candidate.password);
    } else {
      this.logger.warn(`AUTH_USERS entry "${username}" has no password; it cannot log in`);
      return undefined;
    }
    if (!isPasswordHash(passwordHash)) {
      this.logger.warn(`AUTH_USERS entry "${username}" has an unsupported password hash`);
      return undefined;
    }

    return {
      username,
      displayName:
        typeof candidate.displayName === 'string' && candidate.displayName
          ? candidate.displayName
          : username,
      roles: Array.from(new Set(roles)),
      passwordHash,
    };
  }
}

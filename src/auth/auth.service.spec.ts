import { jest } from '@jest/globals';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service.js';
import { hashPassword } from './password.js';
import { signJwt, verifyJwt } from './jwt.js';

const DEV_SECRET = 'beacon-dev-insecure-secret';

function makeService(env: Record<string, string> = {}): AuthService {
  const config = {
    get: (key: string, def = '') => env[key] ?? def,
  } as unknown as ConfigService;
  return new AuthService(config);
}

function usersJson(users: unknown[]): string {
  return JSON.stringify(users);
}

describe('AuthService', () => {
  describe('disabled by default', () => {
    it('exposes a synthetic demo user with every role', () => {
      const auth = makeService();
      expect(auth.isEnabled()).toBe(false);
      expect(auth.anonymousUser()).toEqual({
        username: 'demo',
        displayName: 'Demo User',
        roles: ['viewer', 'operator', 'approver'],
      });
    });

    it('honours AUTH_DEFAULT_USER', () => {
      const auth = makeService({ AUTH_DEFAULT_USER: 'local' });
      expect(auth.anonymousUser().username).toBe('local');
    });

    it('authenticate ignores the token and returns the demo user', () => {
      const auth = makeService();
      expect(auth.authenticate(undefined).username).toBe('demo');
      expect(auth.authenticate('garbage').username).toBe('demo');
    });

    it('login issues a token signed with the dev secret', () => {
      const auth = makeService();
      const { token, user } = auth.login('whoever', 'whatever');
      expect(user.username).toBe('demo');
      const payload = verifyJwt(token, DEV_SECRET);
      expect(payload.sub).toBe('demo');
      expect(payload.roles).toEqual(['viewer', 'operator', 'approver']);
    });

    it('userHasRole always passes when disabled', () => {
      const auth = makeService();
      expect(auth.userHasRole(undefined, 'approver')).toBe(true);
    });

    it('stays disabled when JWT_SECRET is set but AUTH_USERS is empty', () => {
      const auth = makeService({ JWT_SECRET: 'secret' });
      expect(auth.isEnabled()).toBe(false);
    });

    it.each([
      ['not json', 'AUTH_USERS is not valid JSON'],
      [JSON.stringify({ username: 'ana' }), 'AUTH_USERS must be a JSON array'],
    ])('ignores malformed AUTH_USERS (%s)', (raw) => {
      const auth = makeService({ JWT_SECRET: 'secret', AUTH_USERS: raw });
      expect(auth.isEnabled()).toBe(false);
    });
  });

  describe('enabled', () => {
    const secret = 'test-secret';
    const users = usersJson([
      { username: 'ana', password: 'ana-pass', roles: ['operator'], displayName: 'Ana' },
      { username: 'bob', password: 'bob-pass', roles: ['approver'] },
    ]);

    it('is enabled when both JWT_SECRET and users are configured', () => {
      const auth = makeService({ JWT_SECRET: secret, AUTH_USERS: users });
      expect(auth.isEnabled()).toBe(true);
    });

    it('logs in with a correct password and issues a verifiable token', () => {
      const auth = makeService({ JWT_SECRET: secret, AUTH_USERS: users });
      const result = auth.login('ana', 'ana-pass');
      expect(result.user).toEqual({
        username: 'ana',
        displayName: 'Ana',
        roles: ['operator'],
      });
      const payload = verifyJwt(result.token, secret);
      expect(payload.sub).toBe('ana');
      expect(payload.roles).toEqual(['operator']);
    });

    it('rejects a wrong password, an unknown user and an empty password', () => {
      const auth = makeService({ JWT_SECRET: secret, AUTH_USERS: users });
      expect(() => auth.login('ana', 'wrong')).toThrow(UnauthorizedException);
      expect(() => auth.login('ghost', 'ana-pass')).toThrow(UnauthorizedException);
      expect(() => auth.login('ana', '')).toThrow(UnauthorizedException);
    });

    it('authenticates a valid token for a known user', () => {
      const auth = makeService({ JWT_SECRET: secret, AUTH_USERS: users });
      const token = signJwt('bob', ['approver'], secret, {
        expiresInSeconds: 60,
      });
      expect(auth.authenticate(token)).toEqual({
        username: 'bob',
        displayName: 'bob',
        roles: ['approver'],
      });
    });

    it('trusts the configured roles over the ones in the token', () => {
      const auth = makeService({ JWT_SECRET: secret, AUTH_USERS: users });
      const token = signJwt('ana', ['approver'], secret, { expiresInSeconds: 60 });
      expect(auth.authenticate(token).roles).toEqual(['operator']);
    });

    it('rejects missing, invalid and unknown-subject tokens', () => {
      const auth = makeService({ JWT_SECRET: secret, AUTH_USERS: users });
      expect(() => auth.authenticate(undefined)).toThrow(/Missing bearer token/);
      expect(() => auth.authenticate('nope')).toThrow(/Invalid token/);
      const ghost = signJwt('ghost', ['viewer'], secret, { expiresInSeconds: 60 });
      expect(() => auth.authenticate(ghost)).toThrow(/Unknown user/);
    });

    it('rejects expired tokens', () => {
      const auth = makeService({ JWT_SECRET: secret, AUTH_USERS: users });
      const now = Math.floor(Date.now() / 1000);
      const expired = signJwt('ana', ['operator'], secret, {
        expiresInSeconds: 1,
        nowSeconds: now - 100,
      });
      expect(() => auth.authenticate(expired)).toThrow(/Invalid token/);
    });

    it('defaults entries without valid roles to viewer', () => {
      const auth = makeService({
        JWT_SECRET: secret,
        AUTH_USERS: usersJson([
          { username: 'vic', password: 'vic-pass', roles: ['admin', 'bogus'] },
        ]),
      });
      expect(auth.login('vic', 'vic-pass').user.roles).toEqual(['viewer']);
    });

    it('accepts a pre-computed password hash', () => {
      const auth = makeService({
        JWT_SECRET: secret,
        AUTH_USERS: usersJson([
          { username: 'zoe', passwordHash: hashPassword('zoe-pass'), roles: ['viewer'] },
        ]),
      });
      expect(auth.login('zoe', 'zoe-pass').user.username).toBe('zoe');
      expect(() => auth.login('zoe', 'nope')).toThrow(UnauthorizedException);
    });

    it('keeps the first entry when a username is duplicated', () => {
      const auth = makeService({
        JWT_SECRET: secret,
        AUTH_USERS: usersJson([
          { username: 'dup', password: 'first', roles: ['viewer'] },
          { username: 'dup', password: 'second', roles: ['approver'] },
        ]),
      });
      expect(auth.login('dup', 'first').user.roles).toEqual(['viewer']);
      expect(() => auth.login('dup', 'second')).toThrow(UnauthorizedException);
    });

    it('ignores entries without a username, without a password or with a bad hash', () => {
      const auth = makeService({
        JWT_SECRET: secret,
        AUTH_USERS: usersJson([
          { password: 'x', roles: ['viewer'] },
          { username: 'nopass', roles: ['viewer'] },
          { username: 'badhash', passwordHash: 'plaintext', roles: ['viewer'] },
          null,
          'not-an-object',
        ]),
      });
      // No valid users remain, so authentication stays disabled.
      expect(auth.isEnabled()).toBe(false);
    });

    it('userHasRole reflects the user roles', () => {
      const auth = makeService({ JWT_SECRET: secret, AUTH_USERS: users });
      expect(auth.userHasRole({ username: 'ana', displayName: 'Ana', roles: ['operator'] }, 'operator')).toBe(true);
      expect(auth.userHasRole({ username: 'ana', displayName: 'Ana', roles: ['operator'] }, 'approver')).toBe(false);
      expect(auth.userHasRole(undefined, 'viewer')).toBe(false);
    });
  });
});

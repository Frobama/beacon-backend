import { jest } from '@jest/globals';
import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from './auth.service.js';
import { extractBearerToken, AuthGuard } from './auth.guard.js';
import { RolesGuard } from './roles.guard.js';
import type { AuthUser } from './auth.types.js';

function makeContext(
  type: 'graphql' | 'http',
  gqlCtx: Record<string, unknown> = {},
): ExecutionContext {
  class Dummy {}
  const handler = () => undefined;
  const args = [{}, {}, gqlCtx, {}];
  return {
    getType: () => type,
    getArgs: () => args,
    getArgByIndex: (index: number) => args[index],
    getClass: () => Dummy,
    getHandler: () => handler,
  } as unknown as ExecutionContext;
}

const viewer: AuthUser = { username: 'vic', displayName: 'Vic', roles: ['viewer'] };
const operator: AuthUser = { username: 'ana', displayName: 'Ana', roles: ['operator'] };
const approver: AuthUser = { username: 'bob', displayName: 'Bob', roles: ['approver'] };

function makeAuth(overrides: Partial<AuthService> = {}): AuthService {
  return {
    authenticate: jest.fn(),
    isEnabled: jest.fn(),
    userHasRole: jest.fn(),
    ...overrides,
  } as unknown as AuthService;
}

function makeReflector(value: unknown): Reflector {
  return {
    getAllAndOverride: jest.fn().mockReturnValue(value),
  } as unknown as Reflector;
}

describe('extractBearerToken', () => {
  it('reads a Bearer header from the request', () => {
    expect(extractBearerToken({ req: { headers: { authorization: 'Bearer abc' } } })).toBe('abc');
  });

  it('accepts a lowercase Bearer prefix', () => {
    expect(
      extractBearerToken({ req: { headers: { authorization: 'bearer token-1' } } }),
    ).toBe('token-1');
  });

  it('takes the first value of a repeated header', () => {
    expect(
      extractBearerToken({ req: { headers: { authorization: ['Bearer one', 'Bearer two'] } } }),
    ).toBe('one');
  });

  it('reads headers or connectionParams from the websocket extra', () => {
    expect(
      extractBearerToken({ extra: { request: { headers: { authorization: 'Bearer ws-header' } } } }),
    ).toBe('ws-header');
    expect(extractBearerToken({ connectionParams: { authorization: 'Bearer conn' } })).toBe('conn');
    expect(extractBearerToken({ connectionParams: { Authorization: 'Bearer ConnCaps' } })).toBe(
      'ConnCaps',
    );
  });

  it('returns the raw value when it has no Bearer prefix', () => {
    expect(extractBearerToken({ req: { headers: { authorization: 'raw-token' } } })).toBe(
      'raw-token',
    );
  });

  it('returns undefined when there is no token', () => {
    expect(extractBearerToken(undefined)).toBeUndefined();
    expect(extractBearerToken({})).toBeUndefined();
    expect(extractBearerToken({ req: { headers: {} } })).toBeUndefined();
  });
});

describe('AuthGuard', () => {
  it('lets non-GraphQL handlers through without authenticating', () => {
    const auth = makeAuth();
    const guard = new AuthGuard(makeReflector(false), auth);
    expect(guard.canActivate(makeContext('http'))).toBe(true);
    expect(auth.authenticate).not.toHaveBeenCalled();
  });

  it('skips authentication for @Public handlers', () => {
    const auth = makeAuth();
    const guard = new AuthGuard(makeReflector(true), auth);
    const gqlCtx: Record<string, unknown> = {};
    expect(guard.canActivate(makeContext('graphql', gqlCtx))).toBe(true);
    expect(auth.authenticate).not.toHaveBeenCalled();
    expect(gqlCtx.user).toBeUndefined();
  });

  it('attaches the authenticated user to the GraphQL context', () => {
    const auth = makeAuth({ authenticate: jest.fn().mockReturnValue(operator) });
    const guard = new AuthGuard(makeReflector(false), auth);
    const gqlCtx: Record<string, unknown> = {
      req: { headers: { authorization: 'Bearer tok' } },
    };
    expect(guard.canActivate(makeContext('graphql', gqlCtx))).toBe(true);
    expect(auth.authenticate).toHaveBeenCalledWith('tok');
    expect(gqlCtx.user).toEqual(operator);
  });

  it('reads the token from connectionParams for subscriptions', () => {
    const auth = makeAuth({ authenticate: jest.fn().mockReturnValue(viewer) });
    const guard = new AuthGuard(makeReflector(false), auth);
    const gqlCtx: Record<string, unknown> = {
      connectionParams: { authorization: 'Bearer ws-token' },
    };
    expect(guard.canActivate(makeContext('graphql', gqlCtx))).toBe(true);
    expect(auth.authenticate).toHaveBeenCalledWith('ws-token');
    expect(gqlCtx.user).toEqual(viewer);
  });

  it('propagates authentication failures', () => {
    const auth = makeAuth({
      authenticate: jest.fn().mockImplementation(() => {
        throw new UnauthorizedException('bad token');
      }),
    });
    const guard = new AuthGuard(makeReflector(false), auth);
    expect(() => guard.canActivate(makeContext('graphql', {}))).toThrow(UnauthorizedException);
  });
});

describe('RolesGuard', () => {
  it('allows handlers without @Roles', () => {
    const auth = makeAuth({ isEnabled: jest.fn().mockReturnValue(true) });
    const guard = new RolesGuard(makeReflector(undefined), auth);
    expect(guard.canActivate(makeContext('graphql', {}))).toBe(true);
  });

  it('allows non-GraphQL handlers', () => {
    const auth = makeAuth({ isEnabled: jest.fn().mockReturnValue(true) });
    const guard = new RolesGuard(makeReflector(['approver']), auth);
    expect(guard.canActivate(makeContext('http'))).toBe(true);
  });

  it('allows everything when authentication is disabled', () => {
    const auth = makeAuth({ isEnabled: jest.fn().mockReturnValue(false) });
    const guard = new RolesGuard(makeReflector(['approver']), auth);
    expect(guard.canActivate(makeContext('graphql', { user: viewer }))).toBe(true);
    expect(auth.userHasRole).not.toHaveBeenCalled();
  });

  it('allows a user holding one of the required roles', () => {
    const auth = makeAuth({
      isEnabled: jest.fn().mockReturnValue(true),
      userHasRole: jest.fn().mockReturnValue(true),
    });
    const guard = new RolesGuard(makeReflector(['approver', 'operator']), auth);
    expect(guard.canActivate(makeContext('graphql', { user: operator }))).toBe(true);
    expect(auth.userHasRole).toHaveBeenCalledWith(operator, 'approver');
  });

  it('rejects a user without the required role', () => {
    const auth = makeAuth({
      isEnabled: jest.fn().mockReturnValue(true),
      userHasRole: jest.fn().mockReturnValue(false),
    });
    const guard = new RolesGuard(makeReflector(['approver']), auth);
    expect(() => guard.canActivate(makeContext('graphql', { user: viewer }))).toThrow(
      ForbiddenException,
    );
  });

  it('rejects a missing user when authentication is enabled', () => {
    const auth = makeAuth({
      isEnabled: jest.fn().mockReturnValue(true),
      userHasRole: jest.fn().mockReturnValue(false),
    });
    const guard = new RolesGuard(makeReflector(['operator']), auth);
    expect(() => guard.canActivate(makeContext('graphql', {}))).toThrow(ForbiddenException);
  });

  it('lets an approver through the approver-only check', () => {
    const auth = makeAuth({
      isEnabled: jest.fn().mockReturnValue(true),
      userHasRole: jest.fn().mockReturnValue(true),
    });
    const guard = new RolesGuard(makeReflector(['approver']), auth);
    expect(() => guard.canActivate(makeContext('graphql', { user: approver }))).not.toThrow();
  });
});

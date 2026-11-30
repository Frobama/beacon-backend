import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from './auth.service.js';
import { graphqlContext, IS_PUBLIC_KEY } from './auth.decorators.js';

interface RequestLike {
  headers?: Record<string, string | string[] | undefined>;
}

interface ContextLike {
  req?: RequestLike;
  connectionParams?: Record<string, unknown>;
  extra?: { request?: RequestLike; connectionParams?: Record<string, unknown> };
  user?: unknown;
}

function headerValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string,
): string | undefined {
  if (!headers) return undefined;
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Extracts a bearer token from either the HTTP request headers (queries and
 * mutations) or the graphql-ws `connectionParams` (subscriptions), so the same
 * guard protects both transports.
 */
export function extractBearerToken(context: ContextLike | undefined): string | undefined {
  if (!context) return undefined;
  const fromHeaders = headerValue(context.req?.headers, 'authorization');
  const fromExtraHeaders = headerValue(context.extra?.request?.headers, 'authorization');
  const params = context.connectionParams ?? context.extra?.connectionParams;
  const fromParams =
    (typeof params?.['authorization'] === 'string' && (params['authorization'] as string)) ||
    (typeof params?.['Authorization'] === 'string' && (params['Authorization'] as string)) ||
    undefined;
  const raw = fromHeaders ?? fromExtraHeaders ?? fromParams;
  if (!raw) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match ? match[1].trim() : raw.trim();
}

/**
 * Global guard that authenticates every GraphQL operation. Non-GraphQL
 * handlers (health probes, etc.) are left untouched, and `@Public()` handlers
 * skip authentication entirely.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const gqlContext = graphqlContext(context);
    if (!gqlContext) {
      return true;
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const user = this.auth.authenticate(extractBearerToken(gqlContext as ContextLike));
    gqlContext.user = user;
    return true;
  }
}

import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';
import type { AuthUser, Role } from './auth.types.js';

export const IS_PUBLIC_KEY = 'beacon:isPublic';
export const ROLES_KEY = 'beacon:roles';

/** Marks a resolver/handler as reachable without a token. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Requires the caller to hold at least one of the given roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

interface GqlContextWithUser {
  user?: AuthUser;
}

/** Injects the authenticated user (or `undefined` for public handlers). */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser | undefined => {
    const gqlContext = GqlExecutionContext.create(context).getContext<
      GqlContextWithUser
    >();
    return gqlContext?.user;
  },
);

/** Returns the GraphQL context object, or `undefined` for non-GraphQL handlers. */
export function graphqlContext(context: ExecutionContext): GqlContextWithUser | undefined {
  if (context.getType<string>() !== 'graphql') {
    return undefined;
  }
  return GqlExecutionContext.create(context).getContext<GqlContextWithUser>();
}

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from './auth.service.js';
import { graphqlContext, ROLES_KEY } from './auth.decorators.js';
import type { AuthUser, Role } from './auth.types.js';

/**
 * Enforces `@Roles(...)` on resolvers. Runs after {@link AuthGuard}, which
 * attaches the authenticated user to the GraphQL context. When authentication
 * is disabled the default user holds every role, so checks always pass.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) {
      return true;
    }

    const gqlContext = graphqlContext(context);
    if (!gqlContext) {
      return true;
    }

    const user = gqlContext.user as AuthUser | undefined;
    if (!this.auth.isEnabled()) {
      return true;
    }
    if (user && required.some((role) => this.auth.userHasRole(user, role))) {
      return true;
    }
    throw new ForbiddenException(
      `Requires one of the roles: ${required.join(', ')}`,
    );
  }
}

import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser, Public } from './auth.decorators.js';
import { AuthService } from './auth.service.js';
import type { AuthUser } from './auth.types.js';
import {
  AuthStatusModel,
  AuthUserModel,
  LoginInput,
  LoginResultModel,
} from './models/auth.model.js';

@Resolver()
export class AuthResolver {
  constructor(private readonly auth: AuthService) {}

  /** Lets the frontend know whether it should show the login screen. */
  @Public()
  @Query(() => AuthStatusModel, { name: 'authStatus' })
  authStatus(): AuthStatusModel {
    return Object.assign(new AuthStatusModel(), { enabled: this.auth.isEnabled() });
  }

  @Public()
  @Mutation(() => LoginResultModel, { name: 'login' })
  login(@Args('input') input: LoginInput): LoginResultModel {
    const result = this.auth.login(input.username, input.password);
    return Object.assign(new LoginResultModel(), {
      token: result.token,
      user: AuthUserModel.from(result.user),
    });
  }

  @Query(() => AuthUserModel, { name: 'me', nullable: true })
  me(@CurrentUser() user: AuthUser | undefined): AuthUserModel | null {
    return user ? AuthUserModel.from(user) : null;
  }
}

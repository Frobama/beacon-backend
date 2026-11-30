import { Field, InputType, ObjectType } from '@nestjs/graphql';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ALL_ROLES, type AuthUser } from '../auth.types.js';

@ObjectType('AuthUser')
export class AuthUserModel {
  @Field()
  username: string;

  @Field()
  displayName: string;

  @Field(() => [String])
  roles: string[];

  static from(user: AuthUser): AuthUserModel {
    return Object.assign(new AuthUserModel(), {
      username: user.username,
      displayName: user.displayName,
      roles: [...user.roles],
    });
  }
}

@ObjectType('LoginResult')
export class LoginResultModel {
  @Field()
  token: string;

  @Field(() => AuthUserModel)
  user: AuthUserModel;
}

@ObjectType('AuthStatus')
export class AuthStatusModel {
  @Field()
  enabled: boolean;

  @Field(() => [String])
  roles: string[] = [...ALL_ROLES];
}

@InputType('LoginInput')
export class LoginInput {
  @Field()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  username: string;

  @Field()
  @IsString()
  @IsNotEmpty()
  @MaxLength(256)
  password: string;
}

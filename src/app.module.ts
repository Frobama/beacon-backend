import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { GraphQLModule } from '@nestjs/graphql';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthModule } from './auth/auth.module.js';
import { RolesGuard } from './auth/roles.guard.js';
import { HealthController } from './health/health.controller.js';
import { IncidentsModule } from './incidents/incidents.module.js';
import { McpModule } from './mcp/mcp.module.js';
import { NatsModule } from './nats/nats.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PostmortemsModule } from './postmortems/postmortems.module.js';
import { RunbooksModule } from './runbooks/runbooks.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: true,
      sortSchema: true,
      subscriptions: { 'graphql-ws': true },
      // Normalise the context for both transports: HTTP provides `req`, while
      // graphql-ws provides `connectionParams`/`extra`. The auth guard reads
      // the bearer token from whichever is present.
      context: (ctx: Record<string, unknown>) => {
        const req = (ctx?.['req'] as unknown) ??
          ((ctx?.['extra'] as { request?: unknown } | undefined)?.request);
        return { ...(ctx ?? {}), req };
      },
    }),
    AuthModule,
    IncidentsModule,
    McpModule,
    NatsModule,
    NotificationsModule,
    PostmortemsModule,
    RunbooksModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}

import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { HealthController } from './health/health.controller.js';
import { IncidentsModule } from './incidents/incidents.module.js';
import { McpModule } from './mcp/mcp.module.js';
import { NatsModule } from './nats/nats.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PostmortemsModule } from './postmortems/postmortems.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      autoSchemaFile: true,
      sortSchema: true,
      subscriptions: { 'graphql-ws': true },
    }),
    IncidentsModule,
    McpModule,
    NatsModule,
    NotificationsModule,
    PostmortemsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

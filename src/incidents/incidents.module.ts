import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module.js';
import { McpModule } from '../mcp/mcp.module.js';
import { PostmortemsModule } from '../postmortems/postmortems.module.js';
import { IncidentsGrpcModule } from './incidents-grpc.module.js';
import { IncidentsResolver } from './incidents.resolver.js';

@Module({
  imports: [IncidentsGrpcModule, AlertsModule, McpModule, PostmortemsModule],
  providers: [IncidentsResolver],
})
export class IncidentsModule {}

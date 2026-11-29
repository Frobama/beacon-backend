import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module.js';
import { IncidentsGrpcModule } from '../incidents/incidents-grpc.module.js';
import { McpService } from './mcp.service.js';

@Module({
  imports: [IncidentsGrpcModule, AlertsModule],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}

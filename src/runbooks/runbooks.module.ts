import { Module } from '@nestjs/common';
import { IncidentsGrpcModule } from '../incidents/incidents-grpc.module.js';
import { RunbookEventsService } from './runbook-events.service.js';
import { RunbookExecutionsService } from './runbook-executions.service.js';
import { RunbookMcpClient } from './runbook-mcp.client.js';
import { RunbooksResolver } from './runbooks.resolver.js';
import { RunbooksService } from './runbooks.service.js';

@Module({
  imports: [IncidentsGrpcModule],
  providers: [
    RunbookExecutionsService,
    RunbookMcpClient,
    RunbooksService,
    RunbookEventsService,
    RunbooksResolver,
  ],
})
export class RunbooksModule {}

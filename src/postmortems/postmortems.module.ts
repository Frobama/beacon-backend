import { Module } from '@nestjs/common';
import { IncidentsGrpcModule } from '../incidents/incidents-grpc.module.js';
import { McpModule } from '../mcp/mcp.module.js';
import { PostmortemsResolver } from './postmortems.resolver.js';
import { PostmortemsService } from './postmortems.service.js';

@Module({
  imports: [IncidentsGrpcModule, McpModule],
  providers: [PostmortemsService, PostmortemsResolver],
  exports: [PostmortemsService],
})
export class PostmortemsModule {}

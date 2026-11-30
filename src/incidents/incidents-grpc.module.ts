import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientsModule, Transport } from '@nestjs/microservices';
import { join } from 'path';
import { BEACON_INCIDENTS_V1_PACKAGE_NAME } from '../gen/beacon/incidents/v1/incidents.js';
import { INCIDENTS_GRPC_CLIENT } from './incidents.constants.js';
import { IncidentsEventsService } from './incidents-events.service.js';
import { IncidentsService } from './incidents.service.js';

@Module({
  imports: [
    ClientsModule.registerAsync([
      {
        name: INCIDENTS_GRPC_CLIENT,
        inject: [ConfigService],
        useFactory: (config: ConfigService) => {
          const protoRoot = join(process.cwd(), 'proto');
          return {
            transport: Transport.GRPC,
            options: {
              url: config.get<string>('INCIDENTS_GRPC_URL', 'localhost:9090'),
              package: BEACON_INCIDENTS_V1_PACKAGE_NAME,
              protoPath: join(protoRoot, 'beacon/incidents/v1/incidents.proto'),
              loader: {
                includeDirs: [protoRoot],
                keepCase: false,
                longs: Number,
                // Nest passes `loader` straight to proto-loader, whose default
                // for `enums` is `String`. Our mappers (and the generated
                // ts-proto types) use the numeric enum values, so make it
                // explicit to keep the wire representation consistent.
                enums: Number,
                defaults: true,
              },
            },
          };
        },
      },
    ]),
  ],
  providers: [IncidentsService, IncidentsEventsService],
  exports: [ClientsModule, IncidentsService, IncidentsEventsService],
})
export class IncidentsGrpcModule {}

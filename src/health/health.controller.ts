import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { NatsService } from '../nats/nats.service.js';

@Controller()
export class HealthController {
  constructor(private readonly nats: NatsService) {}

  @Get('livez')
  liveness() {
    return { status: 'ok' };
  }

  @Get('readyz')
  readiness() {
    if (!this.nats.isReady()) {
      throw new ServiceUnavailableException('NATS is not connected');
    }
    return { status: 'ok' };
  }
}

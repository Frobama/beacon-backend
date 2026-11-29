import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('reports liveness without checking dependencies', () => {
    const controller = new HealthController({ isReady: () => false } as never);
    expect(controller.liveness()).toEqual({ status: 'ok' });
  });

  it('reports readiness only when NATS is connected', () => {
    const controller = new HealthController({ isReady: () => true } as never);
    expect(controller.readiness()).toEqual({ status: 'ok' });
  });

  it('returns a service unavailable error when NATS is disconnected', () => {
    const controller = new HealthController({ isReady: () => false } as never);
    expect(() => controller.readiness()).toThrow(ServiceUnavailableException);
  });
});

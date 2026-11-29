import { Logger } from '@nestjs/common';
import { jest } from '@jest/globals';
import type { Msg } from '@nats-io/transport-node';
import { NatsService } from '../nats/nats.service.js';
import { IncidentModel } from './models/incident.model.js';
import { INCIDENT_EVENT_SUBJECTS } from './incidents-events.mapper.js';
import { IncidentsEventsService } from './incidents-events.service.js';
import { IncidentsService } from './incidents.service.js';

class TestSubscription {
  private readonly queue: Msg[] = [];
  private waiting?: (result: IteratorResult<Msg>) => void;
  private stopped = false;

  [Symbol.asyncIterator]() {
    return this;
  }

  next(): Promise<IteratorResult<Msg>> {
    const message = this.queue.shift();
    if (message) return Promise.resolve({ value: message, done: false });
    if (this.stopped) return Promise.resolve({ value: undefined, done: true });
    return new Promise((resolve) => {
      this.waiting = resolve;
    });
  }

  push(message: Msg) {
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = undefined;
      resolve({ value: message, done: false });
      return;
    }
    this.queue.push(message);
  }

  async drain() {
    this.stopped = true;
    this.waiting?.({ value: undefined, done: true });
  }

  unsubscribe() {}
  isDraining() {
    return this.stopped;
  }
  closed = Promise.resolve();
}

const incident = {
  id: 'incident-1',
  title: 'API down',
  service: 'api',
  status: 'TRIGGERED',
  severity: 'HIGH',
} as IncidentModel;

function eventMessage() {
  return {
    string: () =>
      JSON.stringify({
        eventId: 'event-1',
        occurredAt: '2026-01-01T00:00:00Z',
        incidentId: incident.id,
        title: incident.title,
        service: incident.service,
        severity: 'SEVERITY_HIGH',
      }),
  } as Msg;
}

describe('IncidentsEventsService', () => {
  it('subscribes to every event and publishes complete incidents', async () => {
    const subscriptions = new Map(
      INCIDENT_EVENT_SUBJECTS.map((subject) => [subject, new TestSubscription()]),
    );
    const subscribe = jest.fn((subject: string) => subscriptions.get(subject as never));
    const get = jest.fn().mockResolvedValue(incident);
    const nats = { subscribe } as unknown as NatsService;
    const incidents = { get } as unknown as IncidentsService;
    const service = new IncidentsEventsService(nats, incidents);
    service.onModuleInit();

    expect(subscribe).toHaveBeenCalledTimes(INCIDENT_EVENT_SUBJECTS.length);
    const iterator = service.iterator('incidentOpened');
    const result = iterator.next();
    subscriptions.get('incident.opened')!.push(eventMessage());

    await expect(result).resolves.toMatchObject({
      value: { incident },
      done: false,
    });
    expect(get).toHaveBeenCalledWith(incident.id);

    await iterator.return?.();
    await service.onModuleDestroy();
  });

  it('logs gRPC failures and keeps consuming events', async () => {
    const subscriptions = new Map(
      INCIDENT_EVENT_SUBJECTS.map((subject) => [subject, new TestSubscription()]),
    );
    const subscribe = jest.fn((subject: string) => subscriptions.get(subject as never));
    const get = jest.fn().mockRejectedValue(new Error('gRPC down'));
    const incidents = { get } as unknown as IncidentsService;
    const nats = { subscribe } as unknown as NatsService;
    const logError = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const service = new IncidentsEventsService(nats, incidents);
    service.onModuleInit();

    subscriptions.get('incident.opened')!.push(eventMessage());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(logError).toHaveBeenCalledWith(
      'Could not publish incident.opened event',
      expect.any(Error),
    );
    expect(get).toHaveBeenCalledWith(incident.id);
    expect(subscribe).toHaveBeenCalledTimes(INCIDENT_EVENT_SUBJECTS.length);

    logError.mockRestore();
    await service.onModuleDestroy();
  });
});

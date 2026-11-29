import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PubSub } from 'graphql-subscriptions';
import type { Subscription } from '@nats-io/transport-node';
import { NatsService } from '../nats/nats.service.js';
import { IncidentModel } from './models/incident.model.js';
import {
  INCIDENT_EVENT_SUBJECTS,
  IncidentEventSubject,
  mapIncidentEvent,
} from './incidents-events.mapper.js';
import { IncidentsService } from './incidents.service.js';

type IncidentSubscriptionPayload = { incident: IncidentModel };
type SubscriptionTopic = 'incidentOpened' | 'incidentUpdated';

@Injectable()
export class IncidentsEventsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IncidentsEventsService.name);
  private readonly pubSub = new PubSub();
  private readonly subscriptions: Subscription[] = [];

  constructor(
    private readonly nats: NatsService,
    private readonly incidents: IncidentsService,
  ) {}

  onModuleInit(): void {
    for (const subject of INCIDENT_EVENT_SUBJECTS) {
      const subscription = this.nats.subscribe(subject);
      this.subscriptions.push(subscription);
      void this.consume(subject, subscription);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(this.subscriptions.map((subscription) => subscription.drain()));
  }

  iterator(topic: SubscriptionTopic) {
    return this.pubSub.asyncIterableIterator<IncidentSubscriptionPayload>(topic);
  }

  private async consume(subject: IncidentEventSubject, subscription: Subscription): Promise<void> {
    try {
      for await (const message of subscription) {
        await this.publishIncident(subject, message.string());
      }
    } catch (error) {
      this.logger.error(`NATS subscription ${subject} stopped`, error);
    }
  }

  private async publishIncident(subject: IncidentEventSubject, payload: string): Promise<void> {
    try {
      const event = mapIncidentEvent(subject, JSON.parse(payload) as unknown);
      if (subject === 'escalation.triggered' || subject === 'notification.sent') {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }

      const incident = await this.incidents.get(event.incidentId);
      if (!incident) throw new Error(`Incident ${event.incidentId} was not found`);

      const result = { incident };
      await this.pubSub.publish('incidentUpdated', result);
      if (subject === 'incident.opened') await this.pubSub.publish('incidentOpened', result);
    } catch (error) {
      this.logger.error(`Could not publish ${subject} event`, error);
    }
  }
}

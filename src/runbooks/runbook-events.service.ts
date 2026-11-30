import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PubSub } from 'graphql-subscriptions';
import type { Subscription } from '@nats-io/transport-node';
import { NatsService } from '../nats/nats.service.js';
import { RunbookExecutionModel } from './models/runbook.model.js';
import {
  mapRunbookEvent,
  RUNBOOK_EVENT_SUBJECTS,
  type RunbookEventSubject,
} from './runbook-events.mapper.js';
import { RunbookExecutionsService } from './runbook-executions.service.js';

type RunbookSubscriptionPayload = { runbookExecutionUpdated: RunbookExecutionModel };
type SubscriptionTopic = 'runbookExecutionUpdated';

/**
 * Feeds the `runbookExecutionUpdated` GraphQL subscription from the `runbook.*`
 * NATS events published by the incidents service after each commit.
 */
@Injectable()
export class RunbookEventsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RunbookEventsService.name);
  private readonly pubSub = new PubSub();
  private readonly subscriptions: Subscription[] = [];

  constructor(
    private readonly nats: NatsService,
    private readonly executions: RunbookExecutionsService,
  ) {}

  onModuleInit(): void {
    for (const subject of RUNBOOK_EVENT_SUBJECTS) {
      const subscription = this.nats.subscribe(subject);
      this.subscriptions.push(subscription);
      void this.consume(subject, subscription);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(this.subscriptions.map((subscription) => subscription.drain()));
  }

  iterator(topic: SubscriptionTopic) {
    return this.pubSub.asyncIterableIterator<RunbookSubscriptionPayload>(topic);
  }

  private async consume(
    subject: RunbookEventSubject,
    subscription: Subscription,
  ): Promise<void> {
    try {
      for await (const message of subscription) {
        await this.publish(subject, message.string());
      }
    } catch (error) {
      this.logger.error(`NATS subscription ${subject} stopped`, error);
    }
  }

  private async publish(subject: RunbookEventSubject, payload: string): Promise<void> {
    try {
      const event = mapRunbookEvent(subject, JSON.parse(payload) as unknown);
      const execution = await this.executions.get(event.executionId);
      await this.pubSub.publish('runbookExecutionUpdated', {
        runbookExecutionUpdated: execution,
      });
    } catch (error) {
      this.logger.error(`Could not publish ${subject} event`, error);
    }
  }
}

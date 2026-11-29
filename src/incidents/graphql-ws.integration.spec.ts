import {
  Args,
  Field,
  ID,
  ObjectType,
  Query,
  Resolver,
  Subscription,
} from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { GraphQLModule } from '@nestjs/graphql';
import { Test } from '@nestjs/testing';
import { PubSub } from 'graphql-subscriptions';
import { createClient } from 'graphql-ws';
import WebSocket from 'ws';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

@ObjectType()
class LiveIncident {
  @Field(() => ID)
  id!: string;

  @Field()
  title!: string;
}

const pubSub = new PubSub();

@Resolver(() => LiveIncident)
class LiveIncidentResolver {
  @Query(() => String)
  ping() {
    return 'pong';
  }

  @Subscription(() => LiveIncident, { name: 'incidentOpened' })
  incidentOpened() {
    return pubSub.asyncIterableIterator<LiveIncident>('incidentOpened');
  }

  @Subscription(() => LiveIncident, {
    name: 'incidentUpdated',
    filter: (
      payload: { incidentUpdated: LiveIncident },
      variables: { id?: string },
    ) => !variables.id || payload.incidentUpdated.id === variables.id,
  })
  incidentUpdated(@Args('id', { type: () => ID, nullable: true }) _id?: string) {
    return pubSub.asyncIterableIterator<{ incidentUpdated: LiveIncident }>('incidentUpdated');
  }
}

describe('GraphQL WebSocket subscription', () => {
  it('delivers an event to a graphql-ws client', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        GraphQLModule.forRoot<ApolloDriverConfig>({
          driver: ApolloDriver,
          autoSchemaFile: true,
          subscriptions: { 'graphql-ws': true },
        }),
      ],
      providers: [LiveIncidentResolver],
    }).compile();
    const app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');

    const address = (app.getHttpServer() as Server).address() as AddressInfo;
    const client = createClient({
      url: `ws://127.0.0.1:${address.port}/graphql`,
      webSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket,
    });
    const openedIterator = client.iterate({
      query: 'subscription { incidentOpened { id title } }',
    });
    const filteredIterator = client.iterate({
      query: 'subscription { incidentUpdated(id: "target") { id title } }',
    });

    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      await pubSub.publish('incidentOpened', {
        incidentOpened: { id: 'incident-1', title: 'API down' },
      });
      const opened = await nextWithTimeout(openedIterator);
      expect(opened).toMatchObject({
        value: { data: { incidentOpened: { id: 'incident-1', title: 'API down' } } },
        done: false,
      });

      await pubSub.publish('incidentUpdated', {
        incidentUpdated: { id: 'other', title: 'Other incident' },
      });
      await pubSub.publish('incidentUpdated', {
        incidentUpdated: { id: 'target', title: 'Target incident' },
      });
      const updated = await nextWithTimeout(filteredIterator);
      expect(updated).toMatchObject({
        value: { data: { incidentUpdated: { id: 'target', title: 'Target incident' } } },
        done: false,
      });
    } finally {
      await openedIterator.return?.();
      await filteredIterator.return?.();
      await client.dispose();
      await app.close();
    }
  }, 10_000);
});

async function nextWithTimeout<T>(iterator: AsyncIterableIterator<T>): Promise<IteratorResult<T>> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      iterator.next(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('GraphQL subscription timed out')), 3000);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

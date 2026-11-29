import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { connect, type NatsConnection, type Subscription } from '@nats-io/transport-node';
import { NatsRequestError } from './nats.errors.js';

@Injectable()
export class NatsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NatsService.name);
  private connection?: NatsConnection;
  private connected = false;

  async onModuleInit(): Promise<void> {
    this.connection = await connect({
      servers: process.env.NATS_URL ?? 'nats://localhost:4222',
      name: 'beacon-backend',
      maxReconnectAttempts: -1,
      reconnectTimeWait: 1000,
    });
    this.connected = true;
    void this.monitorConnectionStatus(this.connection);
  }

  async onModuleDestroy(): Promise<void> {
    this.connected = false;
    await this.connection?.drain();
  }

  isReady(): boolean {
    return (
      this.connected &&
      !!this.connection &&
      !this.connection.isClosed() &&
      !this.connection.isDraining()
    );
  }

  subscribe(subject: string): Subscription {
    if (!this.connection) throw new Error('NATS connection is not ready');
    return this.connection.subscribe(subject);
  }

  async request<T>(subject: string, payload: unknown = {}, timeoutMs = 3000): Promise<T> {
    if (!this.connection) throw new Error('NATS connection is not ready');
    const reply = await this.connection.request(subject, JSON.stringify(payload), { timeout: timeoutMs });
    const code = reply.headers?.get('Beacon-Error-Code') ?? '';
    if (code) {
      throw new NatsRequestError(code, reply.headers?.get('Beacon-Error-Message') ?? 'NATS request failed');
    }
    const body = reply.string();
    return (body ? JSON.parse(body) : {}) as T;
  }

  private async monitorConnectionStatus(connection: NatsConnection): Promise<void> {
    try {
      for await (const status of connection.status()) {
        if (status.type === 'disconnect' || status.type === 'reconnecting') {
          this.connected = false;
        } else if (status.type === 'reconnect') {
          this.connected = true;
        } else if (status.type === 'close') {
          this.connected = false;
          return;
        }
      }
      this.connected = false;
    } catch (error) {
      this.connected = false;
      this.logger.error('NATS connection status monitoring stopped', error);
    }
  }
}

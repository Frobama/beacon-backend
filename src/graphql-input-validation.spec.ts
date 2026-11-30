import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { LoginInput } from './auth/models/auth.model.js';
import {
  RequestRunbookInput,
  RunbookParamInput,
} from './runbooks/models/runbook.model.js';

/**
 * Regression guard for the global `ValidationPipe({ whitelist: true })`.
 *
 * A GraphQL input class with no class-validator decorators has no whitelisted
 * properties, so the pipe strips every field and hands the resolver `{}`. That
 * silently broke `login` and `requestRunbook`. These tests assert that the DTOs
 * keep their fields (and nested params) through the exact pipe configured in
 * `main.ts`.
 */
const pipe = new ValidationPipe({ whitelist: true, transform: true });

describe('GraphQL input validation', () => {
  it('preserves LoginInput fields through the global ValidationPipe', async () => {
    const out = await pipe.transform(
      { username: 'operator', password: 'operator' },
      { type: 'body', metatype: LoginInput },
    );

    expect(out).toBeInstanceOf(LoginInput);
    expect(out).toMatchObject({ username: 'operator', password: 'operator' });
  });

  it('rejects a LoginInput without a password', async () => {
    await expect(
      pipe.transform(
        { username: 'operator' },
        { type: 'body', metatype: LoginInput },
      ),
    ).rejects.toThrow();
  });

  it('preserves nested RequestRunbookInput params', async () => {
    const out = await pipe.transform(
      {
        incidentId: 'inc-1',
        runbookId: 'restart_deployment',
        params: [{ key: 'namespace', value: 'demo-apps' }],
      },
      { type: 'body', metatype: RequestRunbookInput },
    );

    expect(out).toBeInstanceOf(RequestRunbookInput);
    expect(out.params).toHaveLength(1);
    expect(out.params[0]).toBeInstanceOf(RunbookParamInput);
    expect(out).toMatchObject({
      incidentId: 'inc-1',
      runbookId: 'restart_deployment',
      params: [{ key: 'namespace', value: 'demo-apps' }],
    });
  });
});

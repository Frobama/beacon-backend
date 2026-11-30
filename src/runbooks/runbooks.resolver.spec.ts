import { jest } from '@jest/globals';
import { UnauthorizedException } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.types.js';
import { RiskLevel } from '../incidents/models/diagnosis.model.js';
import {
  RunbookExecutionModel,
  RunbookExecutionStatus,
} from './models/runbook.model.js';
import { RunbookEventsService } from './runbook-events.service.js';
import { RunbooksService } from './runbooks.service.js';
import { RunbooksResolver } from './runbooks.resolver.js';

const operator: AuthUser = { username: 'ana', displayName: 'Ana', roles: ['operator'] };
const approver: AuthUser = { username: 'bob', displayName: 'Bob', roles: ['approver'] };

function makeExecution(): RunbookExecutionModel {
  return Object.assign(new RunbookExecutionModel(), {
    id: 'exec-1',
    incidentId: 'inc-1',
    runbookId: 'restart_deployment',
    params: [],
    risk: RiskLevel.MEDIUM,
    status: RunbookExecutionStatus.PENDING_APPROVAL,
  });
}

function makeResolver() {
  const service = {
    catalog: jest.fn().mockResolvedValue([]),
    executionsForIncident: jest.fn().mockResolvedValue([makeExecution()]),
    pendingApprovals: jest.fn().mockResolvedValue([makeExecution()]),
    request: jest.fn().mockResolvedValue(makeExecution()),
    approve: jest.fn().mockResolvedValue(makeExecution()),
    reject: jest.fn().mockResolvedValue(makeExecution()),
  };
  const events = {
    iterator: jest.fn().mockReturnValue('iterator'),
  };
  const resolver = new RunbooksResolver(
    service as unknown as RunbooksService,
    events as unknown as RunbookEventsService,
  );
  return { resolver, service, events };
}

describe('RunbooksResolver', () => {
  it('delegates the catalog query', async () => {
    const { resolver, service } = makeResolver();
    await resolver.runbooks();
    expect(service.catalog).toHaveBeenCalled();
  });

  it('delegates the executions query', async () => {
    const { resolver, service } = makeResolver();
    await resolver.runbookExecutions('inc-1');
    expect(service.executionsForIncident).toHaveBeenCalledWith('inc-1');
  });

  it('delegates the pending approvals query', async () => {
    const { resolver, service } = makeResolver();
    await resolver.pendingApprovals();
    expect(service.pendingApprovals).toHaveBeenCalled();
  });

  it('requests a runbook as the authenticated operator', async () => {
    const { resolver, service } = makeResolver();
    const input = { incidentId: 'inc-1', runbookId: 'restart_deployment', params: [] };
    await resolver.requestRunbook(input, operator);
    expect(service.request).toHaveBeenCalledWith(input, operator);
  });

  it('approves and rejects as the authenticated approver', async () => {
    const { resolver, service } = makeResolver();
    await resolver.approveRunbook('exec-1', approver);
    expect(service.approve).toHaveBeenCalledWith('exec-1', approver);
    await resolver.rejectRunbook('exec-1', 'too risky', approver);
    expect(service.reject).toHaveBeenCalledWith('exec-1', 'too risky', approver);
  });

  it('refuses mutations without an authenticated user', () => {
    const { resolver, service } = makeResolver();
    expect(() =>
      resolver.requestRunbook(
        { incidentId: 'inc-1', runbookId: 'restart_deployment', params: [] },
        undefined,
      ),
    ).toThrow(UnauthorizedException);
    expect(() => resolver.approveRunbook('exec-1', undefined)).toThrow(UnauthorizedException);
    expect(() => resolver.rejectRunbook('exec-1', 'no', undefined)).toThrow(UnauthorizedException);
    expect(service.request).not.toHaveBeenCalled();
  });

  it('returns the execution update iterator for the subscription', () => {
    const { resolver, events } = makeResolver();
    expect(resolver.runbookExecutionUpdated('inc-1')).toBe('iterator');
    expect(events.iterator).toHaveBeenCalledWith('runbookExecutionUpdated');
  });
});

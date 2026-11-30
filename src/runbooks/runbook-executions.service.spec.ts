import { jest } from '@jest/globals';
import { InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { status } from '@grpc/grpc-js';
import type { ClientGrpc } from '@nestjs/microservices';
import { of, throwError } from 'rxjs';
import { RiskLevel } from '../incidents/models/diagnosis.model.js';
import {
  RunbookExecution as ProtoRunbookExecution,
  RunbookExecutionStatus as ProtoStatus,
  RunbookRisk as ProtoRisk,
} from '../gen/beacon/incidents/v1/incidents.js';
import { RunbookExecutionsService } from './runbook-executions.service.js';
import { RunbookExecutionStatus } from './models/runbook.model.js';

function makeProto(overrides: Record<string, unknown> = {}): ProtoRunbookExecution {
  return {
    id: 'exec-1',
    incidentId: 'inc-1',
    runbookId: 'restart_deployment',
    params: { namespace: 'demo-apps' },
    risk: ProtoRisk.RUNBOOK_RISK_MEDIUM,
    status: ProtoStatus.RUNBOOK_EXECUTION_STATUS_PENDING_APPROVAL,
    requestedBy: 'ana',
    approvedBy: '',
    reason: '',
    resultSummary: '',
    requestedAt: { seconds: 1_700_000_000, nanos: 0 },
    approvedAt: { seconds: 0, nanos: 0 },
    startedAt: { seconds: 0, nanos: 0 },
    finishedAt: { seconds: 0, nanos: 0 },
    ...overrides,
  } as unknown as ProtoRunbookExecution;
}

type ClientMock = Record<string, jest.Mock>;

function makeService() {
  const client: ClientMock = {
    createRunbookExecution: jest.fn(),
    getRunbookExecution: jest.fn(),
    listRunbookExecutions: jest.fn(),
    approveRunbookExecution: jest.fn(),
    rejectRunbookExecution: jest.fn(),
    startRunbookExecution: jest.fn(),
    completeRunbookExecution: jest.fn(),
  };
  const grpc = { getService: () => client } as unknown as ClientGrpc;
  const service = new RunbookExecutionsService(grpc);
  service.onModuleInit();
  return { service, client };
}

describe('RunbookExecutionsService', () => {
  it('creates an execution and maps the proto response', async () => {
    const { service, client } = makeService();
    client.createRunbookExecution.mockReturnValue(of({ execution: makeProto() }));

    const model = await service.create({
      incidentId: 'inc-1',
      runbookId: 'restart_deployment',
      params: { namespace: 'demo-apps' },
      risk: RiskLevel.MEDIUM,
      requestedBy: 'ana',
    });

    expect(client.createRunbookExecution).toHaveBeenCalledWith({
      incidentId: 'inc-1',
      runbookId: 'restart_deployment',
      params: { namespace: 'demo-apps' },
      risk: ProtoRisk.RUNBOOK_RISK_MEDIUM,
      requestedBy: 'ana',
    });
    expect(model.id).toBe('exec-1');
    expect(model.risk).toBe(RiskLevel.MEDIUM);
    expect(model.status).toBe(RunbookExecutionStatus.PENDING_APPROVAL);
  });

  it('gets a single execution', async () => {
    const { service, client } = makeService();
    client.getRunbookExecution.mockReturnValue(of({ execution: makeProto() }));
    const model = await service.get('exec-1');
    expect(client.getRunbookExecution).toHaveBeenCalledWith({ id: 'exec-1' });
    expect(model.incidentId).toBe('inc-1');
  });

  it('lists executions with and without a status filter', async () => {
    const { service, client } = makeService();
    client.listRunbookExecutions.mockReturnValue(of({ executions: [makeProto()] }));

    const all = await service.list({ incidentId: 'inc-1' });
    expect(all).toHaveLength(1);
    expect(client.listRunbookExecutions).toHaveBeenCalledWith({
      incidentId: 'inc-1',
      status: ProtoStatus.RUNBOOK_EXECUTION_STATUS_UNSPECIFIED,
      pageSize: 100,
      pageToken: '',
    });

    await service.list({ status: RunbookExecutionStatus.SUCCEEDED });
    expect(client.listRunbookExecutions).toHaveBeenLastCalledWith(
      expect.objectContaining({
        status: ProtoStatus.RUNBOOK_EXECUTION_STATUS_SUCCEEDED,
      }),
    );
  });

  it('approves, rejects, starts and completes executions', async () => {
    const { service, client } = makeService();
    client.approveRunbookExecution.mockReturnValue(of({ execution: makeProto() }));
    client.rejectRunbookExecution.mockReturnValue(of({ execution: makeProto() }));
    client.startRunbookExecution.mockReturnValue(of({ execution: makeProto() }));
    client.completeRunbookExecution.mockReturnValue(of({ execution: makeProto() }));

    await service.approve('exec-1', 'bob');
    expect(client.approveRunbookExecution).toHaveBeenCalledWith({
      id: 'exec-1',
      approvedBy: 'bob',
    });

    await service.reject('exec-1', 'bob', 'too risky');
    expect(client.rejectRunbookExecution).toHaveBeenCalledWith({
      id: 'exec-1',
      rejectedBy: 'bob',
      reason: 'too risky',
    });

    await service.start('exec-1', 'bob');
    expect(client.startRunbookExecution).toHaveBeenCalledWith({ id: 'exec-1', actor: 'bob' });

    await service.complete({
      id: 'exec-1',
      success: true,
      resultSummary: 'done',
      actor: 'bob',
    });
    expect(client.completeRunbookExecution).toHaveBeenCalledWith({
      id: 'exec-1',
      success: true,
      resultSummary: 'done',
      actor: 'bob',
    });
  });

  it('rejects an empty response', async () => {
    const { service, client } = makeService();
    client.getRunbookExecution.mockReturnValue(of({}));
    await expect(service.get('exec-1')).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('translates gRPC errors into HTTP exceptions', async () => {
    const { service, client } = makeService();
    client.getRunbookExecution.mockReturnValue(
      throwError(() => ({ code: status.NOT_FOUND, details: 'execution not found' })),
    );
    await expect(service.get('exec-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});

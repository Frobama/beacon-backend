import { jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { BadRequestException } from '@nestjs/common';
import { RiskLevel } from '../incidents/models/diagnosis.model.js';
import type { AuthUser } from '../auth/auth.types.js';
import {
  RunbookExecutionModel,
  RunbookExecutionStatus,
  type RequestRunbookInput,
} from './models/runbook.model.js';
import { RunbookExecutionsService } from './runbook-executions.service.js';
import { RunbookMcpClient } from './runbook-mcp.client.js';
import { RunbooksService } from './runbooks.service.js';
import { verifyApprovalToken } from './approval-token.js';

const operator: AuthUser = { username: 'ana', displayName: 'Ana', roles: ['operator'] };
const approver: AuthUser = { username: 'bob', displayName: 'Bob', roles: ['approver'] };

type ExecutionsMock = {
  get: jest.Mock;
  create: jest.Mock;
  list: jest.Mock;
  approve: jest.Mock;
  reject: jest.Mock;
  start: jest.Mock;
  complete: jest.Mock;
};

type McpMock = {
  fetchCatalog: jest.Mock;
  execute: jest.Mock;
  isMockMode: jest.Mock;
};

function makeExecution(
  overrides: Partial<RunbookExecutionModel> = {},
): RunbookExecutionModel {
  return Object.assign(new RunbookExecutionModel(), {
    id: 'exec-1',
    incidentId: 'inc-1',
    runbookId: 'restart_deployment',
    params: [{ key: 'namespace', value: 'demo-apps' }, { key: 'deployment', value: 'demo-app' }],
    risk: RiskLevel.MEDIUM,
    status: RunbookExecutionStatus.PENDING_APPROVAL,
    requestedBy: 'ana',
    approvedBy: '',
    reason: '',
    resultSummary: '',
    requestedAt: new Date('2026-11-30T12:00:00.000Z'),
    approvedAt: null,
    startedAt: null,
    finishedAt: null,
    ...overrides,
  });
}

function makeConfig(env: Record<string, string> = {}): ConfigService {
  return {
    get: (key: string, def = '') => env[key] ?? def,
  } as unknown as ConfigService;
}

function makeService(env: Record<string, string> = {}) {
  const executions: ExecutionsMock = {
    get: jest.fn(),
    create: jest.fn(),
    list: jest.fn(),
    approve: jest.fn(),
    reject: jest.fn(),
    start: jest.fn(),
    complete: jest.fn(),
  };
  const mcp: McpMock = {
    fetchCatalog: jest.fn().mockResolvedValue(null),
    execute: jest.fn(),
    isMockMode: jest.fn().mockReturnValue(true),
  };
  const service = new RunbooksService(
    executions as unknown as RunbookExecutionsService,
    mcp as unknown as RunbookMcpClient,
    makeConfig(env),
  );
  return { service, executions, mcp };
}

describe('RunbooksService', () => {
  describe('catalog', () => {
    it('falls back to the local mirror when the MCP is unreachable', async () => {
      const { service } = makeService();
      const catalog = await service.catalog();
      expect(catalog.map((definition) => definition.id)).toContain('restart_deployment');
      expect(catalog).toHaveLength(4);
    });

    it('maps the MCP catalog when it is reachable', async () => {
      const { service, mcp } = makeService();
      mcp.fetchCatalog.mockResolvedValue({
        runbooks: [
          {
            id: 'restart_deployment',
            description: 'Restart',
            risk: 'MEDIUM',
            params: [
              {
                name: 'namespace',
                type: 'string',
                required: true,
                description: 'ns',
              },
            ],
            kubectl_equivalent: 'kubectl rollout restart',
          },
        ],
      });
      const catalog = await service.catalog();
      expect(catalog).toHaveLength(1);
      expect(catalog[0].id).toBe('restart_deployment');
      expect(catalog[0].risk).toBe(RiskLevel.MEDIUM);
      expect(catalog[0].params[0]).toMatchObject({ name: 'namespace', minimum: null });
      expect(catalog[0].requiresPreviousRevision).toBe(false);
    });
  });

  describe('request', () => {
    const input: RequestRunbookInput = {
      incidentId: 'inc-1',
      runbookId: 'restart_deployment',
      params: [
        { key: 'namespace', value: 'demo-apps' },
        { key: 'deployment', value: 'demo-app' },
      ],
    };

    it('validates the request and creates a pending execution', async () => {
      const { service, executions } = makeService();
      executions.create.mockResolvedValue(makeExecution());

      const created = await service.request(input, operator);

      expect(executions.create).toHaveBeenCalledWith({
        incidentId: 'inc-1',
        runbookId: 'restart_deployment',
        params: { namespace: 'demo-apps', deployment: 'demo-app' },
        risk: RiskLevel.MEDIUM,
        requestedBy: 'ana',
      });
      expect(created.status).toBe(RunbookExecutionStatus.PENDING_APPROVAL);
      expect(created.result).toBeNull();
    });

    it('rejects an unknown runbook without calling incidents', async () => {
      const { service, executions } = makeService();
      await expect(
        service.request({ ...input, runbookId: 'rm_rf' }, operator),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(executions.create).not.toHaveBeenCalled();
    });

    it('rejects invalid parameters without calling incidents', async () => {
      const { service, executions } = makeService();
      await expect(
        service.request(
          { ...input, params: [{ key: 'namespace', value: 'demo-apps' }] },
          operator,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(executions.create).not.toHaveBeenCalled();
    });
  });

  describe('queries', () => {
    it('lists executions for an incident', async () => {
      const { service, executions } = makeService();
      executions.list.mockResolvedValue([makeExecution()]);
      const list = await service.executionsForIncident('inc-1');
      expect(executions.list).toHaveBeenCalledWith({ incidentId: 'inc-1' });
      expect(list).toHaveLength(1);
    });

    it('lists only pending approvals', async () => {
      const { service, executions } = makeService();
      executions.list.mockResolvedValue([makeExecution()]);
      const list = await service.pendingApprovals();
      expect(executions.list).toHaveBeenCalledWith({
        status: RunbookExecutionStatus.PENDING_APPROVAL,
      });
      expect(list).toHaveLength(1);
    });
  });

  describe('reject', () => {
    it('delegates to incidents with the approver and reason', async () => {
      const { service, executions } = makeService();
      executions.reject.mockResolvedValue(
        makeExecution({ status: RunbookExecutionStatus.REJECTED, reason: 'no' }),
      );
      const rejected = await service.reject('exec-1', 'no', approver);
      expect(executions.reject).toHaveBeenCalledWith('exec-1', 'bob', 'no');
      expect(rejected.status).toBe(RunbookExecutionStatus.REJECTED);
    });
  });

  describe('approve', () => {
    it('wins the transition, signs a token, executes and records success', async () => {
      const { service, executions, mcp } = makeService();
      executions.get.mockResolvedValue(makeExecution());
      executions.approve.mockResolvedValue(
        makeExecution({ status: RunbookExecutionStatus.APPROVED }),
      );
      executions.start.mockResolvedValue(
        makeExecution({ status: RunbookExecutionStatus.RUNNING }),
      );
      mcp.execute.mockResolvedValue({
        execution_id: 'exec-1',
        runbook_id: 'restart_deployment',
        success: true,
        status_before: '1/2 ready',
        status_after: '2/2 ready',
        summary: 'Rollout complete',
        verification: { passed: true, details: 'all pods ready' },
        dry_run: false,
        duration_ms: 150,
      });
      executions.complete.mockImplementation(
        async (input: { id: string; success: boolean; resultSummary: string }) =>
          makeExecution({
            id: input.id,
            status: input.success
              ? RunbookExecutionStatus.SUCCEEDED
              : RunbookExecutionStatus.FAILED,
            resultSummary: input.resultSummary,
          }),
      );

      const result = await service.approve('exec-1', approver);

      expect(executions.approve).toHaveBeenCalledWith('exec-1', 'bob');
      expect(executions.start).toHaveBeenCalledWith('exec-1', 'bob');
      expect(executions.complete).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'exec-1', success: true }),
      );
      expect(result.status).toBe(RunbookExecutionStatus.SUCCEEDED);
      expect(result.result?.success).toBe(true);
      expect(result.result?.verification.passed).toBe(true);
      expect(result.resultSummary).toContain('verificación: OK');

      const request = mcp.execute.mock.calls[0][0] as {
        approval_token: string;
        params: Record<string, string>;
      };
      const payload = verifyApprovalToken(request.approval_token, 'beacon-dev-approval-secret');
      expect(payload.execution_id).toBe('exec-1');
      expect(payload.incident_id).toBe('inc-1');
      expect(payload.runbook_id).toBe('restart_deployment');
      expect(payload.requested_by).toBe('ana');
      expect(payload.approved_by).toBe('bob');
      expect(payload.params).toEqual({ namespace: 'demo-apps', deployment: 'demo-app' });
    });

    it('marks the execution as failed when the MCP throws', async () => {
      const { service, executions, mcp } = makeService();
      executions.get
        .mockResolvedValueOnce(makeExecution())
        .mockResolvedValueOnce(makeExecution({ status: RunbookExecutionStatus.FAILED }));
      executions.approve.mockResolvedValue(makeExecution({ status: RunbookExecutionStatus.APPROVED }));
      executions.start.mockResolvedValue(makeExecution({ status: RunbookExecutionStatus.RUNNING }));
      mcp.execute.mockRejectedValue(new Error('MCP down'));
      executions.complete.mockResolvedValue(makeExecution({ status: RunbookExecutionStatus.FAILED }));

      const result = await service.approve('exec-1', approver);

      expect(executions.complete).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'exec-1', success: false }),
      );
      expect(executions.complete.mock.calls[0][0].resultSummary).toContain('MCP down');
      expect(result.status).toBe(RunbookExecutionStatus.FAILED);
    });

    it('still returns a failed model when marking failed also fails', async () => {
      const { service, executions, mcp } = makeService();
      executions.get
        .mockResolvedValueOnce(makeExecution())
        .mockRejectedValueOnce(new Error('incidents down'));
      executions.approve.mockResolvedValue(makeExecution({ status: RunbookExecutionStatus.APPROVED }));
      executions.start.mockResolvedValue(makeExecution({ status: RunbookExecutionStatus.RUNNING }));
      mcp.execute.mockRejectedValue(new Error('MCP down'));
      executions.complete.mockRejectedValue(new Error('complete failed'));

      const result = await service.approve('exec-1', approver);
      expect(result.status).toBe(RunbookExecutionStatus.FAILED);
    });

    it('honours a custom approval secret and TTL', async () => {
      const { service, executions, mcp } = makeService({
        MCP_APPROVAL_SECRET: 'custom-secret',
        RUNBOOK_APPROVAL_TOKEN_TTL_SECONDS: '60',
      });
      executions.get.mockResolvedValue(makeExecution());
      executions.approve.mockResolvedValue(makeExecution({ status: RunbookExecutionStatus.APPROVED }));
      executions.start.mockResolvedValue(makeExecution({ status: RunbookExecutionStatus.RUNNING }));
      mcp.execute.mockResolvedValue({
        execution_id: 'exec-1',
        runbook_id: 'restart_deployment',
        success: true,
        status_before: '',
        status_after: '',
        summary: 'ok',
        verification: { passed: true, details: '' },
        dry_run: true,
        duration_ms: 1,
      });
      executions.complete.mockResolvedValue(makeExecution({ status: RunbookExecutionStatus.SUCCEEDED }));

      await service.approve('exec-1', approver);

      const request = mcp.execute.mock.calls[0][0] as { approval_token: string };
      const payload = verifyApprovalToken(request.approval_token, 'custom-secret');
      expect(payload.exp - payload.iat).toBe(60);
    });
  });
});

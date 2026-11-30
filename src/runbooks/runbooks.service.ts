import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUser } from '../auth/auth.types.js';
import { RiskLevel } from '../incidents/models/diagnosis.model.js';
import { signApprovalToken } from './approval-token.js';
import {
  RunbookDefinitionModel,
  RunbookExecutionModel,
  RunbookExecutionStatus,
  RunbookParamModel,
  RunbookResultModel,
  RunbookVerificationModel,
  type RequestRunbookInput,
} from './models/runbook.model.js';
import {
  getRunbookDefinition,
  runbookDefinitions,
  validateRunbookParams,
} from './runbook-catalog.js';
import { paramsToRecord } from './runbook.mapper.js';
import { RunbookExecutionsService } from './runbook-executions.service.js';
import {
  RunbookMcpClient,
  type RunbookExecutionResultWire,
} from './runbook-mcp.client.js';

const DEFAULT_APPROVAL_TTL_SECONDS = 120;

/**
 * Orchestrates the runbook lifecycle: request (operator), approve/reject
 * (approver) and the actual execution.
 *
 * Approval is the only path that mutates the cluster, and it always follows the
 * same order: win the APPROVED -> RUNNING transition in incidents, sign a
 * short-lived single-use token, call the MCP, then record the outcome. If the
 * MCP fails or times out the execution is completed as failed rather than left
 * hanging.
 */
@Injectable()
export class RunbooksService {
  private readonly logger = new Logger(RunbooksService.name);
  /** Structured MCP results, kept per process for the UI's before/after view. */
  private readonly results = new Map<string, RunbookResultModel>();

  constructor(
    private readonly executions: RunbookExecutionsService,
    private readonly mcp: RunbookMcpClient,
    private readonly config: ConfigService,
  ) {}

  /** Catalog from the MCP when reachable, otherwise the local mirror. */
  async catalog(): Promise<RunbookDefinitionModel[]> {
    const remote = await this.mcp.fetchCatalog();
    if (!remote) {
      return runbookDefinitions();
    }
    return remote.runbooks.map((definition) =>
      Object.assign(new RunbookDefinitionModel(), {
        id: definition.id,
        description: definition.description,
        risk: definition.risk as RiskLevel,
        params: definition.params.map((spec) => ({
          name: spec.name,
          type: spec.type,
          required: spec.required,
          description: spec.description,
          minimum: spec.minimum ?? null,
          maximum: spec.maximum ?? null,
          pattern: spec.pattern ?? null,
        })),
        kubectlEquivalent: definition.kubectl_equivalent,
        requiresPreviousRevision: definition.requires_previous_revision ?? false,
      }),
    );
  }

  async executionsForIncident(incidentId: string): Promise<RunbookExecutionModel[]> {
    const executions = await this.executions.list({ incidentId });
    return executions.map((execution) => this.decorate(execution));
  }

  async pendingApprovals(): Promise<RunbookExecutionModel[]> {
    const executions = await this.executions.list({
      status: RunbookExecutionStatus.PENDING_APPROVAL,
    });
    return executions.map((execution) => this.decorate(execution));
  }

  async request(
    input: RequestRunbookInput,
    user: AuthUser,
  ): Promise<RunbookExecutionModel> {
    const definition = getRunbookDefinition(input.runbookId);
    const params = validateRunbookParams(input.runbookId, paramsToRecord(input.params));
    const created = await this.executions.create({
      incidentId: input.incidentId,
      runbookId: input.runbookId,
      params,
      risk: definition.risk,
      requestedBy: user.username,
    });
    return this.decorate(created);
  }

  async reject(
    executionId: string,
    reason: string,
    user: AuthUser,
  ): Promise<RunbookExecutionModel> {
    const rejected = await this.executions.reject(executionId, user.username, reason);
    return this.decorate(rejected);
  }

  /**
   * Approves and runs an execution. Approval and the transition to RUNNING are
   * enforced by the incidents service; everything after that is best-effort
   * and always ends by completing the execution (success or failure).
   */
  async approve(
    executionId: string,
    user: AuthUser,
  ): Promise<RunbookExecutionModel> {
    const execution = await this.executions.get(executionId);
    const definition = getRunbookDefinition(execution.runbookId);
    const params = paramsToRecord(execution.params);

    // 1. Validate approval (four-eyes + expiry) and win the RUNNING transition.
    await this.executions.approve(executionId, user.username);
    await this.executions.start(executionId, user.username);

    // 2. Sign the short-lived, single-use approval token.
    const approvalToken = signApprovalToken(
      {
        executionId,
        incidentId: execution.incidentId,
        runbookId: execution.runbookId,
        params,
        requestedBy: execution.requestedBy,
        approvedBy: user.username,
        ttlSeconds: this.approvalTtlSeconds,
      },
      this.approvalSecret,
    );

    // 3. Execute through the MCP and record the outcome.
    try {
      const result = await this.mcp.execute({
        execution_id: executionId,
        incident_id: execution.incidentId,
        runbook_id: execution.runbookId,
        params,
        risk: definition.risk,
        approval_token: approvalToken,
      });
      this.results.set(executionId, toResultModel(result));
      const completed = await this.executions.complete({
        id: executionId,
        success: result.success,
        resultSummary: humanSummary(result),
        actor: user.username,
      });
      return this.decorate(completed);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Runbook ${executionId} failed during execution: ${message}`);
      try {
        await this.executions.complete({
          id: executionId,
          success: false,
          resultSummary: `Ejecución fallida: ${message}`,
          actor: user.username,
        });
      } catch (completeError) {
        this.logger.error(
          `Could not mark runbook ${executionId} as failed: ${String(completeError)}`,
        );
      }
      const refreshed = await this.executions.get(executionId).catch(() => null);
      return this.decorate(refreshed ?? { ...execution, status: RunbookExecutionStatus.FAILED });
    }
  }

  private decorate(execution: RunbookExecutionModel): RunbookExecutionModel {
    execution.result = this.results.get(execution.id) ?? null;
    return execution;
  }

  private get approvalSecret(): string {
    return (
      (this.config.get<string>('MCP_APPROVAL_SECRET', '') ?? '').trim() ||
      'beacon-dev-approval-secret'
    );
  }

  private get approvalTtlSeconds(): number {
    const raw = Number(this.config.get<string>('RUNBOOK_APPROVAL_TOKEN_TTL_SECONDS', ''));
    return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_APPROVAL_TTL_SECONDS;
  }
}

function toResultModel(result: RunbookExecutionResultWire): RunbookResultModel {
  return Object.assign(new RunbookResultModel(), {
    executionId: result.execution_id,
    runbookId: result.runbook_id,
    success: result.success,
    statusBefore: result.status_before,
    statusAfter: result.status_after,
    summary: result.summary,
    verification: Object.assign(new RunbookVerificationModel(), {
      passed: result.verification?.passed ?? false,
      details: result.verification?.details ?? '',
    }),
    dryRun: result.dry_run,
    durationMs: result.duration_ms,
  });
}

function humanSummary(result: RunbookExecutionResultWire): string {
  const verification = result.verification?.passed ? 'OK' : 'falló';
  return (
    `${result.summary} (antes: ${result.status_before}; después: ${result.status_after}; ` +
    `verificación: ${verification})`
  );
}

/** Re-exported for tests that build models by hand. */
export { RunbookParamModel };

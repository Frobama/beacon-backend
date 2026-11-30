import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RiskLevel } from '../incidents/models/diagnosis.model.js';

/** Wire shapes shared with beacon-mcp (`src/types.ts`). */
export interface RunbookCatalogWire {
  runbooks: {
    id: string;
    description: string;
    risk: RiskLevel;
    params: {
      name: string;
      type: 'string' | 'integer';
      required: boolean;
      description: string;
      minimum?: number;
      maximum?: number;
      pattern?: string;
    }[];
    kubectl_equivalent: string;
    requires_previous_revision?: boolean;
  }[];
}

export interface RunbookExecutionRequestWire {
  execution_id: string;
  incident_id: string;
  runbook_id: string;
  params: Record<string, string>;
  risk: RiskLevel;
  approval_token: string;
}

export interface RunbookExecutionResultWire {
  execution_id: string;
  runbook_id: string;
  success: boolean;
  status_before: string;
  status_after: string;
  summary: string;
  verification: { passed: boolean; details: string };
  dry_run: boolean;
  duration_ms: number;
}

/**
 * Client for the MCP runbook endpoints (`GET /v1/runbooks`, `POST
 * /v1/tools/run-book`). When `MCP_URL` is unset it runs a deterministic
 * simulator so the whole request/approve/execute flow can be demoed and tested
 * without a cluster.
 */
@Injectable()
export class RunbookMcpClient {
  private readonly logger = new Logger(RunbookMcpClient.name);
  private catalogCache?: { value: RunbookCatalogWire; expiresAt: number };

  constructor(private readonly config: ConfigService) {}

  isMockMode(): boolean {
    return !this.mcpUrl;
  }

  private get mcpUrl(): string {
    return (this.config.get<string>('MCP_URL', '') ?? '').trim().replace(/\/+$/, '');
  }

  private get apiToken(): string {
    return this.config.get<string>('MCP_API_TOKEN', '') ?? '';
  }

  private get timeoutMs(): number {
    const raw = Number(this.config.get<string>('MCP_TIMEOUT_MS', '10000'));
    return Number.isFinite(raw) && raw > 0 ? raw : 10_000;
  }

  /**
   * Budget for a full runbook execution. A runbook can legitimately take much
   * longer than a diagnosis because the MCP waits for the rollout to complete
   * (MCP_RUNBOOK_ROLLOUT_TIMEOUT_MS, 60s by default), so it must not share the
   * short diagnosis timeout. Ignoring this would abort the request while the
   * MCP is still verifying the rollout and mark a successful run as failed.
   */
  private get runbookTimeoutMs(): number {
    const raw = Number(this.config.get<string>('MCP_RUNBOOK_TIMEOUT_MS', '120000'));
    return Number.isFinite(raw) && raw > 0 ? raw : 120_000;
  }

  /** Returns the MCP catalog, or `null` in mock mode / on failure. */
  async fetchCatalog(): Promise<RunbookCatalogWire | null> {
    if (this.isMockMode()) {
      return null;
    }
    if (this.catalogCache && this.catalogCache.expiresAt > Date.now()) {
      return this.catalogCache.value;
    }
    try {
      const response = await fetch(`${this.mcpUrl}/v1/runbooks`, {
        headers: { Authorization: `Bearer ${this.apiToken}` },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        this.logger.warn(`MCP /v1/runbooks returned HTTP ${response.status}`);
        return null;
      }
      const value = (await response.json()) as RunbookCatalogWire;
      this.catalogCache = { value, expiresAt: Date.now() + 60_000 };
      return value;
    } catch (error) {
      this.logger.warn(`Could not fetch the runbook catalog from MCP: ${String(error)}`);
      return null;
    }
  }

  /** Executes a runbook through the MCP (or the simulator). */
  async execute(
    request: RunbookExecutionRequestWire,
  ): Promise<RunbookExecutionResultWire> {
    if (this.isMockMode()) {
      return this.simulate(request);
    }

    let response: Response;
    try {
      response = await fetch(`${this.mcpUrl}/v1/tools/run-book`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiToken}`,
        },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(this.runbookTimeoutMs),
      });
    } catch (error) {
      this.logger.warn(`MCP run-book request failed: ${String(error)}`);
      throw new ServiceUnavailableException(
        `No se pudo contactar al servicio MCP: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.warn(`MCP run-book returned HTTP ${response.status}`);
      throw new ServiceUnavailableException(
        `MCP run-book respondió HTTP ${response.status}` +
          (detail ? `: ${detail.slice(0, 300)}` : ''),
      );
    }

    return (await response.json()) as RunbookExecutionResultWire;
  }

  private async simulate(
    request: RunbookExecutionRequestWire,
  ): Promise<RunbookExecutionResultWire> {
    await new Promise((resolve) => setTimeout(resolve, 150));
    const namespace = request.params['namespace'] ?? 'demo-apps';
    const deployment = request.params['deployment'] ?? 'demo-app';
    return {
      execution_id: request.execution_id,
      runbook_id: request.runbook_id,
      success: true,
      status_before: '2/2 pods listos',
      status_after: '2/2 pods listos',
      summary: `[Simulador] ${request.runbook_id} aplicado sobre ${namespace}/${deployment}`,
      verification: { passed: true, details: 'Rollout completado (simulado)' },
      dry_run: false,
      duration_ms: 150,
    };
  }
}

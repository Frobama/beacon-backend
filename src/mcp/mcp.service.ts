import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AlertsService } from '../alerts/alerts.service.js';
import { AlertModel } from '../alerts/models/alert.model.js';
import { IncidentsService } from '../incidents/incidents.service.js';
import {
  AiAnalysisModel,
  AlertGroupModel,
  SeveritySuggestionModel,
  SimilarIncidentModel,
} from '../incidents/models/ai-analysis.model.js';
import { IncidentStatus, TimelineEventKind } from '../incidents/models/enums.js';
import { IncidentModel } from '../incidents/models/incident.model.js';
import { McpMock } from './mcp.mock.js';
import type {
  McpAnalysisRequest,
  McpCorrelateAlertsResponse,
  McpDraftPostmortemResponse,
  McpFindSimilarIncidentsResponse,
  McpSuggestSeverityResponse,
} from './mcp.types.js';

const CACHE_TTL_MS = 60_000;
const MCP_ACTOR = 'mcp';

interface CacheEntry {
  value: AiAnalysisModel;
  expiresAt: number;
}

@Injectable()
export class McpService {
  private readonly logger = new Logger(McpService.name);
  private readonly mock = new McpMock();
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly config: ConfigService,
    private readonly incidents: IncidentsService,
    private readonly alerts: AlertsService,
  ) {}

  private get mcpUrl(): string {
    return this.config.get<string>('MCP_URL', '').trim().replace(/\/+$/, '');
  }

  private get apiToken(): string {
    return this.config.get<string>('MCP_API_TOKEN', '');
  }

  private get timeoutMs(): number {
    const raw = Number(this.config.get<string>('MCP_TIMEOUT_MS', '10000'));
    return Number.isFinite(raw) && raw > 0 ? raw : 10_000;
  }

  isMockMode(): boolean {
    return !this.mcpUrl;
  }

  async buildContext(incident: IncidentModel): Promise<McpAnalysisRequest> {
    let fullIncident = incident;
    if (!incident.timeline || incident.timeline.length === 0) {
      const fetched = await this.incidents.get(incident.id).catch(() => null);
      if (fetched) {
        fullIncident = fetched;
      }
    }

    let incidentAlerts: AlertModel[] = [];
    try {
      incidentAlerts = await this.alerts.byIncident(incident.id);
    } catch (error) {
      this.logger.warn(
        `Could not load alerts for incident ${incident.id} while building MCP context: ${String(error)}`,
      );
    }

    let candidates: IncidentModel[] = [];
    try {
      const [resolved, postmortem] = await Promise.all([
        this.incidents.list({
          service: incident.service,
          status: IncidentStatus.RESOLVED,
        }),
        this.incidents.list({
          service: incident.service,
          status: IncidentStatus.POSTMORTEM,
        }),
      ]);
      candidates = [...resolved, ...postmortem].filter((c) => c.id !== incident.id);
    } catch (error) {
      this.logger.warn(
        `Could not list past incidents for service ${incident.service}: ${String(error)}`,
      );
    }

    return {
      incident: {
        id: fullIncident.id,
        title: fullIncident.title,
        service: fullIncident.service,
        status: fullIncident.status,
        severity: fullIncident.severity,
        created_at: fullIncident.createdAt.toISOString(),
        resolved_at: fullIncident.resolvedAt
          ? fullIncident.resolvedAt.toISOString()
          : null,
      },
      alerts: incidentAlerts.slice(0, 200).map((a) => ({
        id: a.id,
        title: a.title,
        service: a.service,
        severity: a.severity,
        labels: Object.fromEntries(
          a.labels.map((l) => [l.key, l.value.slice(0, 200)]),
        ),
        raw_payload: (a.rawPayload ?? '').slice(0, 8192),
        occurrences: Math.max(1, a.occurrences),
        first_received_at: a.firstReceivedAt.toISOString(),
        last_received_at: a.lastReceivedAt.toISOString(),
      })),
      timeline: (fullIncident.timeline ?? []).slice(0, 500).map((t) => ({
        kind: t.kind,
        message: t.message.slice(0, 4000),
        actor: t.actor.slice(0, 200),
        created_at: t.createdAt.toISOString(),
      })),
      similar_incidents: candidates.slice(0, 20).map((c) => ({
        id: c.id,
        title: c.title,
        service: c.service,
        severity: c.severity,
        status: c.status,
        resolved_at: (c.resolvedAt ?? c.updatedAt).toISOString(),
        resolution_summary: null,
      })),
    };
  }

  async correlateAlerts(
    ctx: McpAnalysisRequest,
  ): Promise<McpCorrelateAlertsResponse | null> {
    if (this.isMockMode()) {
      return this.mock.correlateAlerts(ctx);
    }
    return this.postTool<McpCorrelateAlertsResponse>(
      '/v1/tools/correlate-alerts',
      ctx,
    );
  }

  async suggestSeverity(
    ctx: McpAnalysisRequest,
  ): Promise<McpSuggestSeverityResponse | null> {
    if (this.isMockMode()) {
      return this.mock.suggestSeverity(ctx);
    }
    return this.postTool<McpSuggestSeverityResponse>(
      '/v1/tools/suggest-severity',
      ctx,
    );
  }

  async findSimilarIncidents(
    ctx: McpAnalysisRequest,
  ): Promise<McpFindSimilarIncidentsResponse | null> {
    if (this.isMockMode()) {
      return this.mock.findSimilarIncidents(ctx);
    }
    return this.postTool<McpFindSimilarIncidentsResponse>(
      '/v1/tools/find-similar-incidents',
      ctx,
    );
  }

  async draftPostmortem(
    incident: IncidentModel,
  ): Promise<McpDraftPostmortemResponse | null> {
    const ctx = await this.buildContext(incident);
    const result = this.isMockMode()
      ? this.mock.draftPostmortem(ctx)
      : await this.postTool<McpDraftPostmortemResponse>(
          '/v1/tools/draft-postmortem',
          ctx,
        );

    if (result) {
      await this.recordAudit(
        incident.id,
        `Borrador de postmortem generado por MCP (modelo: ${result.model})`,
      );
    }

    return result;
  }

  /**
   * Calcula y cachea (60s) el análisis completo del incidente (correlación,
   * severidad sugerida e incidentes similares). Si el MCP falla devuelve null.
   */
  async analyzeIncident(incident: IncidentModel): Promise<AiAnalysisModel | null> {
    const cacheKey = `${incident.id}:${incident.updatedAt.getTime()}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const ctx = await this.buildContext(incident);
    const [correlated, suggested, similar] = await Promise.all([
      this.correlateAlerts(ctx),
      this.suggestSeverity(ctx),
      this.findSimilarIncidents(ctx),
    ]);

    if (!correlated || !suggested || !similar) {
      return null;
    }

    const alertGroups: AlertGroupModel[] = correlated.groups.map((g) => ({
      key: g.key,
      reason: g.reason,
      service: g.service ?? undefined,
      alertIds: g.alert_ids,
    }));

    const severitySuggestion: SeveritySuggestionModel = {
      severity: suggested.severity,
      justification: suggested.justification,
      confidence: suggested.confidence,
    };

    const similarIncidents: SimilarIncidentModel[] = similar.matches.map((m) => ({
      incidentId: m.incident_id,
      title: m.title,
      service: m.service,
      severity: m.severity,
      resolvedAt: m.resolved_at ? new Date(m.resolved_at) : undefined,
      similarity: m.similarity,
      resolutionSummary: m.resolution_summary ?? undefined,
    }));

    const summary =
      `${alertGroups.length} grupo(s) de alertas en ${incident.service}. ` +
      `Severidad sugerida: ${severitySuggestion.severity} (${Math.round(severitySuggestion.confidence * 100)}% confianza). ` +
      `${similarIncidents.length} incidente(s) similar(es) encontrado(s).`;

    const analysis: AiAnalysisModel = {
      summary,
      alertGroups,
      severitySuggestion,
      similarIncidents,
    };

    this.cache.set(cacheKey, {
      value: analysis,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    await this.recordAudit(
      incident.id,
      `Análisis MCP ejecutado: severidad sugerida ${severitySuggestion.severity}, ` +
        `${alertGroups.length} grupo(s) de alertas, ${similarIncidents.length} similar(es)`,
    );

    return analysis;
  }

  private async postTool<T>(path: string, payload: McpAnalysisRequest): Promise<T | null> {
    const url = `${this.mcpUrl}${path}`;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiToken}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        this.logger.warn(
          `MCP endpoint ${path} returned HTTP ${response.status} ${response.statusText}`,
        );
        return null;
      }

      return (await response.json()) as T;
    } catch (error) {
      this.logger.warn(`MCP request to ${path} failed: ${String(error)}`);
      return null;
    }
  }

  private async recordAudit(incidentId: string, message: string): Promise<void> {
    try {
      await this.incidents.addTimelineEntry(
        incidentId,
        TimelineEventKind.MCP_ANALYSIS,
        message,
        MCP_ACTOR,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to record MCP_ANALYSIS timeline entry for ${incidentId}: ${String(error)}`,
      );
    }
  }
}

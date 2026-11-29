import { Severity } from '../incidents/models/enums.js';
import type {
  McpAnalysisRequest,
  McpCorrelateAlertsResponse,
  McpDraftPostmortemResponse,
  McpFindSimilarIncidentsResponse,
  McpSuggestSeverityResponse,
} from './mcp.types.js';

export class McpMock {
  correlateAlerts(req: McpAnalysisRequest): McpCorrelateAlertsResponse {
    if (req.alerts.length === 0) {
      return { groups: [] };
    }
    return {
      groups: [
        {
          key: `${req.incident.service}:mock`,
          reason: `[Simulador] ${req.alerts.length} alerta(s) agrupadas para ${req.incident.service}`,
          service: req.incident.service,
          alert_ids: req.alerts.map((a) => a.id),
          window_start: req.alerts[0]?.first_received_at ?? null,
          window_end: req.alerts[req.alerts.length - 1]?.last_received_at ?? null,
        },
      ],
    };
  }

  suggestSeverity(req: McpAnalysisRequest): McpSuggestSeverityResponse {
    const hasCritical = req.alerts.some((a) => a.severity === Severity.CRITICAL);
    const hasHigh = req.alerts.some((a) => a.severity === Severity.HIGH);
    const suggested = hasCritical
      ? Severity.CRITICAL
      : hasHigh
        ? Severity.HIGH
        : req.incident.severity;

    return {
      severity: suggested,
      justification: `[Simulador] Severidad estimada (${suggested}) en base a ${req.alerts.length} alerta(s).`,
      confidence: 0.75,
    };
  }

  findSimilarIncidents(
    req: McpAnalysisRequest,
  ): McpFindSimilarIncidentsResponse {
    const candidates = req.similar_incidents ?? [];
    return {
      matches: candidates.slice(0, 5).map((c) => ({
        incident_id: c.id,
        title: c.title,
        service: c.service,
        severity: c.severity,
        resolved_at: c.resolved_at ?? null,
        similarity: c.service === req.incident.service ? 0.8 : 0.4,
        resolution_summary: c.resolution_summary ?? null,
      })),
    };
  }

  draftPostmortem(req: McpAnalysisRequest): McpDraftPostmortemResponse {
    const markdown = [
      `# Postmortem: ${req.incident.title}`,
      '',
      '> **⚠️ Borrador simulado generado automáticamente. Revisa y edita antes de publicar.**',
      '',
      '## Resumen',
      `Incidente simulado sobre \`${req.incident.service}\` con severidad **${req.incident.severity}**.`,
      '',
      '## Impacto',
      `- **Servicio afectado:** \`${req.incident.service}\``,
      `- **Severidad:** ${req.incident.severity}`,
      `- **Alertas asociadas:** ${req.alerts.length}`,
      '',
      '## Cronología',
      '| Hora | Actor | Evento |',
      '| --- | --- | --- |',
      ...(req.timeline.length > 0
        ? req.timeline.map((e) => `| ${e.created_at} | ${e.actor} | ${e.message} |`)
        : ['| - | - | Sin eventos |']),
      '',
      '## Causa Raíz Probable *(hipótesis)*',
      'Pendiente de validación manual (modo simulador).',
      '',
      '## Acciones Sugeridas',
      '- [ ] Revisar logs y métricas del servicio afectado',
      '',
      '## Lecciones',
      '- *(Completar con el equipo)*',
    ].join('\n');

    return {
      markdown,
      origin: 'mcp',
      model: 'mock',
      generated_at: new Date().toISOString(),
    };
  }
}

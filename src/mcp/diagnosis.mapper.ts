import {
  DiagnosisDeploymentEvidenceModel,
  DiagnosisEventEvidenceModel,
  DiagnosisEvidenceModel,
  DiagnosisFindingModel,
  DiagnosisLogEvidenceModel,
  DiagnosisModel,
  DiagnosisParamModel,
  DiagnosisPodEvidenceModel,
  DiagnosisRecommendationModel,
  RiskLevel,
} from '../incidents/models/diagnosis.model.js';
import { Severity } from '../incidents/models/enums.js';
import type { McpDiagnosisResponse } from './mcp.types.js';

function toDate(value: string | null): Date | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Maps the MCP JSON diagnosis into the GraphQL object model. Kept pure so it
 * can be unit tested without Nest or an HTTP call.
 */
export function mapDiagnosis(response: McpDiagnosisResponse): DiagnosisModel {
  const findings = response.findings.map((finding) =>
    Object.assign(new DiagnosisFindingModel(), {
      id: finding.id,
      title: finding.title,
      probableCause: finding.probable_cause,
      confidence: finding.confidence,
      severity: finding.severity as unknown as Severity,
      evidenceRefs: finding.evidence_refs,
    }),
  );

  const recommendations = response.recommendations.map((recommendation) =>
    Object.assign(new DiagnosisRecommendationModel(), {
      runbookId: recommendation.runbook_id,
      reason: recommendation.reason,
      risk: recommendation.risk as RiskLevel,
      params: Object.entries(recommendation.params).map(([key, value]) =>
        Object.assign(new DiagnosisParamModel(), { key, value }),
      ),
    }),
  );

  const deployment = Object.assign(new DiagnosisDeploymentEvidenceModel(), {
    desiredReplicas: response.evidence.deployment.desired_replicas,
    readyReplicas: response.evidence.deployment.ready_replicas,
    availableReplicas: response.evidence.deployment.available_replicas,
    revision: response.evidence.deployment.revision,
    previousRevision: response.evidence.deployment.previous_revision,
  });

  const pods = response.evidence.pods.map((pod) =>
    Object.assign(new DiagnosisPodEvidenceModel(), {
      name: pod.name,
      phase: pod.phase,
      ready: pod.ready,
      restarts: pod.restarts,
      currentState: pod.current_state,
      lastTerminationReason: pod.last_termination?.reason ?? null,
    }),
  );

  const events = response.evidence.events.map((event) =>
    Object.assign(new DiagnosisEventEvidenceModel(), {
      type: event.type,
      reason: event.reason,
      message: event.message,
      count: event.count,
      involvedObject: event.involved_object,
      lastSeen: toDate(event.last_seen),
    }),
  );

  const logs = response.evidence.logs.map((log) =>
    Object.assign(new DiagnosisLogEvidenceModel(), {
      pod: log.pod,
      container: log.container,
      current: log.current,
      previous: log.previous,
    }),
  );

  const evidence = Object.assign(new DiagnosisEvidenceModel(), {
    deployment,
    pods,
    events,
    logs,
  });

  return Object.assign(new DiagnosisModel(), {
    incidentId: response.incident_id,
    namespace: response.namespace,
    deployment: response.deployment,
    generatedAt: new Date(response.generated_at),
    healthy: response.healthy,
    findings,
    recommendations,
    evidence,
  });
}

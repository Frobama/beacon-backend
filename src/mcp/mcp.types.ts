import { IncidentStatus, Severity, TimelineEventKind } from '../incidents/models/enums.js';

export interface McpIncidentContext {
  id: string;
  title: string;
  service: string;
  status: IncidentStatus;
  severity: Severity;
  created_at: string;
  resolved_at: string | null;
}

export interface McpAlertContext {
  id: string;
  title: string;
  service: string;
  severity: Severity;
  labels: Record<string, string>;
  raw_payload: string;
  occurrences: number;
  first_received_at: string;
  last_received_at: string;
}

export interface McpTimelineEntryContext {
  kind: TimelineEventKind;
  message: string;
  actor: string;
  created_at: string;
}

export interface McpSimilarIncidentInput {
  id: string;
  title: string;
  service: string;
  severity: Severity;
  status: IncidentStatus;
  resolved_at: string;
  resolution_summary: string | null;
}

export interface McpAnalysisRequest {
  incident: McpIncidentContext;
  alerts: McpAlertContext[];
  timeline: McpTimelineEntryContext[];
  similar_incidents?: McpSimilarIncidentInput[];
}

export interface McpAlertGroup {
  key: string;
  reason: string;
  service: string | null;
  alert_ids: string[];
  window_start?: string | null;
  window_end?: string | null;
}

export interface McpCorrelateAlertsResponse {
  groups: McpAlertGroup[];
}

export interface McpSuggestSeverityResponse {
  severity: Severity;
  justification: string;
  confidence: number;
}

export interface McpSimilarIncidentMatch {
  incident_id: string;
  title: string;
  service: string;
  severity: Severity;
  resolved_at: string | null;
  similarity: number;
  resolution_summary: string | null;
}

export interface McpFindSimilarIncidentsResponse {
  matches: McpSimilarIncidentMatch[];
}

export interface McpDraftPostmortemResponse {
  markdown: string;
  origin: 'mcp';
  model: string;
  generated_at: string;
}

// ---------------------------------------------------------------------------
// Diagnosis (Phase 5A)
// ---------------------------------------------------------------------------

export interface McpDiagnosisTarget {
  namespace: string;
  deployment: string;
}

export interface McpDiagnosisRequest {
  incident: McpIncidentContext;
  target: McpDiagnosisTarget;
  alerts?: McpAlertContext[];
  timeline?: McpTimelineEntryContext[];
}

export interface McpDiagnosisFinding {
  id: string;
  title: string;
  probable_cause: string;
  confidence: number;
  severity: Severity;
  evidence_refs: string[];
}

export interface McpDiagnosisRecommendation {
  runbook_id: string;
  reason: string;
  risk: 'LOW' | 'MEDIUM' | 'HIGH';
  params: Record<string, string>;
}

export interface McpDiagnosisTermination {
  reason: string;
  exit_code: number;
  finished_at: string | null;
}

export interface McpDiagnosisContainer {
  name: string;
  image: string | null;
  memory_limit: string | null;
  cpu_limit: string | null;
}

export interface McpDiagnosisPod {
  name: string;
  phase: string;
  ready: boolean;
  restarts: number;
  current_state: string | null;
  last_termination: McpDiagnosisTermination | null;
  containers: McpDiagnosisContainer[];
}

export interface McpDiagnosisEvent {
  type: string;
  reason: string;
  message: string;
  count: number;
  involved_object: string | null;
  last_seen: string | null;
}

export interface McpDiagnosisLog {
  pod: string;
  container: string;
  current: string;
  previous: string | null;
}

export interface McpDiagnosisEvidence {
  deployment: {
    desired_replicas: number;
    ready_replicas: number;
    available_replicas: number;
    updated_replicas: number;
    revision: number;
    previous_revision: number | null;
    conditions: { type: string; status: string; reason: string | null; message: string | null }[];
  };
  pods: McpDiagnosisPod[];
  events: McpDiagnosisEvent[];
  logs: McpDiagnosisLog[];
}

export interface McpDiagnosisResponse {
  incident_id: string;
  namespace: string;
  deployment: string;
  generated_at: string;
  healthy: boolean;
  findings: McpDiagnosisFinding[];
  recommendations: McpDiagnosisRecommendation[];
  evidence: McpDiagnosisEvidence;
}

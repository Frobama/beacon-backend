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

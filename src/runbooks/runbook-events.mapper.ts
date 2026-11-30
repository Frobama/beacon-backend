export const RUNBOOK_EVENT_SUBJECTS = [
  'runbook.requested',
  'runbook.approved',
  'runbook.rejected',
  'runbook.executed',
] as const;

export type RunbookEventSubject = (typeof RUNBOOK_EVENT_SUBJECTS)[number];

export interface RunbookEvent {
  executionId: string;
  incidentId: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function requireString(event: Record<string, unknown>, key: string): string {
  const value = event[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Invalid ${key} in runbook NATS event`);
  }
  return value;
}

/**
 * Validates the JSON payload of a `runbook.*` event and extracts the ids the
 * dashboard needs to refresh the affected execution.
 */
export function mapRunbookEvent(subject: RunbookEventSubject, value: unknown): RunbookEvent {
  if (!isRecord(value)) {
    throw new Error(`Invalid payload for ${subject}`);
  }

  requireString(value, 'eventId');
  requireString(value, 'occurredAt');
  const executionId = requireString(value, 'executionId');
  const incidentId = requireString(value, 'incidentId');

  switch (subject) {
    case 'runbook.requested':
      requireString(value, 'runbookId');
      requireString(value, 'risk');
      requireString(value, 'requestedBy');
      break;
    case 'runbook.approved':
      requireString(value, 'approvedBy');
      break;
    case 'runbook.rejected':
      requireString(value, 'rejectedBy');
      requireString(value, 'reason');
      break;
    case 'runbook.executed':
      requireString(value, 'runbookId');
      if (typeof value.success !== 'boolean') {
        throw new Error('Invalid success in runbook.executed event');
      }
      break;
  }

  return { executionId, incidentId };
}

export const INCIDENT_EVENT_SUBJECTS = [
  'incident.opened',
  'incident.acknowledged',
  'incident.resolved',
  'incident.severity_changed',
  'incident.alert_attached',
  'escalation.triggered',
  'notification.sent',
] as const;

export type IncidentEventSubject = (typeof INCIDENT_EVENT_SUBJECTS)[number];

export interface IncidentEvent {
  incidentId: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function requireString(event: Record<string, unknown>, key: string): string {
  const value = event[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Invalid ${key} in NATS event`);
  }
  return value;
}

export function mapIncidentEvent(subject: IncidentEventSubject, value: unknown): IncidentEvent {
  if (!isRecord(value)) throw new Error(`Invalid payload for ${subject}`);

  requireString(value, 'eventId');
  requireString(value, 'occurredAt');
  const incidentId = requireString(value, 'incidentId');

  switch (subject) {
    case 'incident.opened':
      requireString(value, 'title');
      requireString(value, 'service');
      if (typeof value.severity !== 'string' || !value.severity.startsWith('SEVERITY_')) {
        throw new Error('Invalid severity in incident.opened event');
      }
      break;
    case 'incident.acknowledged':
      requireString(value, 'acknowledgedBy');
      break;
    case 'incident.resolved':
      requireString(value, 'resolvedBy');
      break;
    case 'incident.severity_changed':
      requireString(value, 'changedBy');
      requireString(value, 'previous');
      requireString(value, 'current');
      break;
    case 'incident.alert_attached':
      requireString(value, 'alertId');
      break;
    case 'escalation.triggered':
      if (typeof value.fromLevel !== 'number' || typeof value.toLevel !== 'number') {
        throw new Error('Invalid escalation levels');
      }
      if (!Array.isArray(value.notifiedUserIds)) throw new Error('Invalid notifiedUserIds');
      break;
    case 'notification.sent':
      requireString(value, 'userId');
      requireString(value, 'channel');
      if (typeof value.success !== 'boolean') throw new Error('Invalid notification success');
      break;
  }

  return { incidentId };
}

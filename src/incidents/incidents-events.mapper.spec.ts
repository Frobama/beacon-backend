import { mapIncidentEvent, type IncidentEventSubject } from './incidents-events.mapper.js';

const common = { eventId: 'event-1', occurredAt: '2026-01-01T00:00:00Z', incidentId: 'abc' };

describe('mapIncidentEvent', () => {
  it.each([
    ['incident.opened', { ...common, title: 'Down', service: 'api', severity: 'SEVERITY_HIGH' }],
    ['incident.acknowledged', { ...common, acknowledgedBy: 'oncall' }],
    ['incident.resolved', { ...common, resolvedBy: 'oncall' }],
    [
      'incident.severity_changed',
      { ...common, changedBy: 'oncall', previous: 'SEVERITY_LOW', current: 'SEVERITY_HIGH' },
    ],
    ['incident.alert_attached', { ...common, alertId: 'alert-1' }],
    ['escalation.triggered', { ...common, fromLevel: 1, toLevel: 2, notifiedUserIds: ['u1'] }],
    [
      'notification.sent',
      { ...common, userId: 'u1', channel: 'slack', success: true },
    ],
  ] as const)(
    'maps the incident id from %s',
    (subject, payload) => {
      expect(mapIncidentEvent(subject as IncidentEventSubject, payload)).toEqual({
        incidentId: 'abc',
      });
    },
  );

  it('rejects malformed or incomplete event payloads', () => {
    expect(() => mapIncidentEvent('incident.opened', {})).toThrow('Invalid eventId');
    expect(() =>
      mapIncidentEvent('incident.opened', { ...common, title: 'Down', service: 'api', severity: 'HIGH' }),
    ).toThrow('Invalid severity');
    expect(() =>
      mapIncidentEvent('notification.sent', { ...common, userId: 'u1', channel: 'slack', success: 'yes' }),
    ).toThrow('Invalid notification success');
  });
});

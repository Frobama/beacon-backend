import { mapRunbookEvent, RUNBOOK_EVENT_SUBJECTS } from './runbook-events.mapper.js';

const base = {
  eventId: 'evt-1',
  occurredAt: '2026-11-30T12:00:00.000Z',
  executionId: 'exec-1',
  incidentId: 'inc-1',
};

describe('runbook event mapper', () => {
  it('lists the four lifecycle subjects', () => {
    expect([...RUNBOOK_EVENT_SUBJECTS]).toEqual([
      'runbook.requested',
      'runbook.approved',
      'runbook.rejected',
      'runbook.executed',
    ]);
  });

  it('maps runbook.requested', () => {
    expect(
      mapRunbookEvent('runbook.requested', {
        ...base,
        runbookId: 'restart_deployment',
        risk: 'MEDIUM',
        requestedBy: 'ana',
      }),
    ).toEqual({ executionId: 'exec-1', incidentId: 'inc-1' });
  });

  it('maps runbook.approved', () => {
    expect(
      mapRunbookEvent('runbook.approved', { ...base, approvedBy: 'bob' }),
    ).toEqual({ executionId: 'exec-1', incidentId: 'inc-1' });
  });

  it('maps runbook.rejected', () => {
    expect(
      mapRunbookEvent('runbook.rejected', {
        ...base,
        rejectedBy: 'bob',
        reason: 'too risky',
      }),
    ).toEqual({ executionId: 'exec-1', incidentId: 'inc-1' });
  });

  it('maps runbook.executed', () => {
    expect(
      mapRunbookEvent('runbook.executed', {
        ...base,
        runbookId: 'restart_deployment',
        success: true,
      }),
    ).toEqual({ executionId: 'exec-1', incidentId: 'inc-1' });
  });

  it('rejects payloads that are not objects', () => {
    for (const subject of RUNBOOK_EVENT_SUBJECTS) {
      expect(() => mapRunbookEvent(subject, null)).toThrow(/Invalid payload/);
      expect(() => mapRunbookEvent(subject, 'text')).toThrow(/Invalid payload/);
      expect(() => mapRunbookEvent(subject, [])).toThrow(/Invalid payload/);
    }
  });

  it('rejects missing or empty common identifiers', () => {
    expect(() => mapRunbookEvent('runbook.approved', { ...base, eventId: '' })).toThrow(
      /Invalid eventId/,
    );
    expect(() =>
      mapRunbookEvent('runbook.approved', { ...base, occurredAt: undefined }),
    ).toThrow(/Invalid occurredAt/);
    expect(() =>
      mapRunbookEvent('runbook.approved', { ...base, executionId: '' }),
    ).toThrow(/Invalid executionId/);
    expect(() =>
      mapRunbookEvent('runbook.approved', { ...base, incidentId: undefined }),
    ).toThrow(/Invalid incidentId/);
  });

  it('enforces subject-specific fields', () => {
    expect(() => mapRunbookEvent('runbook.requested', { ...base })).toThrow(/Invalid runbookId/);
    expect(() =>
      mapRunbookEvent('runbook.requested', {
        ...base,
        runbookId: 'restart_deployment',
        risk: 'MEDIUM',
      }),
    ).toThrow(/Invalid requestedBy/);
    expect(() => mapRunbookEvent('runbook.approved', { ...base })).toThrow(/Invalid approvedBy/);
    expect(() =>
      mapRunbookEvent('runbook.rejected', { ...base, rejectedBy: 'bob' }),
    ).toThrow(/Invalid reason/);
  });

  it('requires a boolean success on runbook.executed', () => {
    expect(() =>
      mapRunbookEvent('runbook.executed', {
        ...base,
        runbookId: 'restart_deployment',
        success: 'yes',
      }),
    ).toThrow(/Invalid success/);
  });
});

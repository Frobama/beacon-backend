import { signApprovalToken, verifyApprovalToken } from './approval-token.js';

const secret = 'approval-secret';
const now = new Date('2026-11-30T12:00:00.000Z');

const baseInput = {
  executionId: 'exec-1',
  incidentId: 'inc-1',
  runbookId: 'restart_deployment',
  params: { namespace: 'demo-apps', deployment: 'demo-app' },
  requestedBy: 'ana',
  approvedBy: 'bob',
  ttlSeconds: 120,
  now,
};

describe('approval token', () => {
  it('round-trips every bound field', () => {
    const token = signApprovalToken(baseInput, secret);
    const payload = verifyApprovalToken(token, secret, new Date('2026-11-30T12:01:00.000Z'));

    expect(payload).toMatchObject({
      execution_id: 'exec-1',
      incident_id: 'inc-1',
      runbook_id: 'restart_deployment',
      params: { namespace: 'demo-apps', deployment: 'demo-app' },
      requested_by: 'ana',
      approved_by: 'bob',
    });
    expect(payload.iat).toBe(Math.floor(now.getTime() / 1000));
    expect(payload.exp).toBe(payload.iat + 120);
    expect(payload.jti).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('uses the MCP wire format (payload dot signature)', () => {
    const token = signApprovalToken(baseInput, secret);
    expect(token.split('.')).toHaveLength(2);
    const [encodedPayload] = token.split('.');
    const decoded = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    expect(decoded).toHaveProperty('execution_id', 'exec-1');
    expect(decoded).toHaveProperty('jti');
  });

  it('gives each token a unique jti so replay can be detected', () => {
    const a = verifyApprovalToken(signApprovalToken(baseInput, secret), secret, now);
    const b = verifyApprovalToken(signApprovalToken(baseInput, secret), secret, now);
    expect(a.jti).not.toBe(b.jti);
  });

  it('enforces a minimum TTL of one second', () => {
    const token = signApprovalToken({ ...baseInput, ttlSeconds: 0 }, secret);
    const payload = verifyApprovalToken(token, secret, now);
    expect(payload.exp).toBe(payload.iat + 1);
  });

  it('copies the params instead of aliasing the caller object', () => {
    const params = { namespace: 'demo-apps' };
    const token = signApprovalToken({ ...baseInput, params }, secret);
    params.namespace = 'mutated';
    expect(verifyApprovalToken(token, secret, now).params).toEqual({ namespace: 'demo-apps' });
  });

  it('rejects a token signed with another secret', () => {
    const token = signApprovalToken(baseInput, secret);
    expect(() => verifyApprovalToken(token, 'other-secret', now)).toThrow(/signature/);
  });

  it('rejects an expired token', () => {
    const token = signApprovalToken(baseInput, secret);
    expect(() =>
      verifyApprovalToken(token, secret, new Date('2026-11-30T12:03:00.000Z')),
    ).toThrow(/expired/);
  });

  it('rejects malformed tokens', () => {
    expect(() => verifyApprovalToken('no-dot', secret, now)).toThrow(/malformed/);
    expect(() => verifyApprovalToken('.signature', secret, now)).toThrow(/malformed/);
    expect(() => verifyApprovalToken('payload.', secret, now)).toThrow(/malformed/);
  });

  it('rejects a tampered payload', () => {
    const token = signApprovalToken(baseInput, secret);
    const [, signature] = token.split('.');
    const forgedPayload = Buffer.from(JSON.stringify({ execution_id: 'other' })).toString(
      'base64url',
    );
    expect(() => verifyApprovalToken(`${forgedPayload}.${signature}`, secret, now)).toThrow(
      /signature/,
    );
  });
});

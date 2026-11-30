import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * Approval token signer. Mirrors `beacon-mcp/src/runbooks/token.ts` exactly:
 *
 *   base64url(JSON payload) + "." + base64url(HMAC-SHA256(secret, base64url(payload)))
 *
 * The payload binds the token to a single execution, incident, runbook and set
 * of parameters, and carries a short expiry plus a unique `jti` so the MCP can
 * reject replay attempts. The backend is the only signer; the MCP only verifies.
 */

export interface ApprovalTokenPayload {
  execution_id: string;
  incident_id: string;
  runbook_id: string;
  params: Record<string, string>;
  requested_by: string;
  approved_by: string;
  /** Issued-at, Unix seconds. */
  iat: number;
  /** Expiry, Unix seconds. */
  exp: number;
  /** Unique token id, enforced single-use by the MCP. */
  jti: string;
}

export interface SignApprovalTokenInput {
  executionId: string;
  incidentId: string;
  runbookId: string;
  params: Record<string, string>;
  requestedBy: string;
  approvedBy: string;
  /** Time-to-live in seconds. */
  ttlSeconds: number;
  /** Injectable clock (ms) for deterministic tests. */
  now?: Date;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function computeSignature(secret: string, encodedPayload: string): string {
  return createHmac('sha256', secret).update(encodedPayload).digest('base64url');
}

/** Builds and signs an approval token. */
export function signApprovalToken(
  input: SignApprovalTokenInput,
  secret: string,
): string {
  const now = input.now ?? new Date();
  const issuedAt = Math.floor(now.getTime() / 1000);
  const payload: ApprovalTokenPayload = {
    execution_id: input.executionId,
    incident_id: input.incidentId,
    runbook_id: input.runbookId,
    params: { ...input.params },
    requested_by: input.requestedBy,
    approved_by: input.approvedBy,
    iat: issuedAt,
    exp: issuedAt + Math.max(1, input.ttlSeconds),
    jti: randomUUID(),
  };
  const encodedPayload = base64url(JSON.stringify(payload));
  return `${encodedPayload}.${computeSignature(secret, encodedPayload)}`;
}

/** Verifies a token (used by tests to prove the MCP-compatible wire format). */
export function verifyApprovalToken(
  token: string,
  secret: string,
  now: Date = new Date(),
): ApprovalTokenPayload {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) {
    throw new Error('malformed approval token');
  }
  const encodedPayload = token.slice(0, dot);
  const provided = token.slice(dot + 1);
  const expected = computeSignature(secret, encodedPayload);
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('invalid approval token signature');
  }
  const payload = JSON.parse(
    Buffer.from(encodedPayload, 'base64url').toString('utf8'),
  ) as ApprovalTokenPayload;
  if (payload.exp <= Math.floor(now.getTime() / 1000)) {
    throw new Error('approval token expired');
  }
  return payload;
}

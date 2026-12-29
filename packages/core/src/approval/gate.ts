import { z } from 'zod';
import { AuthorityModeSchema } from '../schemas/authority';
import { GovernedActionSchema, type GovernedAction, type GovernedActionInput } from '../schemas/governed-action';

// ─────────────────────────────────────────────────────────────────────────────
// Approval Gate: an agent-proposed action runs only with a signed, single-use
// approval for exactly that action.
//
//   const gate = new ApprovalGate({ serverUrl, token, publicKey });
//   await gate.run(governedAction, expiresAt, (approved) => restart(approved.action.payload));
//
// Put the gate in the service that holds the credentials for the action. An
// agent that holds those credentials itself can simply skip the gate.
// ─────────────────────────────────────────────────────────────────────────────

export const ApprovalClaimsSchema = z.object({
  approvalId: z.string().uuid(),
  requestId: z.string().uuid(),
  /** hashAction() of the approved action */
  actionHash: z.string(),
  requestedBy: z.string(),
  approvedBy: z.string(),
  authority: AuthorityModeSchema,
  issuedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
});
export type ApprovalClaims = z.infer<typeof ApprovalClaimsSchema>;

/** JSON with sorted keys, so equal actions always give equal strings. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}

/** SHA-256 over the whole governed action: payload, impact, preconditions, everything shown. */
export async function hashAction(action: GovernedActionInput): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(GovernedActionSchema.parse(action)));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const fromBase64 = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/**
 * Check signature, expiry and that the approval is for this exact action.
 * Does NOT detect reuse: only redeeming at the server does.
 *
 * @param approval `base64url(claims).base64url(signature)`
 * @param publicKey Ed25519 public key, base64 SPKI
 */
export async function verifyApproval(
  approval: string,
  publicKey: string,
  action: GovernedActionInput,
): Promise<ApprovalClaims> {
  const [payload, signature, ...rest] = approval.split('.');
  if (!payload || !signature || rest.length > 0) throw new Error('Approval is malformed');
  const key = await crypto.subtle.importKey('spki', fromBase64(publicKey), 'Ed25519', false, ['verify']);
  const valid = await crypto.subtle.verify('Ed25519', key, fromBase64(signature), new TextEncoder().encode(payload));
  if (!valid) throw new Error('Approval signature is invalid');
  const claims = ApprovalClaimsSchema.parse(JSON.parse(new TextDecoder().decode(fromBase64(payload))));
  if (Date.parse(claims.expiresAt) <= Date.now()) throw new Error('Approval has expired');
  if (claims.actionHash !== (await hashAction(action))) throw new Error('Approval is for a different action');
  return claims;
}

/** The request ended without an approval. The action must not run. */
export class ApprovalDeniedError extends Error {
  constructor(readonly requestId: string, readonly status: string) {
    super(`Approval request ${requestId} ended as '${status}'`);
    this.name = 'ApprovalDeniedError';
  }
}

export interface ApprovalGateOptions {
  /** Base URL of the governance server */
  serverUrl: string;
  /** Agent token (role "agent") */
  token: string;
  /** The server's public key. Configure it; do not fetch it from the server at runtime. */
  publicKey: string;
  /** Default: 1000 */
  pollIntervalMs?: number;
}

export class ApprovalGate {
  constructor(private readonly opts: ApprovalGateOptions) {}

  /**
   * Request approval, wait for the human, redeem the approval, then execute.
   * Runs `execute` at most once. If it fails, a new approval is needed.
   *
   * @param execute Use the action passed in. It is the approved copy, so later
   *                changes to the original object have no effect.
   */
  async run<T>(
    action: GovernedActionInput,
    expiresAt: string,
    execute: (approved: GovernedAction) => T | Promise<T>,
  ): Promise<T> {
    const snapshot = JSON.parse(JSON.stringify(GovernedActionSchema.parse(action))) as GovernedAction;
    const requestId = await this.request(snapshot, expiresAt);
    const approval = await this.waitForApproval(requestId, expiresAt);
    await this.redeem(approval, snapshot);
    return execute(snapshot);
  }

  /** Submit an action for approval. Returns the request ID to show to the human. */
  async request(action: GovernedActionInput, expiresAt: string): Promise<string> {
    const { requestId } = await this.call<{ requestId: string }>('POST', '/api/requests', { action, expiresAt });
    return requestId;
  }

  /** Resolves with the signed approval. Throws ApprovalDeniedError on any other end. */
  async waitForApproval(requestId: string, expiresAt: string): Promise<string> {
    for (;;) {
      try {
        const { status, approval } = await this.call<{ status: string; approval?: string }>(
          'GET', `/api/requests/${encodeURIComponent(requestId)}`,
        );
        if (approval) return approval;
        if (status !== 'pending') throw new ApprovalDeniedError(requestId, status);
      } catch (err) {
        // Keep waiting through network errors and 5xx; anything else is final
        const transient = err instanceof HttpError ? err.status >= 500 : !(err instanceof ApprovalDeniedError);
        if (!transient) throw err;
      }
      if (Date.parse(expiresAt) <= Date.now()) throw new ApprovalDeniedError(requestId, 'expired');
      await new Promise((r) => setTimeout(r, this.opts.pollIntervalMs ?? 1_000));
    }
  }

  /** Verify the approval and use it up. Execute only if this resolves. */
  async redeem(approval: string, action: GovernedActionInput): Promise<ApprovalClaims> {
    const claims = await verifyApproval(approval, this.opts.publicKey, action);
    await this.call('POST', '/api/approvals/redeem', { approval, action });
    return claims;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(this.opts.serverUrl.replace(/\/$/, '') + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.opts.token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new HttpError(res.status, `${method} ${path}: HTTP ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  }
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

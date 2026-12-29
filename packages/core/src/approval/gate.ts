import { z } from 'zod';
import { AuthorityModeSchema } from '../schemas/authority';
import { GovernedActionSchema, type GovernedAction, type GovernedActionInput } from '../schemas/governed-action';
import {
  SituationalPerceptionSchema,
  type SituationalPerception,
  type SituationalPerceptionInput,
} from '../schemas/situational-view';
import { validateIntentData } from '../compiler/data-validator';

// ─────────────────────────────────────────────────────────────────────────────
// Approval Gate: an agent-proposed action runs only with a signed, single-use
// approval for exactly that action, given on the basis of exactly the
// perception the agent submitted with it.
//
//   const gate = new ApprovalGate({ serverUrl, token, publicKey });
//   await gate.run(governedAction, perception, (approved) => restart(approved.action.payload));
//
// Put the gate in the service that holds the credentials for the action. An
// agent that holds those credentials itself can simply skip the gate.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * What an agent submits: the action, and the perception to decide it on.
 * Stricter than SituationalPerceptionSchema, because an action depends on it.
 */
export const ApprovalRequestSchema = z
  .object({ action: GovernedActionSchema, perception: SituationalPerceptionSchema })
  .superRefine(({ perception: { evidence, view } }, ctx) => {
    const issue = (path: string[], message: string) => ctx.addIssue({ code: 'custom', path: ['perception', ...path], message });
    if (evidence.length === 0) issue(['evidence'], 'at least one piece of evidence is required');
    if (!view.expiresAt) issue(['view', 'expiresAt'], 'required: an invalidationCondition cannot be checked by the server');
    if (view.status !== 'active') issue(['view', 'status'], `must be 'active', not '${view.status}'`);
    const data = validateIntentData(view.renderContract.type, view.renderContract.data);
    if (!data.valid) issue(['view', 'renderContract', 'data'], data.warnings.join(' '));
  });
export type ApprovalRequestInput = z.input<typeof ApprovalRequestSchema>;

export const ApprovalClaimsSchema = z.object({
  approvalId: z.string().uuid(),
  requestId: z.string().uuid(),
  /** hashAction() of the approved action */
  actionHash: z.string(),
  perceptionId: z.string(),
  /** hashPerception() of the perception the human decided on */
  perceptionHash: z.string(),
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

async function sha256(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(value)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 over the whole governed action: payload, impact, preconditions, everything shown. */
export async function hashAction(action: GovernedActionInput): Promise<string> {
  return sha256(GovernedActionSchema.parse(action));
}

/** SHA-256 over the whole perception: question, evidence, effects, unknowns, confidence, expiry, content. */
export async function hashPerception(perception: SituationalPerceptionInput): Promise<string> {
  return sha256(SituationalPerceptionSchema.parse(perception));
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
  /** @param reason What the human wrote when rejecting, if anything */
  constructor(readonly requestId: string, readonly status: string, readonly reason?: string) {
    super(`Approval request ${requestId} ended as '${status}'${reason ? `. Reason: ${reason}` : ''}`);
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
   * @param perception What the human decides on. The request ends at `view.expiresAt`.
   * @param execute Use the action passed in. It is the approved copy, so later
   *                changes to the original object have no effect.
   */
  async run<T>(
    action: GovernedActionInput,
    perception: SituationalPerceptionInput,
    execute: (approved: GovernedAction) => T | Promise<T>,
  ): Promise<T> {
    const snapshot = JSON.parse(JSON.stringify(ApprovalRequestSchema.parse({ action, perception }))) as {
      action: GovernedAction;
      perception: SituationalPerception;
    };
    const requestId = await this.request(snapshot.action, snapshot.perception);
    const approval = await this.waitForApproval(requestId, snapshot.perception.view.expiresAt as string);
    await this.redeem(approval, snapshot.action);
    return execute(snapshot.action);
  }

  /** Submit an action for approval. Returns the request ID to show to the human. */
  async request(action: GovernedActionInput, perception: SituationalPerceptionInput): Promise<string> {
    const { requestId } = await this.call<{ requestId: string }>('POST', '/api/requests', { action, perception });
    return requestId;
  }

  /** Resolves with the signed approval. Throws ApprovalDeniedError on any other end. */
  async waitForApproval(requestId: string, expiresAt: string): Promise<string> {
    for (;;) {
      try {
        const { status, approval, reason } = await this.call<{ status: string; approval?: string; reason?: string }>(
          'GET', `/api/requests/${encodeURIComponent(requestId)}`,
        );
        if (approval) return approval;
        if (status !== 'pending') throw new ApprovalDeniedError(requestId, status, reason);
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

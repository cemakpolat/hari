/**
 * Approval requests and the signed, single-use approvals they lead to.
 *
 * ponytail: in memory, like audit-db. A restart drops open requests and voids
 * unredeemed approvals (fails closed). With several server instances,
 * `redeem` needs an atomic update in a shared database.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import {
  GovernedActionSchema,
  getPreconditionBlocker,
  hasAuthority,
  hashAction,
  verifyApproval,
  type ApprovalClaims,
  type DecisionRecord,
  type GovernedAction,
} from '@hari/core';

/** An approval must be used within this time, or before the request expires if that is sooner. */
const APPROVAL_TTL_MS = 5 * 60_000;

export const RequestBodySchema = z.object({ action: GovernedActionSchema, expiresAt: z.string().datetime() });
export const RedeemBodySchema = z.object({ approval: z.string(), action: GovernedActionSchema });

interface ApprovalRequest {
  requestId: string;
  action: GovernedAction;
  actionHash: string;
  requestedBy: string;
  requestedAt: string;
  expiresAt: string;
  /** 'pending', or the outcome of the final decision */
  status: 'pending' | DecisionRecord['outcome'];
  approvalId?: string;
  approval?: string;
  redeemedAt?: string;
  redeemedBy?: string;
}

export interface Refusal {
  status: 400 | 403 | 404 | 409;
  error: string;
}

/** GOVERNANCE_SIGNING_KEY: base64 PKCS8 Ed25519 private key. Unset = new key on every start. */
export function loadSigningKey(raw: string | undefined): KeyObject {
  if (!raw?.trim()) return generateKeyPairSync('ed25519').privateKey;
  let key: KeyObject | undefined;
  try {
    key = createPrivateKey({ key: Buffer.from(raw, 'base64'), format: 'der', type: 'pkcs8' });
  } catch {
    // Reported below, without any key material
  }
  if (key?.asymmetricKeyType !== 'ed25519') {
    throw new Error('GOVERNANCE_SIGNING_KEY is not a base64 PKCS8 Ed25519 private key');
  }
  return key;
}

export class ApprovalStore {
  private readonly requests = new Map<string, ApprovalRequest>();
  readonly publicKey: string;

  constructor(private readonly key: KeyObject) {
    this.publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64');
  }

  async create(action: GovernedAction, expiresAt: string, requestedBy: string): Promise<ApprovalRequest> {
    const request: ApprovalRequest = {
      requestId: randomUUID(),
      action,
      actionHash: await hashAction(action),
      requestedBy,
      requestedAt: new Date().toISOString(),
      expiresAt,
      status: 'pending',
    };
    this.requests.set(request.requestId, request);
    return request;
  }

  /** The signed approval is included only for the agent that made the request. */
  get(requestId: string, viewerId?: string) {
    const request = this.requests.get(requestId);
    if (!request) return null;
    const { approval, ...rest } = request;
    return {
      ...rest,
      status: request.status === 'pending' && isPast(request.expiresAt) ? ('expired' as const) : request.status,
      ...(approval && viewerId === request.requestedBy ? { approval } : {}),
    };
  }

  listPending() {
    return [...this.requests.keys()].map((id) => this.get(id)).filter((r) => r?.status === 'pending');
  }

  /** Why this decision cannot be applied to its request, or null if it can. */
  checkDecision(record: DecisionRecord): Refusal | null {
    if (!record.requestId) return null;
    const request = this.requests.get(record.requestId);
    if (!request) return { status: 404, error: 'Approval request not found' };
    if (record.actionHash !== request.actionHash || record.governedActionId !== request.action.action.id) {
      return { status: 409, error: 'The action you decided on is not the action that was requested' };
    }
    if (request.status !== 'pending') return { status: 409, error: `Request is already ${request.status}` };
    if (record.outcome !== 'approved') return null;

    if (isPast(request.expiresAt)) return { status: 409, error: 'Request has expired' };
    if (record.modifications) {
      return { status: 400, error: 'A changed action needs a new request: the approval covers the original only' };
    }
    // requiredAuthority is the agent's own claim, so 'approve' is the minimum
    if (!hasAuthority(record.decidedAt, 'approve') || !hasAuthority(record.decidedAt, request.action.requiredAuthority)) {
      return { status: 403, error: `'${record.decidedAt}' authority cannot approve this action` };
    }
    const blocker = getPreconditionBlocker(request.action, record.decidedAt, record.rationale);
    return blocker ? { status: 409, error: blocker } : null;
  }

  /** Apply a stored decision. Call right after checkDecision(), with no await in between. */
  applyDecision(record: DecisionRecord): void {
    const request = record.requestId ? this.requests.get(record.requestId) : undefined;
    // Deferred and escalated requests stay open for another decision
    if (!request || record.outcome === 'deferred' || record.outcome === 'escalated') return;
    request.status = record.outcome;
    if (record.outcome !== 'approved') return;

    const claims: ApprovalClaims = {
      approvalId: randomUUID(),
      requestId: request.requestId,
      actionHash: request.actionHash,
      requestedBy: request.requestedBy,
      approvedBy: record.deciderId,
      authority: record.decidedAt,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Math.min(Date.parse(request.expiresAt), Date.now() + APPROVAL_TTL_MS)).toISOString(),
    };
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    request.approvalId = claims.approvalId;
    request.approval = `${payload}.${sign(null, Buffer.from(payload), this.key).toString('base64url')}`;
  }

  /** Use up an approval. Returns null on success. */
  async redeem(approval: string, action: GovernedAction, redeemedBy: string): Promise<Refusal | null> {
    let claims: ApprovalClaims;
    try {
      claims = await verifyApproval(approval, this.publicKey, action);
    } catch (err) {
      return { status: 403, error: err instanceof Error ? err.message : 'Invalid approval' };
    }
    // No await from here on, so two concurrent calls cannot both succeed
    const request = this.requests.get(claims.requestId);
    if (!request || request.approvalId !== claims.approvalId) return { status: 404, error: 'Unknown approval' };
    if (request.redeemedAt) return { status: 409, error: 'Approval was already used' };
    request.redeemedAt = new Date().toISOString();
    request.redeemedBy = redeemedBy;
    return null;
  }
}

function isPast(iso: string): boolean {
  return Date.parse(iso) <= Date.now();
}

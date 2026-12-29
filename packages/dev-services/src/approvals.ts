/**
 * Approval requests and the signed, single-use approvals they lead to.
 *
 * ponytail: in memory, like audit-db. A restart drops open requests and voids
 * unredeemed approvals (fails closed). With several server instances,
 * `redeem` needs an atomic update in a shared database.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { isAgent, type Principal } from './governance-auth.js';
import {
  GovernedActionSchema,
  applyAssessment,
  assessRisk,
  getApprovalBlocker,
  hasAuthority,
  hashAction,
  hashPerception,
  verifyApproval,
  type ApprovalClaims,
  type DecisionRecord,
  type GovernedAction,
  type RiskAssessment,
  type SituationalPerception,
} from '@hari/core';

/** An approval must be used within this time, or before the request expires if that is sooner. */
const APPROVAL_TTL_MS = 5 * 60_000;

export const RedeemBodySchema = z.object({ approval: z.string(), action: GovernedActionSchema });

interface ApprovalRequest {
  requestId: string;
  action: GovernedAction;
  actionHash: string;
  perception: SituationalPerception;
  perceptionHash: string;
  assessment: RiskAssessment;
  requestedBy: string;
  requestedAt: string;
  expiresAt: string;
  /** 'pending', or the outcome of the final decision */
  status: 'pending' | DecisionRecord['outcome'];
  /** Why it was not approved, for the agent */
  reason?: string;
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

/** GOVERNANCE_IRREVERSIBLE_DELAY_MS: minimum time between reading and approving an irreversible action. */
export function loadIrreversibleDelay(raw: string | undefined): number {
  if (!raw?.trim()) return 10_000;
  const ms = Number(raw);
  if (!Number.isInteger(ms) || ms < 0) throw new Error('GOVERNANCE_IRREVERSIBLE_DELAY_MS must be a whole number, 0 or more');
  return ms;
}

export class ApprovalStore {
  private readonly requests = new Map<string, ApprovalRequest>();
  /** Person ID → the one request they have open. One at a time, so that waiting times cannot overlap. */
  private readonly opened = new Map<string, { requestId: string; at: number }>();
  readonly publicKey: string;

  constructor(private readonly key: KeyObject, private readonly irreversibleDelayMs: number) {
    this.publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64');
  }

  async create(
    action: GovernedAction, perception: SituationalPerception, agent: Extract<Principal, { role: 'agent' }>,
  ): Promise<ApprovalRequest | Refusal> {
    const assessment = assessRisk(action, perception, agent.reversible?.includes(action.action.id) ?? false);
    if (assessment.reversibility === 'irreversible' && perception.effects.length === 0 && !perception.effectsUnavailable) {
      return {
        status: 400,
        error: 'perception.effects: this action counts as irreversible, so measure what it changes, or say in perception.effectsUnavailable why that is not possible',
      };
    }
    const request: ApprovalRequest = {
      requestId: randomUUID(),
      action,
      actionHash: await hashAction(action),
      perception,
      perceptionHash: await hashPerception(perception),
      assessment,
      requestedBy: agent.id,
      requestedAt: new Date().toISOString(),
      expiresAt: perception.view.expiresAt as string, // guaranteed by ApprovalRequestSchema
      status: 'pending',
    };
    this.requests.set(request.requestId, request);
    return request;
  }

  /**
   * What `viewer` may see, or null. Only the requesting agent gets the signed
   * approval. For a person this opens the request and starts their waiting time,
   * unless they already have it open.
   */
  get(requestId: string, viewer: Principal) {
    const request = this.requests.get(requestId);
    const agent = isAgent(viewer);
    if (!request || (agent && request.requestedBy !== viewer.id)) return null;
    if (!agent && this.openedAt(requestId, viewer.id) === undefined) this.opened.set(viewer.id, { requestId, at: Date.now() });
    const { approval, ...rest } = request;
    return {
      ...rest,
      status: request.status === 'pending' && isPast(request.expiresAt) ? ('expired' as const) : request.status,
      ...(agent ? { approval } : { approvableInMs: this.waitMs(request, this.openedAt(requestId, viewer.id)) }),
    };
  }

  /** Enough to choose a request, not to decide on it: that takes get(), which starts the waiting time. */
  listPending() {
    return [...this.requests.values()]
      .filter((r) => r.status === 'pending' && !isPast(r.expiresAt))
      .map(({ requestId, action, perception, assessment, requestedBy, requestedAt, expiresAt }) => ({
        requestId,
        label: action.action.label,
        question: perception.originatingQuestion,
        reversibility: assessment.reversibility,
        requestedBy,
        requestedAt,
        expiresAt,
      }));
  }

  /** When this person opened the request, if it is the one they have open. */
  private openedAt(requestId: string, personId: string): number | undefined {
    const current = this.opened.get(personId);
    return current?.requestId === requestId ? current.at : undefined;
  }

  /** Time left before someone who opened the request at `openedAt` may approve it. */
  private waitMs({ action, assessment }: ApprovalRequest, openedAt = Date.now()): number {
    const delay = Math.max(
      action.action.safety?.confirmationDelay ?? 0,
      assessment.reversibility === 'irreversible' ? this.irreversibleDelayMs : 0,
    );
    return Math.max(0, openedAt + delay - Date.now());
  }

  /** Why this decision cannot be applied to its request, or null if it can. */
  checkDecision(record: DecisionRecord): Refusal | null {
    if (!record.requestId) return null;
    const request = this.requests.get(record.requestId);
    if (!request) return { status: 404, error: 'Approval request not found' };
    if (record.actionHash !== request.actionHash || record.governedActionId !== request.action.action.id) {
      return { status: 409, error: 'The action you decided on is not the action that was requested' };
    }
    if (record.perceptionHash !== request.perceptionHash) {
      return { status: 409, error: 'The perception you decided on is not the one that was submitted' };
    }
    if (request.status !== 'pending') return { status: 409, error: `Request is already ${request.status}` };
    if (record.outcome !== 'approved') return null;

    if (isPast(request.expiresAt)) return { status: 409, error: 'Request has expired' };
    if (record.modifications) {
      return { status: 400, error: 'A changed action needs a new request: the approval covers the original only' };
    }
    // Not request.action: what it says about its own risk is only the agent's claim
    const judged = applyAssessment(request.action, request.assessment);
    if (!hasAuthority(record.decidedAt, judged.requiredAuthority)) {
      return { status: 403, error: `'${record.decidedAt}' authority cannot approve this action` };
    }
    const blocker = getApprovalBlocker(judged, record.decidedAt, record.rationale);
    if (blocker) return { status: 409, error: blocker };

    const openedAt = this.openedAt(request.requestId, record.deciderId);
    if (openedAt === undefined) return { status: 409, error: 'You do not have this request open. Open it again to approve it' };
    const wait = this.waitMs(request, openedAt);
    return wait > 0 ? { status: 409, error: `Too early: take another ${Math.ceil(wait / 1000)}s to consider this action` } : null;
  }

  /** Fill in what the server knows itself, instead of trusting the client's claims. */
  completeDecision(record: DecisionRecord): DecisionRecord {
    const request = record.requestId ? this.requests.get(record.requestId) : undefined;
    if (!request) return record;
    const openedAt = this.openedAt(request.requestId, record.deciderId);
    return {
      ...record,
      perceptionId: request.perception.perceptionId,
      situationId: request.perception.view.situationId,
      questionId: request.perception.questionId,
      deliberationTimeMs: openedAt === undefined ? undefined : Date.now() - openedAt,
    };
  }

  /** Apply a stored decision. Call right after checkDecision(), with no await in between. */
  applyDecision(record: DecisionRecord): void {
    const request = record.requestId ? this.requests.get(record.requestId) : undefined;
    // Deferred and escalated requests stay open for another decision
    if (!request || record.outcome === 'deferred' || record.outcome === 'escalated') return;
    request.status = record.outcome;
    if (record.outcome !== 'approved') {
      request.reason = record.rationale;
      return;
    }

    const claims: ApprovalClaims = {
      approvalId: randomUUID(),
      requestId: request.requestId,
      actionHash: request.actionHash,
      perceptionId: request.perception.perceptionId,
      perceptionHash: request.perceptionHash,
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

/**
 * Who may write to the governance server, and as whom.
 *
 * GOVERNANCE_TOKENS is a JSON object mapping bearer tokens to people and agents:
 *   {"<token>": {"id": "alice", "maxAuthority": "approve"},
 *    "<token>": {"id": "deploy-bot", "role": "agent", "reversible": ["restart-replica"]}}
 *
 * `reversible` lists the action IDs of this agent that can be undone. All its
 * other actions count as irreversible, whatever the agent says.
 *
 * People decide. Agents request approvals and redeem them, but never decide.
 * Never give a person's token to an agent.
 *
 * ponytail: static tokens, no expiry or revocation without a restart.
 * Swap `authenticate` for OIDC/JWT verification before production use.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AuthorityModeSchema, DecisionRecordSchema, hasAuthority, type DecisionRecord } from '@hari/core';

// Strict: an entry with both role and maxAuthority is a mistake, not a choice
const PrincipalSchema = z.union([
  z.object({ id: z.string().min(1), maxAuthority: AuthorityModeSchema }).strict(),
  z.object({ id: z.string().min(1), role: z.literal('agent'), reversible: z.array(z.string()).optional() }).strict(),
]);
export type Principal = z.infer<typeof PrincipalSchema>;

const TokensSchema = z.record(z.string().min(16, 'tokens need at least 16 characters'), PrincipalSchema);

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Throws on malformed config: a typo must not silently change who has access. */
export function loadPrincipals(raw: string | undefined): Map<string, Principal> {
  if (!raw?.trim()) return new Map();
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    // Not the original error: its message can quote the tokens
    throw new Error('GOVERNANCE_TOKENS is not valid JSON');
  }
  const parsed = TokensSchema.safeParse(json);
  if (!parsed.success) {
    // Messages only: issue paths contain the tokens
    throw new Error(`GOVERNANCE_TOKENS is invalid: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
  }
  // Keyed by hash, so lookup time reveals nothing about the token
  return new Map(Object.entries(parsed.data).map(([token, p]) => [hash(token), p]));
}

export function authenticate(principals: Map<string, Principal>, header: string | undefined): Principal | null {
  const token = /^Bearer (\S+)$/i.exec(header ?? '')?.[1];
  return (token && principals.get(hash(token))) || null;
}

export function isAgent(principal: Principal): principal is Extract<Principal, { role: 'agent' }> {
  return 'role' in principal;
}

export type DecisionCheck =
  | { ok: true; record: DecisionRecord }
  | { ok: false; status: 400 | 403; error: string };

/** Check a submitted decision against the person who sent it. */
export function checkDecision(principal: Principal, body: unknown): DecisionCheck {
  if (isAgent(principal)) return { ok: false, status: 403, error: 'Agents cannot record decisions' };
  const parsed = DecisionRecordSchema.safeParse(body);
  if (!parsed.success) {
    const error = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    return { ok: false, status: 400, error };
  }
  const record = parsed.data;
  if (record.deciderId !== principal.id) {
    return { ok: false, status: 403, error: 'deciderId does not match the authenticated user' };
  }
  if (!hasAuthority(principal.maxAuthority, record.decidedAt)) {
    return { ok: false, status: 403, error: `'${record.decidedAt}' exceeds your maximum authority '${principal.maxAuthority}'` };
  }
  // Server time: the client's clock is a claim, and could backdate a decision
  return { ok: true, record: { ...record, timestamp: new Date().toISOString() } };
}

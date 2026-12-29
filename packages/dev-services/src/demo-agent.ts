/**
 * Asks for two approvals and waits, to try out the approval screen.
 * Executes nothing real. Usage: AGENT_TOKEN=... pnpm run dev:agent
 */
import { randomUUID } from 'node:crypto';
import { ApprovalDeniedError, ApprovalGate, type GovernedActionInput, type SituationalPerceptionInput } from '@hari/core';

const serverUrl = process.env.GOVERNANCE_URL ?? 'http://localhost:3005';
const token = process.env.AGENT_TOKEN;
if (!token) throw new Error('Set AGENT_TOKEN to an agent token from GOVERNANCE_TOKENS');

// Demo only: a real executor has the public key in its configuration
const { publicKey } = (await (await fetch(`${serverUrl}/api/approvals/key`)).json()) as { publicKey: string };
const gate = new ApprovalGate({ serverUrl, token, publicKey });

function perceive(
  question: string, answerSummary: string, confidence: number,
  rest: Pick<SituationalPerceptionInput, 'evidence' | 'effects' | 'effectsUnavailable' | 'recommendations'> & { unknowns: string[]; systems: string[]; type: string; data: Record<string, unknown> },
): SituationalPerceptionInput {
  const now = Date.now();
  const scope = { systems: rest.systems };
  return {
    perceptionId: randomUUID(), schemaVersion: '1.0.0', originatingQuestion: question, scope,
    submittedAt: new Date(now).toISOString(), evidence: rest.evidence, effects: rest.effects, effectsUnavailable: rest.effectsUnavailable, recommendations: rest.recommendations,
    view: {
      situationId: randomUUID(), question, answerSummary, scope, confidence, unknowns: rest.unknowns,
      generatedAt: new Date(now).toISOString(), expiresAt: new Date(now + 10 * 60_000).toISOString(),
      renderContract: {
        version: '1.0.0', intentId: randomUUID(), type: rest.type, domain: 'cloudops',
        primaryGoal: question, confidence, data: rest.data,
      },
    },
  };
}

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

const perceptions = [
  perceive('Is the eu-payments cluster at risk, and what is the safest fix?', 'Yes. At this rate reads go stale in about 4 minutes.', 0.84, {
    systems: ['eu-payments'],
    evidence: [
      { claim: 'Replication lag on db-3 rose from 120 ms to 480 ms in 8 minutes', source: 'postgres exporter', confidence: 0.97 },
      { claim: 'db-2 lag is steady at 40 ms', source: 'postgres exporter', confidence: 0.97 },
    ],
    effectsUnavailable: 'A restart cannot be tried out on a copy',
    recommendations: [{ action: 'Restart db-3', rationale: 'Clears the stuck replay process', confidence: 0.84 }],
    unknowns: ['Cache hit ratio: no data for the last 2 minutes'],
    type: 'timeline',
    data: {
      events: [
        { id: '1', title: 'db-3: lag 120 ms, normal', timestamp: minutesAgo(8), status: 'completed' },
        { id: '2', title: 'db-3: replay process stops responding', timestamp: minutesAgo(6), status: 'failed' },
        { id: '3', title: 'db-3: lag 480 ms', timestamp: minutesAgo(0), status: 'in_progress' },
      ],
    },
  }),
  perceive('Can invoices_2019 be dropped to free space on the primary?', 'Probably. Nothing has read it recently, but the backup is not confirmed.', 0.71, {
    systems: ['billing', 'reporting'],
    evidence: [
      { claim: 'The primary disk is 94% full', source: 'node exporter', confidence: 0.99 },
      { claim: 'No reads of invoices_2019 in 90 days', source: 'pg_stat_user_tables', confidence: 0.8 },
    ],
    // Made up, like the rest of this demo. examples/claude measures them with a dry run.
    effects: [
      { what: 'table invoices_2019', before: '1,204,311 rows', after: 'does not exist' },
      { what: 'free disk space', before: '6%', after: '18%' },
    ],
    recommendations: [{ action: 'Drop invoices_2019', rationale: 'Frees 210 GB at once', confidence: 0.71 }],
    unknowns: ['Whether a verified backup exists', 'Whether finance must keep these invoices'],
    type: 'comparison',
    data: {
      largest_tables: [
        { table: 'invoices_2019', size: '210 GB', last_read: 'over 90 days ago' },
        { table: 'invoices', size: '160 GB', last_read: 'today' },
        { table: 'audit_log', size: '45 GB', last_read: 'today' },
      ],
    },
  }),
];

const actions: GovernedActionInput[] = [
  {
    action: { id: 'restart-replica', label: 'Restart replica', payload: { cluster: 'eu-payments', replica: 'db-3' } },
    intent: 'Replication lag on db-3 has grown from 120 ms to 480 ms in 8 minutes',
    impactScope: { scope: 'team', affectedSystems: ['eu-payments'], downstreamEffects: 'Reads move to db-2 for about 90 seconds' },
    reversibility: 'fully_reversible',
    requiredAuthority: 'approve',
    preconditions: [{ description: 'db-2 is healthy', status: 'met' }],
    actionConfidence: 0.84,
  },
  {
    action: { id: 'drop-table', label: 'Drop table', variant: 'destructive', payload: { database: 'billing', table: 'invoices_2019' } },
    intent: 'Free 210 GB on the primary, which is 94% full',
    impactScope: { scope: 'org', affectedSystems: ['billing', 'reporting'] },
    reversibility: 'irreversible',
    requiredAuthority: 'approve',
    preconditions: [{ description: 'A verified backup exists', status: 'unknown', resolution: 'Check the backup log for invoices_2019' }],
    actionConfidence: 0.71,
    alternatives: [{ description: 'Add a disk', rejectionReason: 'Takes about 6 hours' }],
  },
];

await Promise.all(actions.map(async (action, i) => {
  console.log(`[agent] waiting for approval: ${action.action.label}`);
  try {
    await gate.run(action, perceptions[i], (a) => console.log(`[agent] approved, would now run: ${a.action.label}`, a.action.payload));
  } catch (err) {
    if (!(err instanceof ApprovalDeniedError)) throw err;
    console.log(`[agent] not running ${action.action.label}: ${err.status}${err.reason ? ` (${err.reason})` : ''}`);
  }
}));

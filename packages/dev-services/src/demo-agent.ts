/**
 * Asks for two approvals and waits, to try out the approval screen.
 * Executes nothing real. Usage: AGENT_TOKEN=... pnpm run dev:agent
 */
import { ApprovalDeniedError, ApprovalGate, type GovernedActionInput } from '@hari/core';

const serverUrl = process.env.GOVERNANCE_URL ?? 'http://localhost:3005';
const token = process.env.AGENT_TOKEN;
if (!token) throw new Error('Set AGENT_TOKEN to an agent token from GOVERNANCE_TOKENS');

// Demo only: a real executor has the public key in its configuration
const { publicKey } = (await (await fetch(`${serverUrl}/api/approvals/key`)).json()) as { publicKey: string };
const gate = new ApprovalGate({ serverUrl, token, publicKey });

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

const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
await Promise.all(actions.map(async (action) => {
  console.log(`[agent] waiting for approval: ${action.action.label}`);
  try {
    await gate.run(action, expiresAt, (a) => console.log(`[agent] approved, would now run: ${a.action.label}`, a.action.payload));
  } catch (err) {
    if (!(err instanceof ApprovalDeniedError)) throw err;
    console.log(`[agent] not running ${action.action.label}: ${err.status}`);
  }
}));

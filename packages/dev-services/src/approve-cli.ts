/**
 * Decide on waiting agent requests in the terminal.
 * Usage: APPROVER_TOKEN=... pnpm run approve [--override]
 *
 * It enforces nothing: the governance server does. This client shows each
 * request, asks, and sends back hashes of what it showed.
 */
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import {
  GovernanceAuditClient,
  OVERRIDE_DURATION_MS,
  applyAssessment,
  getApprovalBlocker,
  hasAuthority,
  hashAction,
  hashPerception,
  visibleJson,
  visibleText,
  type AuthorityMode,
  type DecisionRecord,
  type PendingApprovalRequest,
} from '@hari/core';

const OUTCOMES: Record<string, DecisionRecord['outcome']> = { a: 'approved', r: 'rejected', d: 'deferred', e: 'escalated' };

const percent = (n: number) => `${Math.round(n * 100)}% confident`;
const message = (err: unknown) => visibleText(err instanceof Error ? err.message : String(err));

/**
 * Print agent text behind a '|' on every row, so that it cannot pass for ours.
 * ponytail: counts characters, so rows of double-width characters can still wrap.
 */
function quote(text: string): void {
  const width = Math.max(20, (process.stdout.columns ?? 100) - 5);
  const rows = visibleText(text).match(new RegExp(`.{1,${width}}(?:\\s|$)|.{1,${width}}`, 'gu')) ?? [''];
  for (const row of rows) console.log(`  | ${row}`);
}

function section(title: string, items: string[], empty?: string): void {
  if (items.length === 0 && !empty) return;
  console.log(`\n${title}`);
  if (items.length === 0) console.log(`  ${empty}`);
  items.forEach((item) => quote(`- ${item}`));
}

function show({ action: claimed, assessment, perception, requestedBy, expiresAt }: PendingApprovalRequest): void {
  const action = applyAssessment(claimed, assessment);
  const { view, evidence, effects, effectsUnavailable, recommendations } = perception;
  const { impactScope: impact } = action;
  const optional = (label: string, value?: string) => (value ? [`${label}: ${value}`] : []);

  console.log(`\n${'='.repeat(60)}\nRequested by ${visibleText(requestedBy)}. Expires ${new Date(expiresAt).toLocaleTimeString()}.`);
  console.log("Lines starting with '|' come from the agent or its service and are not verified by HARI.");
  if (assessment.warnings.length > 0) console.log('\nBEFORE YOU DECIDE');
  assessment.warnings.forEach((w) => console.log(`  ! ${w}`));
  section('QUESTION', [perception.originatingQuestion]);
  section('ANSWER', [`${view.answerSummary ?? '(none)'} (${percent(view.confidence)})`]);
  section('WHAT CHANGES (measured by the service that runs the action)',
    effects.map((e) => `${e.what}: ${e.before} -> ${e.after}${e.before === e.after ? ' (no change)' : ''}`),
    "Not measured. You only have the agent's word for it.");
  if (effects.length === 0 && effectsUnavailable) quote(`The reason given: ${effectsUnavailable}`);
  section('EVIDENCE', evidence.map((e) => `${e.claim} (source: ${e.source}, ${percent(e.confidence)})`));
  section('NOT KNOWN', view.unknowns, 'The agent lists no unknowns.');
  section('ASSUMED', view.assumptions);
  section('RECOMMENDED', recommendations.map((r) => `${r.action}: ${r.rationale} (${percent(r.confidence)})`));
  section('ACTION', [
    `${action.action.label} (${percent(action.actionConfidence)})`,
    `Why: ${action.intent}`,
    `Reversibility: ${action.reversibility.replace('_', ' ').toUpperCase()}`,
    ...optional('Can be reversed for', action.reversalWindow),
    `Affects: ${impact.scope}: ${impact.affectedSystems.join(', ')}`,
    ...optional('Downstream', impact.downstreamEffects),
    ...optional('Impact', impact.estimatedImpact),
  ]);
  console.log('\nPARAMETERS');
  visibleJson(action.action.payload ?? {}).split('\n').forEach(quote);
  section('PRECONDITIONS', action.preconditions.map((p) =>
    `[${p.status.toUpperCase()}] ${p.description}${p.resolution ? ` (to resolve: ${p.resolution})` : ''}`));
  section('ALTERNATIVES CONSIDERED', action.alternatives.map((a) => `${a.description}: ${a.rejectionReason}`));
  if (Object.keys(view.renderContract.data).length > 0) {
    console.log("\nTHE AGENT'S OWN VIEW");
    visibleJson(view.renderContract.data).split('\n').forEach(quote);
  }
}

function fail(text: string): never {
  console.error(text);
  process.exit(1);
}

const token = process.env.APPROVER_TOKEN;
if (!token) fail("Set APPROVER_TOKEN to a person's token from GOVERNANCE_TOKENS");
const audit = new GovernanceAuditClient({
  baseUrl: process.env.GOVERNANCE_URL ?? 'http://localhost:3005',
  authToken: token,
  onError: () => {}, // recordDecision also throws, and is reported below
});

const load = async () => {
  const me = await audit.whoAmI();
  if (me.role === 'agent') fail("This is an agent token. Agents cannot decide on requests: use a person's token.");
  return { me, requests: await audit.listPendingRequests() };
};
const { me, requests } = await load().catch((err: unknown) => fail(`Cannot load requests: ${message(err)}`));

const max: AuthorityMode = me.maxAuthority ?? 'observe';
const override = process.argv.includes('--override');
if (override && max !== 'override') fail(`You have '${max}' authority, not 'override'.`);
// Override is never the default: it takes an explicit flag and a reason
const mode: AuthorityMode = !override && max === 'override' ? 'approve' : max;

const overrideEndsAt = override ? Date.now() + OVERRIDE_DURATION_MS : Infinity;

const rl = createInterface({ input: process.stdin, output: process.stdout });
rl.on('close', () => {
  console.log('\nStopped.');
  process.exit(130);
});

/** Ask until there is a decision. Null = skip. */
async function ask(request: PendingApprovalRequest, approvableAt: number): Promise<Pick<DecisionRecord, 'outcome' | 'rationale'> | null> {
  const action = applyAssessment(request.action, request.assessment);
  for (;;) {
    const key = (await rl.question('\n[a]pprove  [r]eject  [d]efer  [e]scalate  [f]ull request  [s]kip > ')).trim().toLowerCase();
    if (key === 's') return null;
    if (key === 'f') visibleJson({ action: request.action, perception: request.perception }).split('\n').forEach(quote);
    const outcome = Object.hasOwn(OUTCOMES, key) ? OUTCOMES[key] : undefined;
    if (!outcome) continue;

    if (outcome !== 'approved') {
      return { outcome, rationale: (await rl.question(`Reason (optional${outcome === 'rejected' ? ', the agent will see it' : ''}) > `)).trim() || undefined };
    }

    const needed = action.requiredAuthority;
    const blocker = hasAuthority(mode, needed)
      ? getApprovalBlocker(action, mode, 'any reason')
      : `it needs '${needed}' authority and you are using '${mode}'`;
    if (blocker) {
      console.log(`You cannot approve this: ${visibleText(blocker)}`);
      continue;
    }
    const required = getApprovalBlocker(action, mode) !== null;
    const rationale = (await rl.question(`Reason (${required ? 'required' : 'optional'}) > `)).trim() || undefined;
    if (required && !rationale) {
      console.log('Not approved: this action needs a written reason.');
      continue;
    }
    const wait = approvableAt - Date.now();
    if (wait > 0) {
      console.log(`Take another ${Math.ceil(wait / 1000)}s to consider this. Anything you enter now is ignored.`);
      await new Promise((r) => setTimeout(r, wait));
    }
    // Asked after the wait, so that the person can still change their mind
    if ((await rl.question(`Type yes to approve "${visibleText(action.action.label)}" > `)).trim().toLowerCase() === 'yes') {
      if (Date.now() < overrideEndsAt) return { outcome, rationale };
      console.log('Override has ended. Start again with --override if you still need it.');
    }
    console.log('Not approved.');
  }
}

console.log(`${requests.length} waiting. Deciding as ${visibleText(me.id)} with ${mode} authority.`);
for (const { requestId } of requests) {
  try {
    // One by one, as the person gets to it: this starts the waiting time
    const request = await audit.openRequest(requestId);
    // A duration, not a timestamp, from the server: the two clocks may differ
    const approvableAt = Date.now() + request.approvableInMs;
    show(request);
    const decision = await ask(request, approvableAt);
    if (!decision) continue;
    await audit.recordDecision({
      ...decision,
      decisionId: randomUUID(),
      governedActionId: request.action.action.id,
      requestId,
      actionHash: await hashAction(request.action),
      perceptionHash: await hashPerception(request.perception),
      decidedAt: mode,
      deciderId: me.id,
      timestamp: new Date().toISOString(),
    });
    console.log(`Recorded: ${decision.outcome}.`);
  } catch (err) {
    process.exitCode = 1;
    console.log(`Decision not confirmed: ${message(err)}`);
  }
}
rl.removeAllListeners('close');
rl.close();

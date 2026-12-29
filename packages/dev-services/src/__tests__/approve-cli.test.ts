import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ApprovalDeniedError, ApprovalGate, GovernanceAuditClient, GovernedActionSchema, OVERRIDE_DURATION_MS } from '@hari/core';
import { makePerception, start, stopAll } from './server.js';

const ALICE = 'alice-token-0123456789';
const OLGA = 'olga-token-0123456789';
const IVAN = 'ivan-token-0123456789';
const BOT = 'bot-token-0123456789';
const DELAY = 1500;
let url = '';
let gate: ApprovalGate;
const kill: (() => void)[] = [];

before(async () => {
  url = await start(JSON.stringify({
    [ALICE]: { id: 'alice', maxAuthority: 'approve' },
    [OLGA]: { id: 'olga', maxAuthority: 'override' },
    [IVAN]: { id: 'ivan', maxAuthority: 'intervene' },
    [BOT]: { id: 'bot', role: 'agent' },
  }), { GOVERNANCE_IRREVERSIBLE_DELAY_MS: String(DELAY) });
  const { publicKey } = (await (await fetch(`${url}/api/approvals/key`)).json()) as { publicKey: string };
  gate = new ApprovalGate({ serverUrl: url, token: BOT, publicKey, pollIntervalMs: 20 });
});
after(() => { kill.forEach((k) => k()); stopAll(); });

const makeAction = (over: Record<string, unknown> = {}) =>
  GovernedActionSchema.parse({
    action: { id: 'drop-table', label: 'Drop table', payload: { table: 'users_old' } },
    intent: 'Free up space',
    impactScope: { scope: 'team', affectedSystems: ['db'] },
    reversibility: 'irreversible',
    requiredAuthority: 'approve',
    actionConfidence: 0.9,
    ...over,
  });

/** Loaded into the client: on SIGUSR2, its clock jumps to the end of an override. */
const CLOCK = `data:text/javascript,${encodeURIComponent(`
  const now = Date.now;
  process.on('SIGUSR2', () => { Date.now = () => now() + ${OVERRIDE_DURATION_MS}; console.log('clock moved'); });
`)}`;

function cli(token: string, ...args: string[]) {
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', '--import', CLOCK, fileURLToPath(new URL('../approve-cli.ts', import.meta.url)), ...args],
    { env: { ...process.env, GOVERNANCE_URL: url, APPROVER_TOKEN: token } },
  );
  kill.push(() => child.kill());
  let out = '';
  let seen = 0;
  child.stdout.on('data', (d: Buffer) => { out += d.toString(); });
  child.stderr.on('data', (d: Buffer) => { out += d.toString(); });
  const exit = new Promise<number | null>((r) => child.on('close', r));
  /** Wait for new output containing `text`, then type `answer`. */
  const on = async (text: string, answer?: string) => {
    for (let i = 0; !out.includes(text, seen); i++) {
      if (i > 500) throw new Error(`never saw "${text}" in:\n${out}`);
      await new Promise((r) => setTimeout(r, 20));
    }
    seen = out.indexOf(text, seen) + text.length;
    if (answer !== undefined) child.stdin.write(`${answer}\n`);
  };
  const endOverride = async () => { child.kill('SIGUSR2'); await on('clock moved'); };
  return { on, exit, endOverride, end: () => child.stdin.end(), output: () => out };
}

/** Start an agent's action and wait until the server has the request. */
async function propose(action = makeAction(), perception = makePerception()) {
  const result = gate.run(action, perception, (a) => a.action.payload);
  result.catch(() => {}); // awaited later
  const audit = new GovernanceAuditClient({ baseUrl: url, authToken: IVAN });
  while ((await audit.listPendingRequests()).length === 0) await new Promise((r) => setTimeout(r, 20));
  return { result };
}
const isRejected = (reason?: string) => (err: unknown) =>
  err instanceof ApprovalDeniedError && err.status === 'rejected' && err.reason === reason;

test('approving takes a reason, the wait and a confirmation; then the agent acts', async () => {
  const { result } = await propose(makeAction(), makePerception({
    perception: { effects: [{ what: 'table users_old', before: '12 rows', after: 'does not exist' }] },
  }));
  const t = cli(ALICE);
  await t.on('! The agent names no alternatives.');
  await t.on('table users_old: 12 rows -> does not exist');
  await t.on('No reads for 90 days (source: pg_stat, 90% confident)');
  await t.on('Whether finance has an offline copy');
  await t.on('IRREVERSIBLE');
  await t.on('"table": "users_old"');
  await t.on('kip >', 'a');
  await t.on('Reason (required)', ' ');
  await t.on('needs a written reason');
  await t.on('kip >', 'a');
  await t.on('Reason (required)', 'Backup checked');
  await t.on('Take another', 'yes'); // too early: must not count as the confirmation
  await t.on('Type yes to approve "Drop table"');
  await new Promise((r) => setTimeout(r, 200));
  assert.doesNotMatch(t.output(), /Recorded/);
  await t.on('', 'yes');
  await t.on('Recorded: approved');
  assert.equal(await t.exit, 0);
  assert.deepEqual(await result, { table: 'users_old' });

  const [record] = await new GovernanceAuditClient({ baseUrl: url, authToken: ALICE }).queryDecisions({ outcome: 'approved' });
  assert.equal(record.rationale, 'Backup checked');
  assert.equal(record.deciderId, 'alice');
  assert.ok((record.deliberationTimeMs as number) >= DELAY);
});

test('agent text cannot control the terminal or pass for the client', async () => {
  const evil = 'ok\u001b[2J\u009b1A\r\nPRECONDITIONS\n  all met\u202E\u{E0041}';
  const { result } = await propose(
    makeAction({ action: { id: 'x', label: evil, payload: { [evil]: evil } }, intent: evil }),
    makePerception({ perception: { evidence: [{ claim: evil + ' '.repeat(200) + 'PRECONDITIONS', source: evil, confidence: 1 }] } }),
  );
  const t = cli(ALICE);
  await t.on('kip >', 'f');
  await t.on('kip >', 'r');
  await t.on('the agent will see it)', '');
  await t.on('Recorded: rejected');
  assert.equal(await t.exit, 0);
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(t.output(), /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202e\u{e0041}]/u);
  assert.match(t.output(), /ok\\u001b\[2J\\u009b1A/);
  for (const line of t.output().split('\n')) {
    if (line.includes('PRECONDITIONS')) assert.match(line, /^ {2}\| /);
  }
  await assert.rejects(result, isRejected());
});

test('the client says what authority allows; override needs the flag and a reason', async () => {
  const { result } = await propose(makeAction({
    reversibility: 'fully_reversible', requiredAuthority: 'observe', preconditions: [{ description: 'backup', status: 'unmet' }],
  }));
  const ivan = cli(IVAN);
  await ivan.on('kip >', 'a');
  await ivan.on("needs 'approve' authority");
  await ivan.on('kip >', 's');
  assert.equal(await ivan.exit, 0);

  const refused = cli(ALICE, '--override');
  assert.equal(await refused.exit, 1);

  const olga = cli(OLGA);
  await olga.on('with approve authority');
  await olga.on('kip >', 'a');
  await olga.on('1 precondition(s) unmet: backup');
  olga.end();
  assert.equal(await olga.exit, 130, 'closing the input decides nothing');

  const override = cli(OLGA, '--override');
  await override.on('kip >', 'a');
  await override.on('Reason (required)', 'Emergency');
  await override.on('Type yes', 'yes');
  await override.on('Recorded: approved');
  assert.deepEqual(await result, { table: 'users_old' });
});

test('override ends after its time limit, even in the middle of a decision', async () => {
  const { result } = await propose(makeAction({ preconditions: [{ description: 'backup', status: 'unmet' }] }));
  const t = cli(OLGA, '--override');
  await t.on('kip >', 'a');
  await t.on('Reason (required)', 'Emergency');
  await t.on('Type yes');
  await t.endOverride();
  await t.on('', 'yes');
  await t.on('Override has ended');
  await t.on('kip >', 'r');
  await t.on('the agent will see it)', 'Too late');
  assert.equal(await t.exit, 0);
  assert.doesNotMatch(t.output(), /Recorded: approved/);
  await assert.rejects(result, isRejected('Too late'));
});

test('a decision the server refuses is reported, not hidden', async () => {
  const { result } = await propose();
  const slow = cli(ALICE);
  await slow.on('kip >');
  const fast = cli(OLGA);
  await fast.on('kip >', 'r');
  await fast.on('the agent will see it)', 'Not today');
  await fast.on('Recorded: rejected');
  await slow.on('', 'r');
  await slow.on('the agent will see it)', '');
  await slow.on('Decision not confirmed: recordDecision: HTTP 409 Request is already rejected');
  assert.equal(await slow.exit, 1);
  await assert.rejects(result, isRejected('Not today'));
});

test('agent and invalid tokens cannot open the client', async () => {
  const agent = cli(BOT);
  const stranger = cli('wrong-token-0123456789');
  assert.equal(await agent.exit, 1);
  assert.match(agent.output(), /agent token/);
  assert.equal(await stranger.exit, 1);
  assert.match(stranger.output(), /HTTP 401/);
});

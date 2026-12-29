import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AuthorityContextSchema, GovernanceAgentBridge, GovernedActionSchema, MockAgentBridge } from '@hari/core';
import { authenticate, loadPrincipals } from '../governance-auth.js';
import { start, stopAll } from './server.js';

const ALICE = 'alice-token-0123456789';
let url = '';

before(async () => {
  url = await start(JSON.stringify({ [ALICE]: { id: 'alice', maxAuthority: 'approve' } }));
});
after(stopAll);

const decision = (over = {}) => ({
  decisionId: randomUUID(),
  governedActionId: 'drop-db',
  outcome: 'approved',
  decidedAt: 'approve',
  deciderId: 'alice',
  timestamp: new Date().toISOString(),
  ...over,
});

const post = (body: unknown, token?: string, path = '/api/decisions', base = url) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

const stored = (id: string) => fetch(`${url}/api/decisions/${id}`);

test('rejects forged decisions and stores nothing', async () => {
  const cases: [string, object, string | undefined, number][] = [
    ['no token', decision(), undefined, 401],
    ['wrong token', decision(), 'mallory-token-0123456789', 401],
    ['someone else as decider', decision({ deciderId: 'the-ceo' }), ALICE, 403],
    ['more authority than granted', decision({ decidedAt: 'override' }), ALICE, 403],
    ['malformed record', decision({ outcome: 'whatever' }), ALICE, 400],
  ];
  for (const [name, body, token, status] of cases) {
    assert.equal((await post(body, token)).status, status, name);
    assert.equal((await stored((body as { decisionId: string }).decisionId)).status, 404, name);
  }
});

test('views need a token too', async () => {
  const view = { situationId: randomUUID() };
  assert.equal((await post(view, undefined, '/api/views')).status, 401);
  assert.equal((await post(view, ALICE, '/api/views')).status, 201);
});

test('stores a valid decision with server time and never overwrites it', async () => {
  const body = decision({ timestamp: '2001-01-01T00:00:00.000Z' });
  assert.equal((await post(body, ALICE)).status, 201);
  assert.equal((await post({ ...body, outcome: 'rejected' }, ALICE)).status, 409);
  const { decision: saved } = (await (await stored(body.decisionId)).json()) as { decision: typeof body };
  assert.equal(saved.outcome, 'approved');
  assert.ok(Math.abs(Date.now() - Date.parse(saved.timestamp)) < 60_000);
});

test('the bridge can record a decision with its token, and fails without one', async () => {
  const bridge = (auditAuthToken?: string) =>
    new GovernanceAgentBridge({
      delegate: new MockAgentBridge(),
      auditServerUrl: url,
      auditAuthToken,
      authorityContext: AuthorityContextSchema.parse({
        currentMode: 'approve', holderId: 'alice', holderName: 'Alice', enteredAt: new Date().toISOString(),
      }),
    });
  const action = GovernedActionSchema.parse({
    action: { id: 'restart', label: 'Restart' },
    intent: 'Clear lag',
    impactScope: { scope: 'team', affectedSystems: ['db'] },
    reversibility: 'fully_reversible',
    requiredAuthority: 'approve',
    actionConfidence: 0.9,
  });
  const view = { status: 'active' as const, expiresAt: new Date(Date.now() + 60_000).toISOString() };
  const record = await bridge(ALICE).approveAction(action, { view });
  assert.equal((await stored(record!.decisionId)).status, 200);
  await assert.rejects(bridge().approveAction(action, { view }), /401/);
});

test('without configured tokens every write is rejected', async () => {
  const base = await start('');
  assert.equal((await post(decision(), ALICE, '/api/decisions', base)).status, 401);
});

test('bad token config throws without leaking tokens', () => {
  for (const raw of ['{"secret-token-value-1": oops}', '{"short":{"id":"a","maxAuthority":"approve"}}', '{"secret-token-value-1":{"id":"a","maxAuthority":"god"}}']) {
    assert.throws(() => loadPrincipals(raw), (e: Error) => /GOVERNANCE_TOKENS/.test(e.message) && !/secret-token|short"/.test(e.message));
  }
  assert.equal(authenticate(loadPrincipals(undefined), 'Bearer '), null);
});

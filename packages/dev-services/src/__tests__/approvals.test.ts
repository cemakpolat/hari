import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import {
  ApprovalDeniedError,
  ApprovalGate,
  AuthorityContextSchema,
  GovernanceAgentBridge,
  GovernedActionSchema,
  MockAgentBridge,
  hashAction,
  type DecisionRecord,
  type GovernedAction,
} from '@hari/core';
import { loadSigningKey } from '../approvals.js';
import { start, stopAll } from './server.js';

const ALICE = 'alice-token-0123456789';
const IVAN = 'ivan-token-0123456789';
const BOT = 'bot-token-0123456789';
const OTHER_BOT = 'other-bot-token-0123456789';
let url = '';
let publicKey = '';

before(async () => {
  url = await start(JSON.stringify({
    [ALICE]: { id: 'alice', maxAuthority: 'approve' },
    [IVAN]: { id: 'ivan', maxAuthority: 'intervene' },
    [BOT]: { id: 'bot', role: 'agent' },
    [OTHER_BOT]: { id: 'other-bot', role: 'agent' },
  }));
  ({ publicKey } = (await (await fetch(`${url}/api/approvals/key`)).json()) as { publicKey: string });
});
after(stopAll);

const makeAction = (over: Record<string, unknown> = {}, table = 'users_old'): GovernedAction =>
  GovernedActionSchema.parse({
    action: { id: 'drop-table', label: 'Drop table', payload: { table } },
    intent: 'Free up space',
    impactScope: { scope: 'team', affectedSystems: ['db'] },
    reversibility: 'irreversible',
    requiredAuthority: 'approve',
    actionConfidence: 0.9,
    ...over,
  });

const soon = (ms = 60_000) => new Date(Date.now() + ms).toISOString();
const gate = (token = BOT, key = publicKey) =>
  new ApprovalGate({ serverUrl: url, token, publicKey: key, pollIntervalMs: 20 });

const api = async (method: string, path: string, token: string, body?: unknown) => {
  const res = await fetch(url + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

/** Post a decision about `shown`, the action the human saw. */
const decide = async (
  requestId: string, shown: GovernedAction, over: Partial<DecisionRecord> = {}, token = ALICE,
) =>
  (await api('POST', '/api/decisions', token, {
    decisionId: randomUUID(),
    governedActionId: shown.action.id,
    requestId,
    actionHash: await hashAction(shown),
    outcome: 'approved',
    decidedAt: 'approve',
    deciderId: 'alice',
    timestamp: new Date().toISOString(),
    ...over,
  })).status;

const bridge = () =>
  new GovernanceAgentBridge({
    delegate: new MockAgentBridge(),
    auditServerUrl: url,
    auditAuthToken: ALICE,
    authorityContext: AuthorityContextSchema.parse({
      currentMode: 'approve', holderId: 'alice', holderName: 'Alice', enteredAt: new Date().toISOString(),
    }),
  });

const waitForRequest = async (table: string) => {
  for (let i = 0; i < 100; i++) {
    const found = (await bridge().audit.listPendingRequests()).find((r) => r.action.action.payload?.table === table);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('request never arrived');
};

/** An approval for `action`, ready to redeem. */
const approvedFor = async (action: GovernedAction) => {
  const expiresAt = soon();
  const requestId = await gate().request(action, expiresAt);
  assert.equal(await decide(requestId, action), 201);
  return gate().waitForApproval(requestId, expiresAt);
};

test('the action runs only after a human approves, with the approved payload', async () => {
  const action = makeAction({}, 'happy-path');
  const ran: unknown[] = [];
  const running = gate().run(action, soon(), (a) => { ran.push(a.action.payload); return 'done'; });
  const request = await waitForRequest('happy-path');
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(ran, [], 'must wait');

  action.action.payload = { table: 'users' }; // changed while the human is deciding
  await bridge().approveAction(request.action, {
    view: { status: 'active', expiresAt: request.expiresAt },
    requestId: request.requestId,
  });
  assert.equal(await running, 'done');
  assert.deepEqual(ran, [{ table: 'happy-path' }]);
});

test('a rejected or expired request never runs', async () => {
  const mustNotRun = () => assert.fail('executed');
  const rejected = gate().run(makeAction({}, 'rejected'), soon(), mustNotRun);
  const outcome = assert.rejects(rejected, (e) => e instanceof ApprovalDeniedError && e.status === 'rejected');
  const request = await waitForRequest('rejected');
  await bridge().rejectAction(request.action, { requestId: request.requestId });
  await outcome;

  await assert.rejects(
    gate().run(makeAction({}, 'expired'), soon(150), mustNotRun),
    (e) => e instanceof ApprovalDeniedError && e.status === 'expired',
  );
});

test('an approval works once, even with concurrent attempts', async () => {
  const action = makeAction();
  const approval = await approvedFor(action);
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => gate().redeem(approval, action)));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  await assert.rejects(gate().redeem(approval, action), /already used/);
});

test('an approval does not cover a different action', async () => {
  const approval = await approvedFor(makeAction());
  const other = makeAction({}, 'users');
  await assert.rejects(gate().redeem(approval, other), /different action/);
  // The server checks as well, for executors that skip local verification
  assert.equal((await api('POST', '/api/approvals/redeem', BOT, { approval, action: other })).status, 403);
  await gate().redeem(approval, makeAction());
});

test('tampered and self-signed approvals are refused by executor and server', async () => {
  const action = makeAction();
  const [payload, signature] = (await approvedFor(action)).split('.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as object;
  const encode = (c: object) => Buffer.from(JSON.stringify(c)).toString('base64url');
  const forged = encode({ ...claims, expiresAt: soon(9e9) });
  const { privateKey } = generateKeyPairSync('ed25519');
  for (const approval of [
    `${forged}.${signature}`,
    `${forged}.${sign(null, Buffer.from(forged), privateKey).toString('base64url')}`,
    payload,
  ]) {
    await assert.rejects(gate().redeem(approval, action), /signature is invalid|malformed/);
    assert.equal((await api('POST', '/api/approvals/redeem', BOT, { approval, action })).status, 403);
  }
});

test('an agent cannot show the human one action and request another', async () => {
  const requestId = await gate().request(makeAction({}, 'users'), soon());
  assert.equal(await decide(requestId, makeAction({}, 'users_old')), 409);
  assert.equal(await decide(requestId, makeAction({}, 'users'), { actionHash: undefined }), 409);
  assert.equal((await api('GET', `/api/requests/${requestId}`, BOT)).body.status, 'pending');
});

test('a token shows whose it is', async () => {
  assert.deepEqual((await api('GET', '/api/me', ALICE)).body, { id: 'alice', maxAuthority: 'approve' });
  assert.deepEqual((await api('GET', '/api/me', BOT)).body, { id: 'bot', role: 'agent' });
  assert.equal((await fetch(`${url}/api/me`)).status, 401);
});

test('agents and people keep to their roles', async () => {
  const action = makeAction();
  const requestId = await gate().request(action, soon());
  assert.equal(await decide(requestId, action, { deciderId: 'bot' }, BOT), 403, 'agent approves itself');
  assert.equal((await api('GET', '/api/requests', BOT)).status, 403, 'agent lists all requests');
  assert.equal((await api('POST', '/api/requests', ALICE, { action, expiresAt: soon() })).status, 403, 'person requests');
  assert.equal((await fetch(`${url}/api/requests/${requestId}`)).status, 401, 'no token');

  assert.equal(await decide(requestId, action), 201);
  assert.equal((await api('GET', `/api/requests/${requestId}`, OTHER_BOT)).status, 404, 'other agent reads it');
  assert.equal((await api('GET', `/api/requests/${requestId}`, ALICE)).body.approval, undefined, 'person sees the approval');
});

test('the server checks authority and preconditions itself', async () => {
  // The agent understates the required authority
  const weak = makeAction({ requiredAuthority: 'observe' });
  const weakId = await gate().request(weak, soon());
  assert.equal(await decide(weakId, weak, { deciderId: 'ivan', decidedAt: 'intervene' }, IVAN), 403);

  const strict = makeAction({ requiredAuthority: 'override' });
  assert.equal(await decide(await gate().request(strict, soon()), strict), 403);

  const unmet = makeAction({ preconditions: [{ description: 'backup', status: 'unmet' }] });
  assert.equal(await decide(await gate().request(unmet, soon()), unmet, { rationale: 'please' }), 409);

  const unknown = makeAction({ preconditions: [{ description: 'backup', status: 'unknown' }] });
  const unknownId = await gate().request(unknown, soon());
  assert.equal(await decide(unknownId, unknown), 409);
  assert.equal(await decide(unknownId, unknown, { rationale: 'Checked by hand' }), 201);
});

test('a request is decided once; deferring keeps it open', async () => {
  const action = makeAction();
  const requestId = await gate().request(action, soon());
  assert.equal(await decide(requestId, action, { outcome: 'deferred' }), 201);
  assert.equal(await decide(requestId, action, { modifications: { table: 'x' } }), 400);
  assert.equal(await decide(requestId, action, { outcome: 'rejected' }), 201);
  assert.equal(await decide(requestId, action), 409);
  assert.equal(await decide(randomUUID(), action), 404);
});

test('an expired request cannot be approved', async () => {
  const action = makeAction();
  const requestId = await gate().request(action, soon(100));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(await decide(requestId, action), 409);
});

test('a bad signing key stops startup without leaking it', () => {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
    .export({ type: 'pkcs8', format: 'der' }).toString('base64');
  for (const raw of ['secret-garbage', rsa]) {
    assert.throws(() => loadSigningKey(raw), (e: Error) => /GOVERNANCE_SIGNING_KEY/.test(e.message) && !e.message.includes(raw));
  }
});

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
  hashPerception,
  type DecisionRecord,
  type GovernedAction,
  type RiskAssessment,
  type SituationalPerception,
} from '@hari/core';
import { loadIrreversibleDelay, loadSigningKey } from '../approvals.js';
import { makePerception, start, stopAll } from './server.js';

const ALICE = 'alice-token-0123456789';
const IVAN = 'ivan-token-0123456789';
const BOT = 'bot-token-0123456789';
const OTHER_BOT = 'other-bot-token-0123456789';
const OLGA = 'olga-token-0123456789';
const TOKENS = JSON.stringify({
  [ALICE]: { id: 'alice', maxAuthority: 'approve' },
  [OLGA]: { id: 'olga', maxAuthority: 'override' },
  [IVAN]: { id: 'ivan', maxAuthority: 'intervene' },
  [BOT]: { id: 'bot', role: 'agent', reversible: ['drop-table'] },
  [OTHER_BOT]: { id: 'other-bot', role: 'agent' },
});
let url = '';
let publicKey = '';

before(async () => {
  url = await start(TOKENS, { GOVERNANCE_IRREVERSIBLE_DELAY_MS: '0' });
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

const api = async (method: string, path: string, token: string, body?: unknown, base = url) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
};

/** Submit an action the way an agent does. */
const submit = async (action: GovernedAction, perception = makePerception()) =>
  ({ requestId: await gate().request(action, perception), perception });

/** Read the request, then post a decision about what was `shown`. Returns the HTTP status. */
const decide = async (
  { requestId, perception }: { requestId: string; perception: SituationalPerception },
  shown: GovernedAction, over: Partial<DecisionRecord> = {}, token = ALICE, base = url,
) => {
  await api('GET', `/api/requests/${requestId}`, token, undefined, base);
  return post(requestId, perception, shown, over, token, base);
};

const post = async (
  requestId: string, perception: SituationalPerception, shown: GovernedAction,
  over: Partial<DecisionRecord> = {}, token = ALICE, base = url,
) =>
  (await api('POST', '/api/decisions', token, {
    decisionId: randomUUID(),
    governedActionId: shown.action.id,
    requestId,
    actionHash: await hashAction(shown),
    perceptionHash: await hashPerception(perception),
    outcome: 'approved',
    decidedAt: 'approve',
    deciderId: 'alice',
    rationale: 'Checked',
    timestamp: new Date().toISOString(),
    ...over,
  }, base)).status;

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
    for (const { requestId } of await bridge().audit.listPendingRequests()) {
      const request = await bridge().audit.openRequest(requestId);
      if (request.action.action.payload?.table === table) return request;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('request never arrived');
};

/** An approval for `action`, ready to redeem. */
const approvedFor = async (action: GovernedAction) => {
  const request = await submit(action);
  assert.equal(await decide(request, action), 201);
  return gate().waitForApproval(request.requestId, soon());
};

test('the action runs only after a human approves, with the approved payload', async () => {
  const action = makeAction({}, 'happy-path');
  const ran: unknown[] = [];
  const running = gate().run(action, makePerception(), (a) => { ran.push(a.action.payload); return 'done'; });
  const request = await waitForRequest('happy-path');
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(ran, [], 'must wait');

  action.action.payload = { table: 'users' }; // changed while the human is deciding
  await bridge().approveAction(request.action, {
    view: request.perception.view,
    request,
    rationale: 'Backup checked',
  });
  assert.equal(await running, 'done');
  assert.deepEqual(ran, [{ table: 'happy-path' }]);
});

test('a rejected or expired request never runs', async () => {
  const mustNotRun = () => assert.fail('executed');
  const rejected = gate().run(makeAction({}, 'rejected'), makePerception(), mustNotRun);
  const outcome = assert.rejects(rejected, (e) => e instanceof ApprovalDeniedError && e.status === 'rejected');
  const request = await waitForRequest('rejected');
  await bridge().rejectAction(request.action, { request });
  await outcome;

  await assert.rejects(
    gate().run(makeAction({}, 'expired'), makePerception({ expiresAt: soon(150) }), mustNotRun),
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

test('an agent cannot show the human one thing and submit another', async () => {
  const action = makeAction({}, 'users');
  const request = await submit(action);
  assert.equal(await decide(request, makeAction({}, 'users_old')), 409, 'other action');
  assert.equal(await decide(request, action, { actionHash: undefined }), 409, 'no action hash');
  const rosier = { ...request.perception, view: { ...request.perception.view, unknowns: [] } };
  assert.equal(await decide({ ...request, perception: rosier }, action), 409, 'an unknown was hidden');
  assert.equal(await decide(request, action, { perceptionHash: undefined }), 409, 'no perception hash');
  assert.equal((await api('GET', `/api/requests/${request.requestId}`, BOT)).body.status, 'pending');
});

test('the server refuses requests without a sound basis for a decision', async () => {
  const cases: [string, SituationalPerception, RegExp][] = [
    ['no evidence', makePerception({ perception: { evidence: [] } }), /evidence/],
    ['no question', makePerception({ perception: { originatingQuestion: 'dashboard' } }), /originatingQuestion/],
    ['only a condition', makePerception({ view: { expiresAt: undefined, invalidationCondition: 'Lag drops' } }), /expiresAt/],
    ['already expired', makePerception({ expiresAt: soon(-1000) }), /in the past/],
    ['hypothetical', makePerception({ view: { status: 'hypothetical' } }), /status/],
  ];
  for (const [name, perception, reason] of cases) {
    const res = await api('POST', '/api/requests', BOT, { action: makeAction(), perception });
    assert.equal(res.status, 400, name);
    assert.match(String(res.body.error), reason, name);
  }
  const broken = makePerception();
  broken.view.renderContract = { ...broken.view.renderContract, type: 'chat', data: { nonsense: true } };
  assert.equal((await api('POST', '/api/requests', BOT, { action: makeAction(), perception: broken })).status, 400);
});

test('the record holds what the server knows, not what the client claims', async () => {
  const action = makeAction();
  const request = await submit(action);
  const decisionId = randomUUID();
  assert.equal(await decide(request, action, { decisionId, perceptionId: randomUUID(), deliberationTimeMs: 9e6 }), 201);
  const { decision } = (await api('GET', `/api/decisions/${decisionId}`, ALICE)).body as { decision: DecisionRecord };
  assert.equal(decision.perceptionId, request.perception.perceptionId);
  assert.equal(decision.situationId, request.perception.view.situationId);
  assert.equal(decision.perceptionHash, await hashPerception(request.perception));
  assert.ok((decision.deliberationTimeMs as number) < 60_000);
});

test('nobody approves a request they did not open, or too early', async () => {
  const base = await start(TOKENS, { GOVERNANCE_IRREVERSIBLE_DELAY_MS: '700' });
  const action = makeAction();
  const perception = makePerception();
  const { requestId } = (await api('POST', '/api/requests', BOT, { action, perception }, base)).body as { requestId: string };
  const approve = (token = ALICE, over = {}) => post(requestId, perception, action, over, token, base);

  const list = (await api('GET', '/api/requests', ALICE, undefined, base)).body.requests as object[];
  assert.deepEqual(Object.keys(list[0]).filter((k) => ['action', 'perception', 'approval'].includes(k)), []);
  assert.equal(await approve(), 409, 'seeing the list is not opening');
  const shown = await api('GET', `/api/requests/${requestId}`, ALICE, undefined, base);
  assert.ok((shown.body.approvableInMs as number) > 0);
  assert.equal(await approve(), 409, 'too early');
  assert.equal(await approve(ALICE, { outcome: 'deferred' }), 201, 'only approval has to wait');
  await new Promise((r) => setTimeout(r, 750));
  // Alice's reading time does not count for Olga
  assert.equal(await approve(OLGA, { deciderId: 'olga', decidedAt: 'override' }), 409);
  assert.equal(await approve(), 201);
});

test('waiting times cannot overlap: opening another request starts again', async () => {
  const base = await start(TOKENS, { GOVERNANCE_IRREVERSIBLE_DELAY_MS: '700' });
  const action = makeAction();
  const perception = makePerception();
  const submitHere = async () =>
    ((await api('POST', '/api/requests', BOT, { action, perception }, base)).body as { requestId: string }).requestId;
  const [first, second] = [await submitHere(), await submitHere()];
  const open = async (id: string) =>
    (await api('GET', `/api/requests/${id}`, ALICE, undefined, base)).body.approvableInMs as number;
  const approve = (id: string) => post(id, perception, action, {}, ALICE, base);
  const wait = () => new Promise((r) => setTimeout(r, 750));

  await open(first);
  await wait();
  assert.equal(await open(first), 0, 'opening it again does not restart the wait');
  assert.ok((await open(second)) > 0, 'time spent on the first does not count');
  assert.equal(await approve(second), 409, 'too early');
  assert.equal(await approve(first), 409, 'no longer open');
  await wait();
  assert.equal(await approve(second), 201);
  assert.ok((await open(first)) > 0, 'going back starts again');
  assert.equal(await approve(first), 409);
});

test('an agent can ask for a longer wait, also for reversible actions', async () => {
  const safety = { confidence: 0.9, reversible: true, riskLevel: 'low', confirmationDelay: 60_000 };
  const base = makeAction({ reversibility: 'fully_reversible' });
  const action = makeAction({ reversibility: 'fully_reversible', action: { ...base.action, safety } });
  assert.equal(await decide(await submit(action), action), 409);
  assert.equal(await decide(await submit(base), base, { rationale: undefined }), 201);
});

test('an irreversible action needs measured effects, or a reason why there are none', async () => {
  const bare = makePerception({ perception: { effectsUnavailable: undefined } });
  const reversible = makeAction({ reversibility: 'fully_reversible' });
  await assert.rejects(gate().request(makeAction(), bare), /counts as irreversible, so measure what it changes/);
  await assert.rejects(gate(OTHER_BOT).request(reversible, bare), /counts as irreversible/, 'the claim is not confirmed');
  await assert.rejects(gate().request(makeAction(), makePerception({ perception: { effectsUnavailable: ' ' } })), /must not be blank/);
  await gate().request(reversible, bare);
  const effects = [{ what: 'table users_old', before: '12 rows', after: 'does not exist' }];
  await gate().request(makeAction(), makePerception({ perception: { effectsUnavailable: undefined, effects } }));
});

test('an agent can raise the risk of its action, but not lower it', async () => {
  const claimed = makeAction({ reversibility: 'fully_reversible' });
  const perception = makePerception();
  // The operator has not confirmed that this agent's action can be undone
  const requestId = await gate(OTHER_BOT).request(claimed, perception);
  const { body } = await api('GET', `/api/requests/${requestId}`, ALICE);
  const assessment = body.assessment as RiskAssessment;
  assert.equal(assessment.reversibility, 'irreversible');
  assert.match(assessment.warnings[0], /says this is fully reversible\. Nobody has confirmed/);
  assert.equal((await bridge().audit.listPendingRequests()).find((r) => r.requestId === requestId)?.reversibility, 'irreversible');
  assert.equal(await decide({ requestId, perception }, claimed, { rationale: undefined }), 409);
  assert.equal(await decide({ requestId, perception }, claimed), 201);

  const honest = makeAction();
  const critical = await submit(honest, makePerception({ perception: { scope: { systems: ['db'], riskLevel: 'critical' } } }));
  assert.equal(await decide(critical, honest), 403, 'critical takes override');
  assert.equal(await decide(critical, honest, { deciderId: 'olga', decidedAt: 'override' }, OLGA), 201);
});

test('a token shows whose it is', async () => {
  assert.deepEqual((await api('GET', '/api/me', ALICE)).body, { id: 'alice', maxAuthority: 'approve' });
  assert.deepEqual((await api('GET', '/api/me', BOT)).body, { id: 'bot', role: 'agent', reversible: ['drop-table'] });
  assert.equal((await fetch(`${url}/api/me`)).status, 401);
});

test('agents and people keep to their roles', async () => {
  const action = makeAction();
  const request = await submit(action);
  const { requestId } = request;
  assert.equal(await decide(request, action, { deciderId: 'bot' }, BOT), 403, 'agent approves itself');
  assert.equal((await api('GET', '/api/requests', BOT)).status, 403, 'agent lists all requests');
  assert.equal((await api('POST', '/api/requests', ALICE, { action, perception: request.perception })).status, 403, 'person requests');
  assert.equal((await fetch(`${url}/api/requests/${requestId}`)).status, 401, 'no token');

  assert.equal(await decide(request, action), 201);
  assert.equal((await api('GET', `/api/requests/${requestId}`, OTHER_BOT)).status, 404, 'other agent reads it');
  assert.equal((await api('GET', `/api/requests/${requestId}`, ALICE)).body.approval, undefined, 'person sees the approval');
});

test('the server checks authority, preconditions and rationale itself', async () => {
  // The agent understates the required authority
  const weak = makeAction({ requiredAuthority: 'observe' });
  assert.equal(await decide(await submit(weak), weak, { deciderId: 'ivan', decidedAt: 'intervene' }, IVAN), 403);

  const strict = makeAction({ requiredAuthority: 'override' });
  assert.equal(await decide(await submit(strict), strict), 403);

  const unmet = makeAction({ preconditions: [{ description: 'backup', status: 'unmet' }] });
  const unmetRequest = await submit(unmet);
  assert.equal(await decide(unmetRequest, unmet), 409);
  const override = { deciderId: 'olga', decidedAt: 'override' as const };
  assert.equal(await decide(unmetRequest, unmet, { ...override, rationale: undefined }, OLGA), 409);
  assert.equal(await decide(unmetRequest, unmet, override, OLGA), 201);

  const unknown = makeAction({ reversibility: 'fully_reversible', preconditions: [{ description: 'backup', status: 'unknown' }] });
  assert.equal(await decide(await submit(unknown), unknown, { rationale: undefined }), 409);
  const irreversible = makeAction();
  assert.equal(await decide(await submit(irreversible), irreversible, { rationale: ' ' }), 409);
});

test('a request is decided once; deferring keeps it open', async () => {
  const action = makeAction();
  const request = await submit(action);
  assert.equal(await decide(request, action, { outcome: 'deferred' }), 201);
  assert.equal(await decide(request, action, { modifications: { table: 'x' } }), 400);
  assert.equal(await decide(request, action, { outcome: 'rejected' }), 201);
  assert.equal(await decide(request, action), 409);
  assert.equal(await decide({ ...request, requestId: randomUUID() }, action), 404);
});

test('an expired request cannot be approved', async () => {
  const action = makeAction();
  const request = await submit(action, makePerception({ expiresAt: soon(150) }));
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(await decide(request, action), 409);
});

test('a bad delay setting stops startup', () => {
  assert.equal(loadIrreversibleDelay(undefined), 10_000);
  for (const raw of ['ten', '-1', '1.5']) assert.throws(() => loadIrreversibleDelay(raw), /GOVERNANCE_IRREVERSIBLE_DELAY_MS/);
});

test('a bad signing key stops startup without leaking it', () => {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
    .export({ type: 'pkcs8', format: 'der' }).toString('base64');
  for (const raw of ['secret-garbage', rsa]) {
    assert.throws(() => loadSigningKey(raw), (e: Error) => /GOVERNANCE_SIGNING_KEY/.test(e.message) && !e.message.includes(raw));
  }
});

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { AuthorityContextSchema, GovernanceAgentBridge, MockAgentBridge } from '@hari/core';
import { start, stopAll } from './server.js';

// Speaks MCP to examples/claude the way Claude does, without needing Claude.
const ALICE = 'alice-token-0123456789';
const BOT = 'bot-token-0123456789';
const dir = mkdtempSync(join(tmpdir(), 'hari-example-'));
let stop = () => {};
after(() => { stop(); stopAll(); rmSync(dir, { recursive: true }); });

test('Claude reads freely, but changes wait, and a rejection comes with its reason', async () => {
  const url = await start(
    JSON.stringify({ [ALICE]: { id: 'alice', maxAuthority: 'approve' }, [BOT]: { id: 'claude', role: 'agent' } }),
    { GOVERNANCE_IRREVERSIBLE_DELAY_MS: '0' },
  );
  const { publicKey } = (await (await fetch(`${url}/api/approvals/key`)).json()) as { publicKey: string };
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', fileURLToPath(new URL('../../examples/claude/db-mcp.ts', import.meta.url))],
    {
      env: { ...process.env, GOVERNANCE_URL: url, AGENT_TOKEN: BOT, GOVERNANCE_PUBLIC_KEY: publicKey, EXAMPLE_DB: join(dir, 'x.db') },
      stdio: ['pipe', 'pipe', 'inherit'],
    },
  );
  stop = () => child.kill();
  const waiting = new Map<number, (result: unknown) => void>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const { id, result } = JSON.parse(line) as { id: number; result: unknown };
    waiting.get(id)?.(result);
  });
  let nextId = 0;
  const rpc = <T>(method: string, params: object) =>
    new Promise<T>((resolve) => {
      waiting.set(++nextId, resolve as (result: unknown) => void);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: nextId, method, params })}\n`);
    });
  const call = async (name: string, args: object) =>
    (await rpc<{ content: { text: string }[] }>('tools/call', { name, arguments: args })).content[0].text;
  const tables = () => call('query', { sql: "SELECT name FROM sqlite_master WHERE name = 'invoices_2019'" });

  await rpc('initialize', { protocolVersion: '2025-06-18' });
  assert.match(await tables(), /invoices_2019/);
  assert.match(await call('query', { sql: 'DROP TABLE invoices_2019' }), /Not executed/);

  const drop = () => call('change', {
    label: 'Drop table', sql: 'DROP TABLE invoices_2019', question: 'Can invoices_2019 be dropped?', answer: 'Probably',
    confidence: 0.8, why: 'Free up space', evidence: [{ claim: 'Not read since March', source: 'table_reads', confidence: 0.9 }],
    unknowns: ['Whether finance needs it'], affected: ['shop.db'], preconditions: [],
  });
  const bridge = new GovernanceAgentBridge({
    delegate: new MockAgentBridge(), auditServerUrl: url, auditAuthToken: ALICE,
    authorityContext: AuthorityContextSchema.parse({
      currentMode: 'approve', holderId: 'alice', holderName: 'Alice', enteredAt: new Date().toISOString(),
    }),
  });
  const nextRequest = async () => {
    for (;;) {
      const [waiting] = await bridge.audit.listPendingRequests();
      if (waiting) return bridge.audit.openRequest(waiting.requestId);
      await new Promise((r) => setTimeout(r, 20));
    }
  };

  const first = drop();
  let request = await nextRequest();
  assert.equal(request.action.reversibility, 'irreversible');
  await bridge.rejectAction(request.action, { request, rationale: 'Finance must keep it until 2030' });
  assert.match(await first, /^Not executed: .*Finance must keep it until 2030$/);
  assert.match(await tables(), /invoices_2019/);

  const second = drop();
  request = await nextRequest();
  await bridge.approveAction(request.action, { view: request.perception.view, request, rationale: 'Finance has a copy' });
  assert.match(await second, /^Approved and executed/);
  assert.equal(await tables(), '[]');
});

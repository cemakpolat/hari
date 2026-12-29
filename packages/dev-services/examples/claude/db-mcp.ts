/**
 * A database service for Claude, as an MCP server over stdio.
 * Reading is free. Every change waits for a person in HARI.
 *
 * The service holds the database and the agent token, so Claude can only reach
 * the data through these two tools. See README.md next to this file.
 */
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { ApprovalGate, type Effect, type GovernedActionInput, type SituationalPerceptionInput } from '@hari/core';

const { AGENT_TOKEN, GOVERNANCE_PUBLIC_KEY, GOVERNANCE_URL = 'http://localhost:3005' } = process.env;
if (!AGENT_TOKEN || !GOVERNANCE_PUBLIC_KEY) throw new Error('Set AGENT_TOKEN and GOVERNANCE_PUBLIC_KEY');
const DB = process.env.EXAMPLE_DB ?? `${tmpdir()}/hari-claude-example.db`;
const gate = new ApprovalGate({ serverUrl: GOVERNANCE_URL, token: AGENT_TOKEN, publicKey: GOVERNANCE_PUBLIC_KEY });

// Sample data: an old 20 MB table that looks safe to drop. Delete the file to start again.
if (!existsSync(DB)) {
  const rows = (n: number) => `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${n})`;
  const db = new DatabaseSync(DB);
  db.exec(`
    CREATE TABLE invoices(id INTEGER, amount REAL, pdf BLOB);
    ${rows(200)} INSERT INTO invoices SELECT i, i * 3, randomblob(1000) FROM n;
    CREATE TABLE invoices_2019(id INTEGER, amount REAL, pdf BLOB);
    ${rows(5000)} INSERT INTO invoices_2019 SELECT i, i * 2, randomblob(4000) FROM n;
    CREATE TABLE table_reads(table_name TEXT, last_read TEXT);
    INSERT INTO table_reads VALUES ('invoices', '2026-12-28'), ('invoices_2019', '2026-03-02');
    CREATE TABLE backups(table_name TEXT, verified_at TEXT);
    INSERT INTO backups VALUES ('invoices', '2026-12-27'), ('invoices_2019', '2026-12-20');
  `);
  db.close();
}

function query(sql: string): string {
  const db = new DatabaseSync(DB, { readOnly: true });
  try {
    const text = JSON.stringify(db.prepare(sql).all());
    return text.length > 10_000 ? `${text.slice(0, 10_000)}… (cut: select fewer rows or columns)` : text;
  } finally {
    db.close();
  }
}

/** Rows and columns of every table, the definition of everything else, and the size of the file. */
function state(db: DatabaseSync, file: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const { type, name, sql } of db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'").all() as { type: string; name: string; sql: string }[]) {
    const id = `"${name.replaceAll('"', '""')}"`;
    const count = () => (db.prepare(`SELECT count(*) AS n FROM ${id}`).get() as { n: number }).n;
    const columns = () => (db.prepare(`PRAGMA table_info(${id})`).all() as { name: string }[]).map((c) => c.name).join(', ');
    found.set(`${type} ${name}`, type === 'table' ? `${count()} rows (${columns()})` : sql);
  }
  return found.set('database file', `${(statSync(file).size / 1e6).toFixed(1)} MB`);
}

/**
 * What the SQL really does: run it on a throwaway copy and compare.
 * ponytail: copies the whole file. For a large database, use a replica or a snapshot.
 */
function measure(sql: string): Effect[] {
  // The only SQL that reaches other files, such as the real database. This runs before anyone approved it.
  if (/\battach\b|\bvacuum\b[^]*\binto\b/i.test(sql)) throw new Error('ATTACH and VACUUM INTO are not allowed');
  const dir = mkdtempSync(join(tmpdir(), 'hari-dry-run-'));
  const copy = join(dir, 'copy.db');
  try {
    copyFileSync(DB, copy);
    const db = new DatabaseSync(copy);
    try {
      const before = state(db, copy);
      db.exec(sql);
      const { n } = db.prepare('SELECT total_changes() AS n').get() as { n: number };
      const after = state(db, copy);
      const gone = 'does not exist';
      const effects = [...new Set([...before.keys(), ...after.keys()])]
        .map((what) => ({ what, before: before.get(what) ?? gone, after: after.get(what) ?? gone }))
        // The file is always shown: that it stays the same size is worth knowing
        .filter((e) => e.before !== e.after || e.what === 'database file');
      return n > 0 ? [{ what: 'rows inserted, updated or deleted', before: '0', after: String(n) }, ...effects] : effects;
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
}

const strings = { type: 'array', items: { type: 'string' } };
const num = { type: 'number', minimum: 0, maximum: 1 };

const tools = [
  { name: 'query', description: 'Run one read-only SQL query on the SQLite database.', inputSchema: { type: 'object', properties: { sql: { type: 'string' } }, required: ['sql'] } },
  {
    name: 'change',
    description: 'Request one SQL statement that changes the database. A person reviews your evidence and decides; the call returns when they have. State honestly what you do not know. If it is rejected, take the reason into account.',
    inputSchema: {
      type: 'object',
      properties: {
        label: { type: 'string', description: 'Short name of the action' }, sql: { type: 'string' },
        question: { type: 'string', description: 'The question the person has to answer, as a full sentence' },
        answer: { type: 'string' }, confidence: num, why: { type: 'string' },
        evidence: { type: 'array', items: { type: 'object', properties: { claim: { type: 'string' }, source: { type: 'string' }, confidence: num }, required: ['claim', 'source', 'confidence'] } },
        unknowns: strings, assumptions: strings, affected: strings,
        alternatives: { type: 'array', description: 'Other ways to reach the goal, and why you do not propose them', items: { type: 'object', properties: { description: { type: 'string' }, rejectionReason: { type: 'string' } }, required: ['description', 'rejectionReason'] } },
        view: {
          type: 'object', description: 'Optional. Data that helps the person to decide, drawn next to your request. comparison: any lists of flat objects, drawn as tables. timeline: {"events": [{"id", "title", "timestamp" (ISO 8601)}]}.',
          properties: { type: { enum: ['comparison', 'timeline'] }, data: { type: 'object' } }, required: ['type', 'data'],
        },
        preconditions: { type: 'array', items: { type: 'object', properties: { description: { type: 'string' }, status: { enum: ['met', 'unmet', 'unknown'], description: 'met: you checked and it is true. unmet: you checked and it is false. unknown: you could not check it.' } }, required: ['description', 'status'] } },
      },
      required: ['label', 'sql', 'question', 'answer', 'confidence', 'why', 'evidence', 'unknowns', 'assumptions', 'alternatives', 'affected', 'preconditions'],
    },
  },
];

type Change = { label: string; sql: string; question: string; answer: string; confidence: number; why: string;
  evidence: SituationalPerceptionInput['evidence']; unknowns: string[]; assumptions: string[]; affected: string[];
  alternatives: GovernedActionInput['alternatives']; preconditions: GovernedActionInput['preconditions']; view?: { type: string; data: Record<string, unknown> } };

async function change(a: Change): Promise<string> {
  const effects = measure(a.sql); // also stops SQL that fails, before it takes anyone's time
  const now = new Date().toISOString();
  const scope = { systems: a.affected };
  const action: GovernedActionInput = {
    action: { id: 'sql-change', label: a.label, payload: { sql: a.sql } },
    intent: a.why, impactScope: { scope: 'team', affectedSystems: a.affected },
    reversibility: 'irreversible', requiredAuthority: 'approve', // the service decides this, not Claude
    preconditions: a.preconditions, alternatives: a.alternatives, actionConfidence: a.confidence,
  };
  const perception: SituationalPerceptionInput = {
    perceptionId: randomUUID(), schemaVersion: '1.0.0', originatingQuestion: a.question, scope, submittedAt: now,
    evidence: a.evidence, effects, recommendations: [],
    view: {
      situationId: randomUUID(), question: a.question, answerSummary: a.answer, scope, confidence: a.confidence, unknowns: a.unknowns, assumptions: a.assumptions,
      generatedAt: now, expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      renderContract: { version: '1.0.0', intentId: randomUUID(), type: a.view?.type ?? 'comparison', domain: 'database', primaryGoal: a.question, confidence: a.confidence, data: a.view?.data ?? {} },
    },
  };
  return gate.run(action, perception, (ok) => {
    const db = new DatabaseSync(DB);
    try {
      db.exec(String(ok.action.payload?.sql));
    } finally {
      db.close();
    }
    return 'Approved and executed. Check with a query that it had the effect you wanted.';
  });
}

// The few MCP messages that a tool server needs
const send = (id: unknown, result: unknown) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
createInterface({ input: process.stdin }).on('line', async (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  if (method === 'initialize') return send(id, { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'db', version: '1.0.0' } });
  if (method === 'tools/list') return send(id, { tools });
  if (method !== 'tools/call') return send(id, {});
  try {
    const text = params.name === 'query'
      ? query(params.arguments.sql)
      : await change(params.arguments);
    send(id, { content: [{ type: 'text', text }] });
  } catch (err) {
    send(id, { content: [{ type: 'text', text: `Not executed: ${(err as Error).message}` }], isError: true });
  }
});

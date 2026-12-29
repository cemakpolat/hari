import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { SituationalPerception } from '@hari/core';

const children: ChildProcess[] = [];
export const stopAll = () => children.forEach((c) => c.kill());

/** Start a real governance server on a free port and return its URL. */
export async function start(tokens: string, env: Record<string, string> = {}): Promise<string> {
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once('listening', r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  children.push(
    spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('../governance-server.ts', import.meta.url))], {
      env: { ...process.env, GOVERNANCE_PORT: String(port), GOVERNANCE_TOKENS: tokens, ...env },
      stdio: ['ignore', 'ignore', 'inherit'],
    }),
  );
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${base}/health`).then((r) => r.ok, () => false)) return base;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

/** A valid perception, with optional changes. */
export function makePerception(
  over: { perception?: object; view?: object; expiresAt?: string } = {},
): SituationalPerception {
  const now = new Date().toISOString();
  return {
    perceptionId: randomUUID(),
    schemaVersion: '1.0.0',
    originatingQuestion: 'Can the old table be dropped safely?',
    scope: { systems: ['db'] },
    submittedAt: now,
    evidence: [{ claim: 'No reads for 90 days', source: 'pg_stat', confidence: 0.9 }],
    effects: [],
    effectsUnavailable: 'Not measured in this test',
    recommendations: [],
    view: {
      situationId: randomUUID(),
      question: 'Can the old table be dropped safely?',
      scope: { systems: ['db'] },
      confidence: 0.8,
      unknowns: ['Whether finance has an offline copy'],
      assumptions: [],
      generatedAt: now,
      expiresAt: over.expiresAt ?? new Date(Date.now() + 60_000).toISOString(),
      status: 'active',
      priority: 50,
      tags: [],
      renderContract: {
        version: '1.0.0', intentId: randomUUID(), type: 'diagnostic_overview', domain: 'db', primaryGoal: 'Free space',
        confidence: 0.8, density: 'operator', data: {}, ambiguities: [], priorityFields: [], actions: [], explain: false,
      },
      ...over.view,
    },
    ...over.perception,
  };
}

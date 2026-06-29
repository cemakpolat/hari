#!/usr/bin/env node
/**
 * Runs all four HARI dev services in one terminal:
 *
 *   WS         → ws://localhost:3001
 *   SSE        → http://localhost:3002
 *   MCP        → ws://localhost:3003
 *   Governance → http://localhost:3005
 *
 * Usage: pnpm dev   (from packages/dev-services)
 * Override ports with PORT (per-service scripts) or GOVERNANCE_PORT.
 */
import { spawn } from 'node:child_process';
import process from 'node:process';

const SERVICES = [
  { name: 'WS  ', file: 'src/ws-server.ts', color: '\x1b[36m' },
  { name: 'SSE ', file: 'src/sse-server.ts', color: '\x1b[33m' },
  { name: 'MCP ', file: 'src/mcp-server.ts', color: '\x1b[35m' },
  { name: 'GOV ', file: 'src/governance-server.ts', color: '\x1b[32m' },
];

const RESET = '\x1b[0m';
const children = [];
let shuttingDown = false;

function prefix(name, color, data) {
  for (const line of data.toString().split('\n')) {
    if (line.trim()) process.stdout.write(`${color}[${name}]${RESET} ${line}\n`);
  }
}

for (const svc of SERVICES) {
  const child = spawn('tsx', [svc.file], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  child.stdout.on('data', (d) => prefix(svc.name, svc.color, d));
  child.stderr.on('data', (d) => prefix(svc.name, svc.color, d));
  child.on('exit', (code) => {
    if (shuttingDown) return;
    console.error(`${svc.color}[${svc.name}]${RESET} exited with code ${code} — shutting down all services`);
    shutdown(code ?? 1);
  });
  children.push(child);
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log('Starting HARI dev services: WS :3001 · SSE :3002 · MCP :3003 · Governance :3005 (Ctrl+C to stop)');

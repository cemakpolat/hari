import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

const children: ChildProcess[] = [];
export const stopAll = () => children.forEach((c) => c.kill());

/** Start a real governance server on a free port and return its URL. */
export async function start(tokens: string): Promise<string> {
  const probe = createServer().listen(0);
  await new Promise((r) => probe.once('listening', r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  children.push(
    spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('../governance-server.ts', import.meta.url))], {
      env: { ...process.env, GOVERNANCE_PORT: String(port), GOVERNANCE_TOKENS: tokens },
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

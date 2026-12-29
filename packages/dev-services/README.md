# HARI Dev Services

Backend services implementing the HARI transport layer for local development and integration testing.

## Services

- **WebSocket Server** (port 3001) — Real-time bidirectional intent updates
- **SSE Server** (port 3002) — Server-Sent Events stream + POST endpoints
- **MCP Server** (port 3003) — MCP-inspired JSON-RPC over WebSocket with LLM agent integration (not a standard MCP transport; use HARI's `MCPAgentBridge`)
- **Governance Server** (port 3005) — REST audit API + decision/collaboration WebSockets (in-memory store)
- **Ollama** (port 11434) — Local LLM for agent decision-making

## Quick Start

### With Docker Compose (Recommended)

```bash
# From workspace root
docker-compose up --build

# Services will be available:
# - ws://localhost:3001   (WebSocket)
# - http://localhost:3002 (SSE)
# - ws://localhost:3003   (MCP)
# - http://localhost:3005 (Governance)
# - http://localhost:11434 (Ollama)
```

### Without Docker

```bash
# Terminal 1: Install dependencies
pnpm install

# Terminal 2 (optional): Start Ollama — without it, servers run in
# deterministic fallback mode and serve scripted scenario data
ollama serve

# Terminal 3: Start ALL services (WS :3001, SSE :3002, MCP :3003, Governance :3005)
cd packages/dev-services
pnpm dev

# ...or start them individually:
pnpm run dev:ws           # ws://localhost:3001
pnpm run dev:sse          # http://localhost:3002
pnpm run dev:mcp          # ws://localhost:3003
pnpm run dev:governance   # http://localhost:3005
```

## Usage

### In Demo App

Switch transport in the UI:
1. Open demo app
2. Click transport dropdown in header (next to view toggle)
3. Select `WebSocket`, `Server-Sent Events`, or `MCP`
4. Load any scenario — it will connect to the real service
5. Open browser DevTools to see message traffic

### Environment Variables

Create `.env.local` in `packages/demo/`:

```bash
VITE_TRANSPORT=websocket
VITE_WEBSOCKET_URL=ws://localhost:3001
```

Or for SSE:
```bash
VITE_TRANSPORT=sse
VITE_SSE_URL=http://localhost:3002
```

Or for MCP:
```bash
VITE_TRANSPORT=mcp
VITE_MCP_URL=ws://localhost:3003
```

### Governance Server Tokens

Every `POST` to the governance server needs a bearer token. With no tokens
configured, all writes are rejected with 401.

```bash
TOKEN=$(openssl rand -hex 32)
GOVERNANCE_TOKENS="{\"$TOKEN\":{\"id\":\"alice\",\"maxAuthority\":\"approve\"}}" pnpm run dev:governance
```

Pass the token to `GovernanceAgentBridge` as `auditAuthToken`, with
`authorityContext.holderId` equal to the token's `id`. The server rejects a
decision made in someone else's name or above `maxAuthority`, and sets the
timestamp itself.

- Never give a person's token to an agent. Agents get their own entry,
  `{"id": "deploy-bot", "role": "agent"}`, which can request approvals but not
  grant them.
- Every action of an agent counts as irreversible, whatever the agent says. List
  the IDs of those that can be undone in its entry: `"reversible": ["restart-replica"]`.
  The agent chooses the ID, so do this only for a service that sets IDs in code.
- An action whose risk level is `critical` needs override authority. If nobody has
  it, such a request can only be rejected.
- Both WebSockets and all reads except `/api/requests` are **not**
  authenticated, so do not expose this server outside a trusted network.

### Making Agents Wait for Approval

`ApprovalGate` runs an action only after a human approved exactly that action, on
the basis of exactly the perception submitted with it. Each approval is signed,
expires within 5 minutes and works once.

```ts
import { ApprovalGate } from '@hari/core';

const gate = new ApprovalGate({ serverUrl, token: agentToken, publicKey });

// Throws ApprovalDeniedError, without executing, if the request is rejected or
// expires. `reason` has what the person wrote. Pass it on to the agent.
await gate.run(governedAction, perception, (approved) => dropDatabase(approved.action.payload));
```

`perception` is a `SituationalPerception`: the question, evidence, unknowns and
confidence. The request ends at `perception.view.expiresAt`. If the action counts as
irreversible, `perception.effects` must say what it changes, measured by your
service. If you cannot measure it, say why in `perception.effectsUnavailable`.

On the human side, list the waiting requests and open the one that the person
wants to decide on. Show `request.perception`, the warnings in
`request.assessment`, and `applyAssessment(request.action, request.assessment)`: the
action as the server judges it. Pass the original action and the request along with
the decision:

```ts
const [waiting] = await bridge.audit.listPendingRequests(); // summaries
const request = await bridge.audit.openRequest(waiting.requestId); // starts the waiting time
await bridge.approveAction(request.action, {
  view: request.perception.view,
  request,
  rationale: 'Backup verified in the log',
});
```

The decision carries hashes of the action and the perception that were shown.
The server refuses it if the agent submitted something else.

The rules hold for every client, because the server enforces them. See
[CONFORMANCE.md, section 2.5](../../docs/CONFORMANCE.md#25-binding-approvals-must).
The minimum wait for irreversible actions is 10 seconds from opening the request.
A person has one request open at a time, so opening another one starts the wait
again. Change the minimum with `GOVERNANCE_IRREVERSIBLE_DELAY_MS`.

### Trying the Approval Screen

```bash
# Terminal 1: server with one person and one agent
export GOVERNANCE_TOKENS='{"alice-dev-token-0001":{"id":"alice","maxAuthority":"override"},"agent-dev-token-0001":{"id":"demo-agent","role":"agent","reversible":["restart-replica"]}}'
pnpm run dev:governance

# Terminal 2: the demo. Open "Approvals" and sign in with alice-dev-token-0001
pnpm --filter @hari/demo dev

# Terminal 3: an agent that asks for two approvals and waits (nothing real is executed)
AGENT_TOKEN=agent-dev-token-0001 pnpm run dev:agent
```

These tokens are for local use only. The screen is `ApprovalQueue` in `@hari/ui`.

### Approving in the Terminal

The same requests, without a browser:

```bash
APPROVER_TOKEN=alice-dev-token-0001 pnpm run approve
```

It goes through the requests that are waiting, one by one, and then exits. Add
`--override` to decide with override authority, which ends after 15 minutes. For another server, set
`GOVERNANCE_URL`.

`src/approve-cli.ts` is also an example of a client in another medium. It uses
only `@hari/core`, and the server applies the same rules to it as to the screen.

### Trying It with Claude

[examples/claude](examples/claude/README.md) puts Claude in front of a sample
database. It can read freely, but every change waits for your approval.

**Where to put the gate:** in the service that holds the credentials for the
action, not in the agent. An agent with direct database access can skip the gate.

**Signing key:** set `GOVERNANCE_SIGNING_KEY` to keep the same key across
restarts. Executors need the public key, from `GET /api/approvals/key`. Copy it
into their configuration once instead of fetching it at runtime.

```bash
node -e "console.log(require('crypto').generateKeyPairSync('ed25519').privateKey.export({type:'pkcs8',format:'der'}).toString('base64'))"
```

## Architecture

### Message Flow

```
React App (WebSocketAgentBridge)
  ↓
WebSocket Server (ws-server.ts)
  ↓
Agent Logic (agent.ts)
  ↓
Ollama LLM (generates modifications)
  ↓
Response → UI
```

### Agents

The servers are stateless agents that:
1. Accept intent payloads from the client
2. Call Ollama with NLU prompt asking "what fields should change?"
3. Apply modifications to intent state
4. Broadcast updated intent back to client

### Scenario Fixtures

Pre-built scenarios from the demo app are loaded on startup:
- Travel
- CloudOps
- IoT
- Document
- Form
- Calendar
- Timeline
- Workflow
- Kanban
- Chat
- Tree/Org Chart

Use `GET /list_scenarios` (SSE/WebSocket) to see available scenarios.

## Testing with cURL

### WebSocket
```bash
# Requires wscat: npm install -g wscat
wscat -c ws://localhost:3001

# Send: {"type": "load_scenario", "scenarioId": "travel"}
# Receive: {"type": "intent", "intent": {...}}
```

### SSE
```bash
# Start listening
curl -N http://localhost:3002/stream?sessionId=test-1

# In another terminal, trigger modification
curl -X POST http://localhost:3002/modification \
  -H "Content-Type: application/json" \
  -d '{"query": "show alternative flights"}'

# Stream will receive: event: intent_update\ndata: {...}
```

### MCP
```bash
# Requires MCP client
# Protocol: JSON-RPC 2.0 over WebSocket
# Endpoints: tools/list, tools/call, resources/list, resources/read
```

## Troubleshooting

### Ollama not available
Services gracefully degrade: if Ollama is unreachable, they generate random synthetic modifications instead of LLM-driven ones.

Check Ollama health:
```bash
curl http://localhost:11434/api/tags
```

### Port conflicts
Change ports in docker-compose.yml and update VITE_* environment variables accordingly.

### Build errors
```bash
# Clean and rebuild
rm -rf packages/dev-services/dist node_modules
pnpm install
pnpm --filter @hari/dev-services build
```

## Development

### Adding a new transport

1. Create `packages/dev-services/src/xyz-server.ts`
2. Implement the HARI message protocol (see [base.ts](../../core/src/transport/base.ts))
3. Add Dockerfile: `packages/dev-services/Dockerfile.xyz`
4. Update docker-compose.yml
5. Add bridge class to `@hari/core/src/transport/`
6. Wire it into App.tsx transport selector

### Extending agent logic

Edit `packages/dev-services/src/agent.ts`:
- `generateIntentModification()` — Main LLM integration
- `generateRandomModification()` — Fallback synthetic changes
- `buildPrompt()` — Customize LLM instructions

## Performance Notes

- Ollama model pulls on first run (~1-2 GB download, depends on model)
- WebSocket reconnects automatically on disconnect
- SSE heartbeat every 25s to avoid proxy timeouts
- MCP JSON-RPC has no size limits but large intents may be slow

## See Also

- `/docker-compose.yml` — Service definitions
- `/packages/core/src/transport/` — Transport implementations
- `/packages/demo/src/App.tsx` — Transport selector UI
- `/IMPLEMENTATION_SUMMARY.md` — Overall architecture

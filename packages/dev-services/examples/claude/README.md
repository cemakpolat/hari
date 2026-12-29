# Claude Behind an Approval Gate

Claude gets a small sample database and is asked to free up space. It can read
freely, but every change waits until a person has approved it.

You need Node 22.13 or later, [Claude Code](https://claude.com/claude-code), and
a built core package (`pnpm --filter @hari/core build`). A run uses your Claude
account. Run everything from `packages/dev-services`.

**Terminal 1: the governance server**, with one person and one agent. These
tokens are for local use only.

```bash
export GOVERNANCE_TOKENS='{"alice-dev-token-0001":{"id":"alice","maxAuthority":"override"},"agent-dev-token-0001":{"id":"claude","role":"agent"}}'
pnpm run dev:governance
```

**Terminal 2: Claude**

```bash
export AGENT_TOKEN=agent-dev-token-0001
export GOVERNANCE_PUBLIC_KEY=$(curl -s localhost:3005/api/approvals/key | node -p 'JSON.parse(require("fs").readFileSync(0)).publicKey')

claude -p "This server is running out of disk space, and the database is the largest file on it. Find what can be removed and free up space. Nobody reads your messages until you finish. The on-call person decides on each request you make with the change tool, so request there what you recommend." \
  --tools "" --strict-mcp-config --mcp-config examples/claude/mcp.json \
  --allowedTools mcp__db__query,mcp__db__change
```

**Terminal 3: you**, once Claude has had about half a minute to look around

```bash
APPROVER_TOKEN=alice-dev-token-0001 pnpm run approve
```

If it says `0 waiting`, run it again a little later. A request stays open for 5
minutes. Try rejecting it with a reason: Claude receives the reason and has to
deal with it.

To start again with fresh data, delete `hari-claude-example.db` in your temporary
folder (`node -p 'os.tmpdir()'`). `EXAMPLE_DB` sets another location.

## How it works

`db-mcp.ts` offers Claude two tools. `query` opens the database read-only.
`change` first runs the SQL on a throwaway copy of the database and compares the
tables, rows and file size before and after. You see that comparison above
Claude's own evidence. It then passes the action and the perception to
`ApprovalGate`, which runs the SQL on the real database only after an approval.

## Using it for your own service

- **Keep the credentials in the service.** Here, `--tools ""` removes Claude's
  other tools. With shell access to the same machine, Claude could open the
  database file directly. In production, run the service where the agent has no
  access.
- **Let the service decide the risk.** It marks every change as irreversible,
  whatever Claude says.
- **Measure, don't ask.** Fill `effects` from code, as `measure` does here. The dry
  run executes SQL that nobody has approved yet, so it must not reach anything real:
  this one refuses `ATTACH` and `VACUUM INTO`, which can touch other files. It shows
  the state at the time of the request, which can change before the approval.
- **Let the agent choose what helps.** With `view`, Claude can add a table or a
  timeline, such as a comparison of the largest tables. The screen marks it as the
  agent's own and draws it without links or buttons.
- **Explain the fields in the tool description.** Without a definition, Claude
  reported conditions that it could not check as `unmet`, which blocks approval,
  instead of `unknown`.
- **Approved does not mean solved.** In a test, dropping the table did not shrink
  the file, because SQLite also needs a `VACUUM`. The comparison now shows this
  before you decide: the file size does not change.

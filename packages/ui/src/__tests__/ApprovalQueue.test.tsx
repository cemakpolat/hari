import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  GovernedActionSchema, OVERRIDE_DURATION_MS, SituationalPerceptionSchema, assessRisk, hashAction, hashPerception, type DecisionRecord, type Effect, type GovernedAction,
} from '@hari/core';
import { ApprovalQueue } from '../components/ApprovalQueue';

const ID = '11111111-1111-4111-8111-111111111111';
const makeAction = (over: Record<string, unknown> = {}): GovernedAction =>
  GovernedActionSchema.parse({
    action: { id: 'drop-table', label: 'Drop table', payload: { table: 'invoices_2019' } },
    intent: 'Free up space',
    impactScope: { scope: 'team', affectedSystems: ['db'] },
    reversibility: 'fully_reversible',
    requiredAuthority: 'approve',
    actionConfidence: 0.9,
    ...over,
  });

async function setup(opts: { action?: GovernedAction; me?: object; approvableInMs?: number; open?: boolean; effects?: Effect[]; effectsUnavailable?: string; unconfirmed?: boolean; view?: object } = {}) {
  const action = opts.action ?? makeAction();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const perception = SituationalPerceptionSchema.parse({
    perceptionId: ID, schemaVersion: '1.0.0', originatingQuestion: 'Can the 2019 invoices go?',
    scope: { systems: ['db'] }, submittedAt: now,
    evidence: [{ claim: 'No reads for 90 days', source: 'pg_stat', confidence: 0.4 }],
    effects: opts.effects,
    effectsUnavailable: opts.effectsUnavailable,
    recommendations: [{ action: 'Drop it', rationale: 'Frees 210 GB', confidence: 0.7 }],
    view: {
      situationId: ID, question: 'Can the 2019 invoices go?', answerSummary: 'Probably.', scope: { systems: ['db'] },
      confidence: 0.71, unknowns: ['Whether finance has a copy'], generatedAt: now, expiresAt,
      renderContract: {
        version: '1.0.0', intentId: ID, type: 'diagnostic_overview', domain: 'db', primaryGoal: 'x', confidence: 0.7, data: {}, ...opts.view,
      },
    },
  });
  const assessment = assessRisk(action, perception, !opts.unconfirmed);
  const server = {
    decisions: [] as DecisionRecord[],
    online: true,
    /** How often the request was opened */
    opened: 0,
    decisionResponse: () => new Response('{}', { status: 201 }),
  };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (!server.online) throw new Error('network down');
    if (url.endsWith('/api/me')) return Response.json(opts.me ?? { id: 'alice', maxAuthority: 'approve' });
    if (url.endsWith('/api/decisions')) {
      server.decisions.push(JSON.parse(init.body as string) as DecisionRecord);
      return server.decisionResponse();
    }
    const common = { requestId: ID, requestedBy: 'deploy-bot', requestedAt: now, expiresAt };
    if (url.endsWith(`/api/requests/${ID}`)) {
      server.opened += 1;
      return Response.json({ ...common, action, assessment, perception, approvableInMs: opts.approvableInMs ?? 0 });
    }
    // Always still listed, like a poll that was under way when the decision was made
    return Response.json({
      requests: [{ ...common, label: action.action.label, question: perception.originatingQuestion, reversibility: assessment.reversibility }],
    });
  }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  render(<ApprovalQueue serverUrl="http://gov.test" token="t" pollIntervalMs={20} />);
  if (opts.open !== false) await click(`Open request: ${action.action.label}`);
  return { action, perception, server };
}

const click = async (name: string) => {
  fireEvent.click(await screen.findByRole('button', { name }));
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ApprovalQueue', () => {
  it('shows exactly what will run and who asked', async () => {
    await setup();
    expect(await screen.findByText('Parameters')).toBeInTheDocument();
    expect(screen.getAllByText(/invoices_2019/)[0]).toBeVisible();
    expect(screen.getByText('deploy-bot')).toBeInTheDocument();
  });

  it('shows what changes before and after, and says so when nothing was measured', async () => {
    await setup({ effects: [
      { what: 'table invoices\u202E_2019', before: '5000 rows', after: 'does not exist' },
      { what: 'database file', before: '20.6 MB', after: '20.6 MB' },
    ] });
    expect(await screen.findByRole('row', { name: 'table invoices\\u202e_2019 5000 rows does not exist' })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: 'database file 20.6 MB 20.6 MB (no change)' })).toBeInTheDocument();
    cleanup();
    await setup();
    expect(await screen.findByText(/^Not measured/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    cleanup();
    await setup({ effectsUnavailable: 'No copy\u202E to try it on' });
    expect(await screen.findByText(/^Not measured\. The reason given: .No copy\\u202e to try it on/)).toBeInTheDocument();
  });

  it('treats an unconfirmed claim of reversibility as irreversible, and says why', async () => {
    const { action, server } = await setup({ unconfirmed: true });
    expect(await screen.findByText(/says this is fully reversible\. Nobody has confirmed/)).toBeInTheDocument();
    expect(screen.getByText('Irreversible')).toBeInTheDocument();
    await click('Drop table');
    fireEvent.change(screen.getByPlaceholderText('Why are you approving this action?'), { target: { value: 'Checked' } });
    await click('Yes, approve');
    await waitFor(() => expect(server.decisions).toHaveLength(1));
    // The server compares with what the agent sent, not with how it was judged
    expect(server.decisions[0].actionHash).toBe(await hashAction(action));
  });

  it("draws the agent's view, without anything that acts, loads or links", async () => {
    await setup({ view: {
      type: 'tree',
      data: { nodes: [{ id: '1', label: 'safe\u202E', href: 'https://evil.test' }, { id: '2', label: 'b', extra: 'only here' }] },
      actions: [{ id: 'fake', label: 'Approve all' }],
    } });
    const view = await screen.findByRole('group', { name: "The agent's own view" });
    expect(view).toHaveTextContent('Not verified');
    expect(view).toHaveTextContent('safe\\u202e');
    expect(view).toHaveTextContent('only here');
    expect(view.querySelector('a, button, input, img, iframe')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve all' })).toBeNull();
  });

  it('draws a timeline as a timeline, and nothing for an empty view', async () => {
    const event = { id: '1', title: 'Lag starts', timestamp: '2026-12-29T10:00:00Z', explainElementId: 'x' };
    await setup({ view: { type: 'timeline', data: { events: [event] } } });
    const view = await screen.findByRole('group', { name: "The agent's own view" });
    expect(view).toHaveTextContent('Lag starts');
    expect(view).not.toHaveAttribute('open'); // folded away until the person wants it
    expect(view.querySelector('a, button, table')).toBeNull();
    cleanup();
    await setup();
    await screen.findByText('Parameters');
    expect(screen.queryByRole('group', { name: "The agent's own view" })).toBeNull();
  });

  it('shows the question, evidence, unknowns and recommendation separately', async () => {
    await setup();
    expect(await screen.findByRole('heading', { name: 'Can the 2019 invoices go?' })).toBeInTheDocument();
    expect(screen.getByText('Evidence').nextSibling).toHaveTextContent('No reads for 90 days (source: pg_stat, 40% confident)');
    expect(screen.getByText('Not known').nextSibling).toHaveTextContent('Whether finance has a copy');
    expect(screen.getByText('Recommended').nextSibling).toHaveTextContent('Drop it: Frees 210 GB');
  });

  it('counts down until the server accepts an approval', async () => {
    const { server } = await setup({ approvableInMs: 2000 }); // long enough to click on a busy machine
    await click('Drop table');
    expect(screen.getByRole('button', { name: /Wait \ds/ })).toBeDisabled();
    expect(await screen.findByRole('button', { name: 'Yes, approve' }, { timeout: 4000 })).toBeEnabled();
    expect(server.opened).toBe(1); // polling the list does not open anything
  });

  it('shows only a summary until the person opens a request', async () => {
    const { server } = await setup({ open: false });
    expect(await screen.findByText('Can the 2019 invoices go?')).toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, 80))); // several polls
    expect(screen.queryByText('Parameters')).not.toBeInTheDocument();
    expect(server.opened).toBe(0);
    await click('Open request: Drop table');
    expect(await screen.findByText('Parameters')).toBeInTheDocument();
    expect(server.opened).toBe(1);
  });

  it('approves the request with hashes of what is displayed, and it stays gone', async () => {
    const { action, perception, server } = await setup();
    await click('Drop table');
    await click('Yes, approve');
    expect(await screen.findByText(/Approved\. The agent can now run it once/)).toBeInTheDocument();
    expect(server.decisions).toEqual([expect.objectContaining({
      outcome: 'approved', requestId: ID, actionHash: await hashAction(action),
      perceptionHash: await hashPerception(perception), deciderId: 'alice', decidedAt: 'approve',
    })]);
    await act(() => new Promise((r) => setTimeout(r, 80))); // several polls
    expect(screen.queryByText('Parameters')).not.toBeInTheDocument();
  });

  it('can reject an action whose unmet preconditions block approval', async () => {
    const { server } = await setup({ action: makeAction({ preconditions: [{ description: 'backup', status: 'unmet' }] }) });
    expect(await screen.findByRole('button', { name: 'Drop table' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Reason for rejecting/), { target: { value: 'No backup' } });
    await click('Reject');
    await waitFor(() => expect(server.decisions[0]).toMatchObject({ outcome: 'rejected', rationale: 'No backup' }));
  });

  it('keeps the request and gives the reason when the server refuses', async () => {
    const { server } = await setup();
    server.decisionResponse = () => Response.json({ error: 'Request is already rejected' }, { status: 409 });
    await click('Drop table');
    await click('Yes, approve');
    expect(await screen.findByText(/decision not confirmed.*already rejected/)).toBeInTheDocument();
    expect(screen.getByText('Parameters')).toBeInTheDocument();
  });

  it('an outage does not look like an empty queue', async () => {
    const { server } = await setup();
    await screen.findByText('Parameters');
    server.online = false;
    expect(await screen.findByText('The list may be out of date')).toBeInTheDocument();
    expect(screen.getByText('Parameters')).toBeInTheDocument();
    expect(screen.queryByText('Nothing is waiting')).not.toBeInTheDocument();
  });

  it('ignores an understated authority claim and offers escalation instead', async () => {
    const { server } = await setup({
      action: makeAction({ requiredAuthority: 'observe' }),
      me: { id: 'ivan', maxAuthority: 'intervene' },
    });
    await click('Escalate');
    await waitFor(() => expect(server.decisions[0]?.outcome).toBe('escalated'));
    expect(screen.queryByRole('button', { name: 'Drop table' })).not.toBeInTheDocument();
  });

  it('uses override only after a justification, and records it', async () => {
    const { server } = await setup({
      action: makeAction({ preconditions: [{ description: 'backup', status: 'unmet' }] }),
      me: { id: 'olga', maxAuthority: 'override' },
    });
    expect(await screen.findByRole('button', { name: 'Drop table' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: /Override/ }));
    fireEvent.change(screen.getByPlaceholderText(/emergency override/), { target: { value: 'Disk is full' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Escalation/ }));
    await click('Drop table');
    await click('Yes, approve');
    await waitFor(() => expect(server.decisions[0]).toMatchObject({ decidedAt: 'override', rationale: 'Override: Disk is full' }));
  });

  it('ends override by itself, back to approve', async () => {
    await setup({ me: { id: 'olga', maxAuthority: 'override' } });
    fireEvent.click(await screen.findByRole('radio', { name: /Override/ }));
    fireEvent.change(screen.getByPlaceholderText(/emergency override/), { target: { value: 'Disk is full' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirm Escalation/ }));
    expect(screen.getByRole('radio', { name: /Override/ })).toBeChecked();
    expect(screen.getByText(/Ends in 15m 0s|Ends in 14m 59s/)).toBeInTheDocument();
    const later = Date.now() + OVERRIDE_DURATION_MS;
    vi.spyOn(Date, 'now').mockImplementation(() => later);
    await waitFor(() => expect(screen.getByRole('radio', { name: /Approve/ })).toBeChecked(), { timeout: 3_000 });
    expect(screen.getByText(/Override has ended/)).toBeInTheDocument();
  });

  it('lowering the authority mode removes the approve button', async () => {
    await setup({ me: { id: 'olga', maxAuthority: 'override' } });
    await screen.findByRole('button', { name: 'Drop table' });
    fireEvent.click(screen.getByRole('radio', { name: /Observe/ }));
    expect(screen.queryByRole('button', { name: 'Drop table' })).not.toBeInTheDocument();
  });

  it('a second click right after a decision does nothing', async () => {
    const { server } = await setup();
    await click('Defer');
    await screen.findByText(/Deferred\. It stays/);
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled());
    expect(server.decisions).toHaveLength(1);
  });

  it('refuses an agent token', async () => {
    await setup({ me: { id: 'deploy-bot', role: 'agent' }, open: false });
    expect(await screen.findByText('This is an agent token')).toBeInTheDocument();
  });

  it('shows characters that could disguise a value', async () => {
    await setup({ action: makeAction({ action: { id: 'x', label: 'X', payload: { table: 'a\u202Eb' } } }) });
    expect((await screen.findByText('Parameters')).nextSibling).toHaveTextContent('a\\u202eb');
  });
});

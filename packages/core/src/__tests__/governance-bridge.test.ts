import { describe, it, expect, vi, afterEach } from 'vitest';
import { GovernanceAgentBridge, MockAgentBridge } from '../transport';
import { GovernedActionSchema, type Precondition } from '../schemas/governed-action';
import { AuthorityContextSchema, type AuthorityMode } from '../schemas/authority';

const fresh = () => ({ status: 'active' as const, expiresAt: new Date(Date.now() + 60_000).toISOString() });
const past = () => ({ status: 'active' as const, expiresAt: new Date(Date.now() - 1_000).toISOString() });

const makeAction = (...statuses: Precondition['status'][]) =>
  GovernedActionSchema.parse({
    action: { id: 'drop-db', label: 'Drop DB' },
    intent: 'Remove the old database',
    impactScope: { scope: 'global', affectedSystems: ['db'] },
    reversibility: 'irreversible',
    requiredAuthority: 'approve',
    preconditions: statuses.map((status) => ({ description: `${status} check`, status })),
    actionConfidence: 0.9,
  });

function setup(mode: AuthorityMode = 'approve', fetchImpl = async () => new Response('{}', { status: 201 })) {
  const fetchMock = vi.fn(fetchImpl);
  vi.stubGlobal('fetch', fetchMock);
  const bridge = new GovernanceAgentBridge({
    delegate: new MockAgentBridge(),
    auditServerUrl: 'http://audit.test',
    authorityContext: AuthorityContextSchema.parse({
      currentMode: mode,
      holderId: 'u1',
      holderName: 'User',
      enteredAt: new Date().toISOString(),
    }),
  });
  const approved = vi.fn();
  bridge.onGovernance('governance:approved', approved);
  return { bridge, fetchMock, approved };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GovernanceAgentBridge: expiry', () => {
  it('approves on a fresh view', async () => {
    const { bridge, approved } = setup();
    expect((await bridge.approveAction(makeAction(), { view: fresh(), rationale: 'ok' }))?.outcome).toBe('approved');
    expect(approved).toHaveBeenCalledOnce();
  });

  it('refuses approval on an expired view, but still allows rejection', async () => {
    const { bridge, fetchMock, approved } = setup();
    await expect(bridge.approveAction(makeAction(), { view: past(), rationale: 'ok' })).rejects.toThrow(/expired/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(approved).not.toHaveBeenCalled();
    expect((await bridge.rejectAction(makeAction()))?.outcome).toBe('rejected');
  });
});

describe('GovernanceAgentBridge: audit', () => {
  it.each([
    ['the server is unreachable', async () => { throw new Error('audit down'); }],
    ['the server returns an error', async () => new Response('', { status: 500 })],
  ])('no decision succeeds when %s', async (_name, impl) => {
    const { bridge, approved } = setup('approve', impl);
    await expect(bridge.approveAction(makeAction(), { view: fresh(), rationale: 'ok' })).rejects.toThrow();
    await expect(bridge.rejectAction(makeAction())).rejects.toThrow();
    await expect(bridge.escalateAction(makeAction())).rejects.toThrow();
    await expect(bridge.deferAction(makeAction())).rejects.toThrow();
    expect(approved).not.toHaveBeenCalled();
  });
});

describe('GovernanceAgentBridge: preconditions', () => {
  it('needs a non-blank rationale when a precondition is unknown', async () => {
    const { bridge } = setup();
    const action = makeAction('unknown');
    expect(bridge.checkAuthority(action).allowed).toBe(false);
    expect(await bridge.approveAction(action, { view: fresh() })).toBeNull();
    expect(await bridge.approveAction(action, { view: fresh(), rationale: '  ' })).toBeNull();
    const record = await bridge.approveAction(action, { view: fresh(), rationale: 'Checked by hand' });
    expect(record?.rationale).toBe('Checked by hand');
  });

  it('an irreversible action needs a rationale, a reversible one does not', () => {
    const { bridge } = setup();
    expect(bridge.checkAuthority(makeAction()).allowed).toBe(false);
    expect(bridge.checkAuthority(makeAction(), 'ok').allowed).toBe(true);
    expect(bridge.checkAuthority({ ...makeAction(), reversibility: 'fully_reversible' }).allowed).toBe(true);
  });

  it('a rationale does not unlock an unmet precondition; override with a rationale does', () => {
    const action = makeAction('unmet', 'unknown');
    expect(setup().bridge.checkAuthority(action, 'please').allowed).toBe(false);
    expect(setup('override').bridge.checkAuthority(action).allowed).toBe(false);
    expect(setup('override').bridge.checkAuthority(action, 'emergency').allowed).toBe(true);
  });

  it('rejection is not blocked by preconditions', async () => {
    const { bridge } = setup();
    expect((await bridge.rejectAction(makeAction('unmet', 'unknown')))?.outcome).toBe('rejected');
  });
});

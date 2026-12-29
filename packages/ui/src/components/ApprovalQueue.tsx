import React from 'react';
import {
  GovernanceAgentBridge,
  GovernanceAuditClient,
  MockAgentBridge,
  OVERRIDE_DURATION_MS,
  applyAssessment,
  visibleJson,
  visibleText,
  type AuthorityMode,
  type DecisionOutcome,
  type DecisionRecord,
  type GovernanceIdentity,
  type PendingApprovalRequest,
  type PendingApprovalSummary,
} from '@hari/core';
import { useTheme } from '../ThemeContext';
import { AgentView } from './AgentView';
import { AuthorityModeSwitch } from './AuthorityModeSwitch';
import { GovernedActionPanel } from './GovernedActionPanel';
import { PerceptionSummary } from './PerceptionSummary';
import { Alert, type AlertVariant } from './primitives/Alert';
import { EmptyState } from './primitives/EmptyState';

// ─────────────────────────────────────────────────────────────────────────────
// ApprovalQueue
//
// The requests that agents are waiting on. The person opens one at a time, which
// starts its waiting time, and can approve / reject / defer / escalate. The server makes the final check on every decision; this screen's
// job is to show the human exactly what they are deciding on.
// ─────────────────────────────────────────────────────────────────────────────

export interface ApprovalQueueProps {
  /** Base URL of the governance server */
  serverUrl: string;
  /** Bearer token of the person deciding */
  token: string;
  /** Default: 2000 */
  pollIntervalMs?: number;
}

const DONE: Partial<Record<DecisionOutcome, string>> = {
  approved: 'Approved. The agent can now run it once.',
  rejected: 'Rejected. The agent will not run it.',
  deferred: 'Deferred. It stays in the list until someone decides or it expires.',
  escalated: 'Escalation recorded. It stays in the list for someone with more authority.',
};

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

function timeLeft(expiresAt: string): string {
  const s = Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export function ApprovalQueue({ serverUrl, token, pollIntervalMs = 2_000 }: ApprovalQueueProps) {
  const { theme } = useTheme();
  const [me, setMe] = React.useState<GovernanceIdentity | null>(null);
  const [requests, setRequests] = React.useState<PendingApprovalSummary[]>([]);
  const [opened, setOpened] = React.useState<(PendingApprovalRequest & { approvableAt: number }) | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<{ variant: AlertVariant; text: string } | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [chosen, setChosen] = React.useState<{ mode: AuthorityMode; justification?: string; expiresAt?: string } | null>(null);
  /** Finished here, but possibly still in a poll response that was already under way */
  const finished = React.useRef(new Set<string>());

  const audit = React.useMemo(() => new GovernanceAuditClient({ baseUrl: serverUrl, authToken: token }), [serverUrl, token]);

  React.useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    let identity: GovernanceIdentity | null = null;
    setMe(null);
    setRequests([]);
    setOpened(null);
    setLoadError(null);
    setNotice(null);
    setChosen(null);

    const poll = async () => {
      try {
        identity ??= await audit.whoAmI();
        const list = identity.role === 'agent' ? [] : await audit.listPendingRequests();
        if (!alive) return;
        setMe(identity);
        setRequests(list);
        setLoadError(null);
      } catch (err) {
        if (alive) setLoadError(message(err));
      }
      if (alive) timer = setTimeout(poll, pollIntervalMs);
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [audit, pollIntervalMs]);

  // Compares with the clock instead of one long timer, which stands still while the computer sleeps
  React.useEffect(() => {
    if (!chosen?.expiresAt) return;
    const end = Date.parse(chosen.expiresAt);
    const timer = setInterval(() => {
      if (Date.now() < end) return;
      setChosen(null);
      setNotice({ variant: 'warning', text: 'Override has ended. You are back to approve authority.' });
    }, 1_000);
    return () => clearInterval(timer);
  }, [chosen]);

  const maxAuthority = me?.maxAuthority ?? 'observe';
  // Override is never the default: it takes an explicit step with a justification
  const mode: AuthorityMode = chosen?.mode ?? (maxAuthority === 'override' ? 'approve' : maxAuthority);
  const authority = React.useMemo(
    () => ({ currentMode: mode, holderId: me?.id ?? '', enteredAt: new Date().toISOString(), escalationHistory: [] }),
    [mode, me],
  );
  const bridge = React.useMemo(
    () => new GovernanceAgentBridge({
      delegate: new MockAgentBridge(), // required by the bridge, never connected: only decisions are used here
      auditServerUrl: serverUrl,
      auditAuthToken: token,
      authorityContext: authority,
    }),
    [serverUrl, token, authority],
  );

  const open = async ({ requestId, label }: PendingApprovalSummary) => {
    setNotice(null);
    try {
      const request = await audit.openRequest(requestId);
      // A duration, not a timestamp, from the server: the two clocks may differ
      setOpened({ ...request, approvableAt: Date.now() + request.approvableInMs });
    } catch (err) {
      setNotice({ variant: 'danger', text: `${visibleText(label)}: cannot be opened. ${message(err)}` });
    }
  };

  const decide = async (request: PendingApprovalRequest, outcome: DecisionOutcome, typedRationale?: string) => {
    const { action, requestId, perception } = request;
    const rationale = mode === 'override'
      ? [`Override: ${chosen?.justification}`, typedRationale].filter(Boolean).join('\n')
      : typedRationale;
    const opts = { request, rationale };
    setBusyId(requestId);
    setNotice(null);
    try {
      let record: DecisionRecord | null;
      if (outcome === 'approved') {
        record = await bridge.approveAction(action, { ...opts, view: perception.view });
      } else if (outcome === 'rejected') {
        record = await bridge.rejectAction(action, opts);
      } else if (outcome === 'escalated') {
        record = await bridge.escalateAction(action, opts);
      } else {
        record = await bridge.deferAction(action, opts);
      }
      if (!record) throw new Error(bridge.checkAuthority(action, rationale).reason ?? 'Not allowed');
      if (outcome === 'approved' || outcome === 'rejected') {
        finished.current.add(requestId);
        setRequests((prev) => prev.filter((r) => r.requestId !== requestId));
      }
      setNotice({ variant: outcome === 'approved' ? 'success' : 'info', text: `${action.action.label}: ${DONE[outcome] ?? outcome}` });
    } catch (err) {
      setNotice({ variant: 'danger', text: `${action.action.label}: decision not confirmed. ${message(err)}` });
    } finally {
      // The next request may just have moved under the cursor: don't let a double-click decide it
      setTimeout(() => setBusyId(null), 500);
    }
  };

  if (me?.role === 'agent') {
    return <Alert variant="danger" title="This is an agent token">Agents cannot decide on requests. Sign in with a person&apos;s token.</Alert>;
  }
  if (!me) {
    return loadError
      ? <Alert variant="danger" title="Cannot load requests">{/HTTP 401/.test(loadError) ? 'This token is not valid.' : loadError}</Alert>
      : <p role="status" style={{ color: theme.colors.textSecondary }}>Loading…</p>;
  }

  const waiting = requests.filter((r) => !finished.current.has(r.requestId));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', color: theme.colors.text, fontFamily: theme.typography.family }}>
      <div style={{ fontSize: '0.85rem', color: theme.colors.textSecondary }}>
        <span role="status">{waiting.length === 1 ? '1 request' : `${waiting.length} requests`} waiting</span>
        {' · '}Deciding as <strong>{me.id}</strong> with <strong>{mode}</strong> authority
        {chosen?.expiresAt && ` · Ends in ${timeLeft(chosen.expiresAt)}`}
      </div>

      {loadError && (
        <Alert variant="warning" title="The list may be out of date">Trying again. {loadError}</Alert>
      )}
      {notice && <Alert variant={notice.variant} dismissible onDismiss={() => setNotice(null)}>{notice.text}</Alert>}

      {maxAuthority === 'override' && (
        <AuthorityModeSwitch
          authority={authority}
          compact
          onModeChange={(next, _reason, justification) => setChosen({
            mode: next,
            justification,
            expiresAt: next === 'override' ? new Date(Date.now() + OVERRIDE_DURATION_MS).toISOString() : undefined,
          })}
        />
      )}

      {waiting.length === 0 && !loadError && (
        <EmptyState title="Nothing is waiting" description="New requests from agents appear here automatically." />
      )}

      {waiting.length > 1 && (
        <div style={{ fontSize: '0.8rem', color: theme.colors.textSecondary }}>
          Open one request at a time. The time to consider it starts when you open it, and starts again if you open another one in between.
        </div>
      )}

      {waiting.map((summary) => {
        const { requestId, requestedBy, expiresAt } = summary;
        if (opened?.requestId !== requestId) {
          const label = visibleText(summary.label);
          return (
            <section key={requestId} aria-label={`Request: ${label}`} style={{
              display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem', padding: '0.75rem',
              border: `1px solid ${theme.colors.border}`, borderRadius: theme.radius.md, backgroundColor: theme.colors.surface,
            }}>
              <div style={{ flex: '1 1 16rem', minWidth: 0, overflowWrap: 'anywhere' }}>
                <strong>{label}</strong>
                {summary.reversibility === 'irreversible' && <span style={{ color: theme.colors.dangerText, fontSize: '0.8rem' }}> · Irreversible</span>}
                <div style={{ fontSize: '0.85rem' }}>{visibleText(summary.question)}</div>
                <div style={{ fontSize: '0.75rem', color: theme.colors.textSecondary }}>
                  Requested by {requestedBy} · Expires in {timeLeft(expiresAt)}
                </div>
              </div>
              <button
                aria-label={`Open request: ${label}`}
                disabled={busyId !== null}
                onClick={() => void open(summary)}
                style={{
                  padding: '0.5rem 1rem', borderRadius: theme.radius.sm, border: `1px solid ${theme.colors.accent}`,
                  backgroundColor: theme.colors.accent, color: theme.colors.accentText, fontWeight: 600, cursor: 'pointer',
                }}
              >
                Open
              </button>
            </section>
          );
        }
        const request = opened;
        const { action, assessment, perception, approvableAt } = request;
        return (
          <section key={requestId} aria-label={`Request: ${action.action.label}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.375rem', fontSize: '0.8rem', color: theme.colors.textSecondary }}>
              <span style={{ flex: '1 1 20rem' }}>Requested by <strong>{requestedBy}</strong>. Everything below comes from the agent or its service and is not verified by HARI.</span>
              <span>Expires in {timeLeft(expiresAt)}</span>
            </div>
            {assessment.warnings.length > 0 && (
              <div style={{ marginBottom: '0.5rem' }}>
                <Alert variant="warning" title="Before you decide">
                  <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>{assessment.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
                </Alert>
              </div>
            )}
            <PerceptionSummary perception={perception} />
            <AgentView perception={perception} />
            <fieldset disabled={busyId !== null} style={{ border: 'none', margin: 0, padding: 0, minWidth: 0 }}>
              <GovernedActionPanel
                governedAction={applyAssessment(action, assessment)}
                currentAuthority={mode}
                view={perception.view}
                approvableAt={approvableAt}
                onDecision={(outcome, rationale) => void decide(request, outcome, rationale)}
                onEscalate={() => void decide(request, 'escalated')}
              />
            </fieldset>
            <details style={{ marginTop: '0.25rem', fontSize: '0.75rem', color: theme.colors.textSecondary }}>
              <summary style={{ cursor: 'pointer' }}>Full request</summary>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: theme.typography.familyMono }}>
                {visibleJson({ action, perception })}
              </pre>
            </details>
          </section>
        );
      })}
    </div>
  );
}

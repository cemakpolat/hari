import React from 'react';
import type { AgentBridge, IntentPayload, CompiledView } from '@hari/core';
import { DensitySelector, ALL_THEMES, type Theme } from '@hari/ui';
import type { TransportType } from './transport-config';
import {
  Activity, MessagesSquare, Puzzle, Wrench, Play, FlaskConical, ShoppingBag, Bot,
  BarChart2, Download, Upload, GitBranch, AlertTriangle, X, Palette,
  ShieldCheck,
} from 'lucide-react';

const VIEWS = [
  { id: 'chat',        label: 'Chat',        icon: MessagesSquare },
  { id: 'demo',        label: 'Demo',        icon: Play },
  { id: 'playground',  label: 'Playground',  icon: Puzzle },
  { id: 'builder',     label: 'Builder',     icon: Wrench },
  { id: 'test',        label: 'Test Hub',    icon: FlaskConical },
  { id: 'approvals',   label: 'Approvals',   icon: ShieldCheck },
  { id: 'marketplace', label: 'Marketplace', icon: ShoppingBag },
  { id: 'ai-gov',      label: 'AI Gov',      icon: Bot },
  { id: 'observatory', label: 'Observatory', icon: BarChart2 },
];

// ─────────────────────────────────────────────────────────────────────────────
// TransportHeader — top bar with view toggle, transport selector, theme picker,
// export/import, live simulation toggle, and connection badge.
// ─────────────────────────────────────────────────────────────────────────────

export interface TransportHeaderProps {
  activeView: string;
  onViewChange: (view: string) => void;
  activeTheme: Theme;
  onThemeChange: (theme: Theme) => void;
  // Transport
  transportType: TransportType;
  onTransportChange: (t: TransportType) => void;
  // Connection
  connectionState: string;
  // Compiled intent
  compiled: CompiledView | null;
  currentIntent: IntentPayload | null;
  hypotheticalIntent: IntentPayload | null;
  densityOverride: string | null;
  // Live sim
  isLive: boolean;
  hasLiveMutator: boolean;
  onLiveToggle: () => void;
  // Hypothetical branch
  onBranchHypothetical: () => void;
  // Version warning
  versionWarning: string | null;
  onDismissWarning: () => void;
  // Export / Import
  onExportScenario: () => void;
  onImportFile: (file: File) => void;
  // Scenario tabs (rendered as children)
  children?: React.ReactNode;
}

export function TransportHeader({
  activeView,
  onViewChange,
  activeTheme,
  onThemeChange,
  transportType,
  onTransportChange,
  connectionState,
  compiled,
  currentIntent,
  hypotheticalIntent,
  isLive,
  hasLiveMutator,
  onLiveToggle,
  onBranchHypothetical,
  versionWarning,
  onDismissWarning,
  onExportScenario,
  onImportFile,
  children,
}: TransportHeaderProps) {
  const importInputRef = React.useRef<HTMLInputElement>(null);

  const handleImportFileChange = React.useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onImportFile(file);
    if (importInputRef.current) importInputRef.current.value = '';
  }, [onImportFile]);

  const { colors, radius, typography } = activeTheme;
  const control: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: '0.375rem',
    padding: '0.375rem 0.75rem', fontSize: '0.8rem', fontWeight: 500, whiteSpace: 'nowrap',
  };
  const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.625rem' };

  return (
    <>
      <header style={{
        backgroundColor: colors.surface, color: colors.text,
        borderBottom: `1px solid ${colors.border}`, fontFamily: typography.family,
      }}>
        <div style={{ ...row, justifyContent: 'space-between', padding: '0.75rem 1.5rem' }}>
          <div style={row}>
            <img src="/favicon.svg" alt="" width={34} height={34} />
            <div style={{ lineHeight: 1.25 }}>
              <div style={{ fontWeight: 700, fontSize: '1.0625rem', letterSpacing: '-0.02em' }}>HARI</div>
              <div style={{ fontSize: '0.7rem', color: colors.textMuted }}>Human–Agent Runtime Interface</div>
            </div>
          </div>

          <nav aria-label="Views" style={{
            display: 'flex', flexWrap: 'wrap', gap: '0.125rem', padding: '0.1875rem',
            backgroundColor: colors.surfaceAlt, borderRadius: radius.lg,
          }}>
            {VIEWS.map(({ id, label, icon: Icon }) => {
              const active = activeView === id;
              return (
                <button key={id} onClick={() => onViewChange(id)} aria-current={active ? 'page' : undefined} style={{
                  ...control, border: 'none',
                  backgroundColor: active ? colors.surface : 'transparent',
                  color: active ? colors.accent : colors.textSecondary,
                  fontWeight: active ? 600 : 500,
                  boxShadow: active ? '0 1px 3px rgb(0 0 0 / 0.14)' : 'none',
                }}>
                  <Icon size={15} aria-hidden /> {label}
                </button>
              );
            })}
          </nav>

          <div style={row}>
            <ConnectionBadge state={connectionState} theme={activeTheme} />
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: colors.textSecondary }}>
              <Palette size={15} aria-hidden />
              <select aria-label="Theme" value={activeTheme.id} onChange={(e) => {
                const found = ALL_THEMES.find((t) => t.id === e.target.value);
                if (found) onThemeChange(found);
              }} style={{ padding: '0.375rem 0.625rem', fontSize: '0.8rem' }}>
                {ALL_THEMES.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Toolbar */}
        <div style={{ ...row, justifyContent: 'space-between', padding: '0.5rem 1.5rem', borderTop: `1px solid ${colors.border}` }}>
          <div style={row}>
            {activeView === 'demo' && (
              <>
                {children}
                <select aria-label="Transport" value={transportType} onChange={(e) => onTransportChange(e.target.value as TransportType)} style={{ padding: '0.375rem 0.625rem', fontSize: '0.8rem' }}>
                  <option value="mock">Mock (Local)</option>
                  <option value="websocket">WebSocket</option>
                  <option value="sse">Server-Sent Events</option>
                  <option value="mcp">MCP</option>
                </select>
                <button onClick={onExportScenario} disabled={!currentIntent} title="Export current scenario as JSON" style={control}>
                  <Download size={14} aria-hidden /> Export JSON
                </button>
                <button onClick={() => importInputRef.current?.click()} title="Import a scenario from a JSON file" style={control}>
                  <Upload size={14} aria-hidden /> Import JSON
                </button>
                <input ref={importInputRef} type="file" accept=".json,application/json" onChange={handleImportFileChange} style={{ display: 'none' }} aria-label="Import scenario JSON file" />
              </>
            )}
          </div>

          <div style={row}>
            {hasLiveMutator && (
              <button onClick={onLiveToggle} title={isLive ? 'Stop live simulation' : 'Start live data simulation — bridge pushes updated intents every 2 s'} style={{
                ...control,
                ...(isLive && { borderColor: colors.success, backgroundColor: colors.successSubtle, color: colors.successText }),
              }}>
                <Activity size={14} aria-hidden style={{ animation: isLive ? 'pulse 1.4s ease-in-out infinite' : 'none' }} />
                {isLive ? 'Stop Sim' : 'Simulate'}
              </button>
            )}
            {compiled && currentIntent && !hypotheticalIntent && (
              <button onClick={onBranchHypothetical} title="Create an isolated what-if branch from the current intent" style={control}>
                <GitBranch size={14} aria-hidden /> Branch
              </button>
            )}
            {compiled && <DensitySelector agentRecommended={compiled.density} />}
          </div>
        </div>
      </header>

      {/* Version warning banner */}
      {versionWarning && (
        <div style={{
          backgroundColor: 'light-dark(#fef9c3, var(--hari-warning-subtle))', borderBottom: '1px solid light-dark(#fde047, #854d0e)',
          padding: '0.5rem 2rem', fontSize: '0.8rem', color: 'light-dark(#854d0e, var(--hari-warning-text))',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}><AlertTriangle size={14} /> Schema version: {versionWarning}</span>
          <button onClick={onDismissWarning} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'light-dark(#854d0e, var(--hari-warning-text))', fontWeight: 700, display: 'flex', alignItems: 'center' }}><X size={14} /></button>
        </div>
      )}
    </>
  );
}

// ─── Connection badge ─────────────────────────────────────────────────────────

function ConnectionBadge({ state, theme: { colors } }: { state: string; theme: Theme }) {
  const cfg: Record<string, { dot: string; label: string }> = {
    connected:    { dot: colors.success,   label: 'Connected' },
    connecting:   { dot: colors.warning,   label: 'Connecting…' },
    reconnecting: { dot: colors.warning,   label: 'Reconnecting' },
    disconnected: { dot: colors.textMuted, label: 'Disconnected' },
    idle:         { dot: colors.textMuted, label: 'Idle' },
    error:        { dot: colors.danger,    label: 'Error' },
  };
  const { dot, label } = cfg[state] ?? cfg.idle;
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.75rem', color: colors.textSecondary }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', backgroundColor: dot }} />
      {label}
    </div>
  );
}

/// <reference types="vite/client" />
import React from 'react';
import { ApprovalQueue, useTheme } from '@hari/ui';

const SERVER_URL: string = import.meta.env.VITE_GOVERNANCE_URL ?? 'http://localhost:3005';

export function ApprovalsView({ token, onTokenChange }: { token: string; onTokenChange: (token: string) => void }) {
  const { theme } = useTheme();
  const button: React.CSSProperties = {
    padding: '0.5rem 1rem', borderRadius: theme.radius.md, border: `1px solid ${theme.colors.border}`,
    backgroundColor: theme.colors.surface, color: theme.colors.text, cursor: 'pointer', fontSize: '0.85rem',
  };

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', padding: '1.5rem 1rem', color: theme.colors.text, fontFamily: theme.typography.family }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
        <h1 style={{ fontSize: '1.25rem', margin: 0 }}>Approvals</h1>
        {token && <button style={button} onClick={() => onTokenChange('')}>Sign out</button>}
      </div>
      {token ? (
        <ApprovalQueue serverUrl={SERVER_URL} token={token} />
      ) : (
        <form onSubmit={(e) => {
          e.preventDefault();
          onTokenChange(String(new FormData(e.currentTarget).get('token') ?? '').trim());
        }}>
          <label htmlFor="governance-token" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.375rem' }}>
            Your governance token
          </label>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <input
              id="governance-token" name="token" type="password" autoComplete="off" required
              style={{ ...button, flex: 1, cursor: 'text' }}
            />
            <button type="submit" style={{ ...button, backgroundColor: theme.colors.accent, color: theme.colors.accentText }}>Sign in</button>
          </div>
          <p style={{ fontSize: '0.8rem', color: theme.colors.textSecondary }}>
            Server: {SERVER_URL}. The token is kept in memory only, so reloading the page signs you out.
          </p>
        </form>
      )}
    </div>
  );
}

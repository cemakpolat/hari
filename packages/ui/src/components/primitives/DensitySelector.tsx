import React from 'react';
import { Glyph } from './Glyph';
import { useUIStore, type DensityMode } from '@hari/core';

// ─────────────────────────────────────────────────────────────────────────────
// DensitySelector
//
// Lets the user override the agent's recommended density at any time.
// User preference is the highest authority in the density hierarchy.
// ─────────────────────────────────────────────────────────────────────────────

const MODES: { value: DensityMode; label: string; description: string }[] = [
  { value: 'executive', label: 'Executive', description: 'Summaries, KPIs, minimal actions' },
  { value: 'operator',  label: 'Operator',  description: 'Tables, filters, workflows' },
  { value: 'expert',    label: 'Expert',    description: 'Raw data, diagnostics, assumptions' },
];

interface Props {
  agentRecommended?: DensityMode;
}

export function DensitySelector({ agentRecommended }: Props) {
  const { densityOverride, setDensityOverride } = useUIStore();

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
      <span style={{ fontSize: '0.75rem', color: 'var(--hari-text-muted, #64748b)', fontWeight: 600 }}>
        View:
      </span>
      {MODES.map((mode) => {
        const active = densityOverride === mode.value;
        const isAgentRec = !densityOverride && agentRecommended === mode.value;
        return (
          <button
            key={mode.value}
            title={mode.description}
            onClick={() =>
              setDensityOverride(densityOverride === mode.value ? null : mode.value)
            }
            style={{
              padding: '0.25rem 0.625rem',
              borderRadius: 'var(--hari-radius-md)',
              border: `1px solid ${active || isAgentRec ? 'var(--hari-accent, #4f46e5)' : 'var(--hari-border, #e2e8f0)'}`,
              backgroundColor: active ? 'var(--hari-accent, #4f46e5)' : isAgentRec ? 'var(--hari-accent-subtle, #eef2ff)' : 'var(--hari-surface, white)',
              color: active ? 'var(--hari-accent-text, white)' : isAgentRec ? 'var(--hari-accent, #4338ca)' : 'var(--hari-text-secondary, #475569)',
              fontSize: '0.8rem',
              fontWeight: active || isAgentRec ? 600 : 400,
              cursor: 'pointer',
              transition: 'all 0.15s',
            }}
          >
            {mode.label}
            {isAgentRec && !active && (
              <span style={{ fontSize: '0.6rem', marginLeft: '0.25rem', opacity: 0.8 }}>
                <Glyph>★</Glyph>
              </span>
            )}
          </button>
        );
      })}
      {densityOverride && (
        <button
          onClick={() => setDensityOverride(null)}
          title="Reset to agent recommendation"
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--hari-text-muted, #64748b)',
            cursor: 'pointer',
            fontSize: '0.75rem',
          }}
        >
          reset
        </button>
      )}
    </div>
  );
}

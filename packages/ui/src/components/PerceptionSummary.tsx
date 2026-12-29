import React from 'react';
import type { SituationalPerception } from '@hari/core';
import { useTheme } from '../ThemeContext';

/**
 * What a decision is based on: the question, the agent's answer, and what it
 * observed, does not know, assumes and recommends, kept apart from each other.
 */
export function PerceptionSummary({ perception }: { perception: SituationalPerception }) {
  const { theme } = useTheme();
  const { view, evidence, recommendations, originatingQuestion } = perception;

  const confidence = (value: number) => (
    <strong style={{ color: value < 0.5 ? theme.colors.dangerText : value <= 0.8 ? theme.colors.warningText : theme.colors.successText }}>
      {Math.round(value * 100)}% confident
    </strong>
  );
  const section = (title: string, items: React.ReactNode[], empty?: string) =>
    items.length === 0 && !empty ? null : (
      <div style={{ marginTop: '0.5rem' }}>
        <div style={{ fontWeight: 700, fontSize: '0.75rem', color: theme.colors.textSecondary }}>{title}</div>
        {items.length > 0
          ? <ul style={{ margin: '0.125rem 0 0', paddingLeft: '1.25rem' }}>{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
          : <div>{empty}</div>}
      </div>
    );

  return (
    <div style={{
      padding: '0.75rem', marginBottom: '0.5rem', fontSize: '0.8rem', overflowWrap: 'anywhere',
      color: theme.colors.text, backgroundColor: theme.colors.surface,
      border: `1px solid ${theme.colors.border}`, borderRadius: theme.radius.md,
    }}>
      <h2 style={{ margin: 0, fontSize: '1rem' }}>{originatingQuestion}</h2>
      <div style={{ marginTop: '0.25rem' }}>
        {view.answerSummary ? `${view.answerSummary} ` : ''}({confidence(view.confidence)})
      </div>
      {section('Evidence', evidence.map((e) => <>{e.claim} <span style={{ color: theme.colors.textSecondary }}>(source: {e.source}, {confidence(e.confidence)})</span></>))}
      {section('Not known', view.unknowns, 'The agent lists no unknowns.')}
      {section('Assumed', view.assumptions)}
      {section('Recommended', recommendations.map((r) => <>{r.action}: {r.rationale} ({confidence(r.confidence)})</>))}
    </div>
  );
}

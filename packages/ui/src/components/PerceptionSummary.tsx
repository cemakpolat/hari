import React from 'react';
import { visibleText, type SituationalPerception } from '@hari/core';
import { useTheme } from '../ThemeContext';

/**
 * What a decision is based on: the question, the agent's answer, what the action
 * changes according to the service that runs it, and what the agent observed,
 * does not know, assumes and recommends, kept apart from each other.
 */
export function PerceptionSummary({ perception }: { perception: SituationalPerception }) {
  const { theme } = useTheme();
  const { view, evidence, effects, effectsUnavailable, recommendations, originatingQuestion } = perception;
  const cell: React.CSSProperties = { textAlign: 'left', padding: '0.25rem 0.75rem 0.25rem 0', borderBottom: `1px solid ${theme.colors.border}` };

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
      {effects.length > 0 ? (
        <table style={{ marginTop: '0.5rem', width: '100%', borderCollapse: 'collapse' }}>
          <caption style={{ textAlign: 'left', fontWeight: 700, fontSize: '0.75rem', color: theme.colors.textSecondary }}>
            What changes (measured by the service that runs the action)
          </caption>
          <thead>
            <tr>{['What', 'Before', 'After'].map((h) => <th key={h} scope="col" style={cell}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {effects.map((e, i) => (
              <tr key={i}>
                <th scope="row" style={{ ...cell, fontWeight: 400 }}>{visibleText(e.what)}</th>
                <td style={cell}>{visibleText(e.before)}</td>
                <td style={{ ...cell, fontWeight: 700 }}>{visibleText(e.after)}{e.before === e.after ? ' (no change)' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : section('What changes', [], `Not measured${effectsUnavailable ? `. The reason given: \u201C${visibleText(effectsUnavailable)}\u201D` : ''}. You only have the agent\u2019s word for it.`)}
      {section('Evidence', evidence.map((e) => <>{e.claim} <span style={{ color: theme.colors.textSecondary }}>(source: {e.source}, {confidence(e.confidence)})</span></>))}
      {section('Not known', view.unknowns, 'The agent lists no unknowns.')}
      {section('Assumed', view.assumptions)}
      {section('Recommended', recommendations.map((r) => <>{r.action}: {r.rationale} ({confidence(r.confidence)})</>))}
    </div>
  );
}

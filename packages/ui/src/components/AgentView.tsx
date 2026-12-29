import React from 'react';
import { visibleText, type SituationalPerception } from '@hari/core';
import { useTheme } from '../ThemeContext';
import { IntentErrorBoundary } from './IntentErrorBoundary';
import { DataFields } from './IntentRenderer';
import { TimelineRenderer } from './TimelineRenderer';

/** Agent data with disguising characters escaped in every string and key. */
function visibleData(value: unknown): unknown {
  if (typeof value === 'string') return visibleText(value);
  if (Array.isArray(value)) return value.map(visibleData);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [visibleText(k), visibleData(v)]));
  }
  return value;
}

/**
 * The view that the agent chose for this decision, next to the approve button.
 *
 * It must not be able to act or to pose as HARI, so the agent's buttons and
 * controls are left out, and only passive content is drawn: a timeline as a
 * timeline, and any other type as plain fields and tables. The renderers for
 * documents, trees, maps and so on can contain links, images and buttons.
 */
export function AgentView({ perception }: { perception: SituationalPerception }) {
  const { theme } = useTheme();
  const { renderContract } = perception.view;
  const data = React.useMemo(() => visibleData(renderContract.data) as Record<string, unknown>, [renderContract]);
  if (Object.keys(data).length === 0) return null;

  return (
    <details aria-label="The agent's own view" style={{
      padding: '0.75rem', marginBottom: '0.5rem', fontSize: '0.8rem', overflowWrap: 'anywhere', overflowX: 'auto',
      color: theme.colors.text, border: `1px dashed ${theme.colors.border}`, borderRadius: theme.radius.md,
    }}>
      {/* Folded away: it is the agent's choice, neither a measured fact nor needed to decide */}
      <summary style={{ cursor: 'pointer', fontSize: '0.75rem', color: theme.colors.textSecondary }}>
        <strong>The agent&apos;s own view.</strong> The agent chose what to show here. Not verified.
      </summary>
      {/* A new request must not inherit the error of the last one */}
      <div style={{ marginTop: '0.5rem' }}>
      <IntentErrorBoundary key={renderContract.intentId}>
        {renderContract.type === 'timeline' ? <TimelineRenderer data={data} /> : <DataFields data={data} />}
      </IntentErrorBoundary>
      </div>
    </details>
  );
}

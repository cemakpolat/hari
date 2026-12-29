import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import {
  AuthorityContextSchema,
  ComponentRegistryManager,
  GovernedActionSchema,
  SituationalViewSchema,
  compileIntent,
  type Precondition,
} from '@hari/core';
import { SituationalViewRenderer } from '../components/SituationalViewRenderer';

const ID = '11111111-1111-4111-8111-111111111111';

function renderView(expiresInMs: number, ...statuses: Precondition['status'][]) {
  const now = Date.now();
  const view = SituationalViewSchema.parse({
    situationId: ID,
    question: 'Is it safe to restart the replica?',
    scope: { systems: ['db'] },
    confidence: 0.9,
    generatedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + expiresInMs).toISOString(),
    renderContract: {
      version: '1.0.0', intentId: ID, type: 'diagnostic_overview', domain: 'ops',
      primaryGoal: 'Check replica', confidence: 0.9, density: 'operator', data: {},
    },
  });
  const action = GovernedActionSchema.parse({
    action: { id: 'restart', label: 'Restart' },
    intent: 'Clear lag',
    impactScope: { scope: 'team', affectedSystems: ['db'] },
    reversibility: 'fully_reversible',
    requiredAuthority: 'approve',
    preconditions: statuses.map((status) => ({ description: `${status} check`, status })),
    actionConfidence: 0.9,
  });
  const onDecision = vi.fn();
  render(
    <SituationalViewRenderer
      view={view}
      compiledView={compileIntent(view.renderContract, new ComponentRegistryManager())}
      governedActions={[action]}
      authority={AuthorityContextSchema.parse({
        currentMode: 'approve', holderId: 'u1', holderName: 'User', enteredAt: new Date(now).toISOString(),
      })}
      onGovernedDecision={onDecision}
    />,
  );
  return onDecision;
}

const restart = () => screen.getByRole('button', { name: 'Restart' });
const confirm = () => screen.getByRole('button', { name: 'Yes, approve' });

afterEach(() => {
  vi.useRealTimers();
});

describe('approval guards in SituationalViewRenderer', () => {
  it('allows approval on a fresh view', () => {
    const onDecision = renderView(60_000);
    fireEvent.click(restart());
    fireEvent.click(confirm());
    expect(onDecision).toHaveBeenCalledWith('restart', 'approved', undefined);
  });

  // 1s is inside the 5 minute "stale" grace period, which must block as well
  it.each([1_000, 86_400_000])('blocks approval on a view that expired %i ms ago', (ago) => {
    const onDecision = renderView(-ago);
    expect(restart()).toBeDisabled();
    expect(screen.getByText(/This view has expired/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Defer' }));
    expect(onDecision).toHaveBeenCalledWith('restart', 'deferred', undefined);
  });

  it('blocks approval when the view expires during confirmation', () => {
    vi.useFakeTimers();
    renderView(10_000);
    fireEvent.click(restart());
    expect(confirm()).not.toBeDisabled();
    act(() => { vi.advanceTimersByTime(10_001); });
    expect(confirm()).toBeDisabled();
  });

  it('re-checks expiry at click time when the timer has not fired', () => {
    vi.useFakeTimers();
    const onDecision = renderView(10_000);
    fireEvent.click(restart());
    vi.setSystemTime(Date.now() + 20_000);
    fireEvent.click(confirm());
    expect(onDecision).not.toHaveBeenCalled();
    expect(confirm()).toBeDisabled();
  });

  it('requires a rationale when a precondition is unknown', () => {
    const onDecision = renderView(60_000, 'unknown');
    fireEvent.click(restart());
    expect(confirm()).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText(/Why are you approving/), { target: { value: 'Checked by hand' } });
    fireEvent.click(confirm());
    expect(onDecision).toHaveBeenCalledWith('restart', 'approved', 'Checked by hand');
  });

  it('an unknown precondition does not unlock an unmet one', () => {
    renderView(60_000, 'unmet', 'unknown');
    expect(restart()).toBeDisabled();
  });
});

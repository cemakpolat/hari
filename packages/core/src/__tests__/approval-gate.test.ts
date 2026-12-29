import { describe, it, expect } from 'vitest';
import { hashAction } from '../approval/gate';

const action = (payload: Record<string, unknown>) => ({
  action: { id: 'a', label: 'A', payload },
  intent: 'x',
  impactScope: { scope: 'self' as const, affectedSystems: [] },
  reversibility: 'irreversible' as const,
  requiredAuthority: 'approve' as const,
  actionConfidence: 1,
});

// Signing, waiting and single use are tested against a real server in dev-services
describe('hashAction', () => {
  it('ignores key order at any depth, but not array order or values', async () => {
    const base = await hashAction(action({ a: 1, b: { c: 2, d: [1, 2] } }));
    expect(await hashAction(action({ b: { d: [1, 2], c: 2 }, a: 1 }))).toBe(base);
    expect(await hashAction(action({ a: 1, b: { c: 2, d: [2, 1] } }))).not.toBe(base);
    expect(await hashAction(action({ a: 1, b: { c: '2', d: [1, 2] } }))).not.toBe(base);
  });
});

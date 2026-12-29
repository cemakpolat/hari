import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApprovalRequestSchema, ComponentRegistryManager, GovernedActionSchema, compileIntent } from '@hari/core';
import { ANSWER_SCHEMA, toPerception, type Answer } from '../../../../examples/shared/perception.js';

// The examples tell models to follow ANSWER_SCHEMA. What it asks for must be what HARI accepts.
type Schema = { type: string; enum?: string[]; items?: Schema; properties?: Record<string, Schema> };
const fill = (s: Schema): unknown =>
  s.enum ? s.enum[0]
  : s.type === 'object' ? Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, fill(v)]))
  : s.type === 'array' ? [fill(s.items as Schema)]
  : s.type === 'number' ? 0.4
  : 'some text';

const opts = { question: 'Is the payment service healthy?', agentId: 'test', expiresInMs: 60_000 };
const action = GovernedActionSchema.parse({
  action: { id: 'x', label: 'x' }, intent: 'x', impactScope: { scope: 'team', affectedSystems: [] },
  reversibility: 'fully_reversible', requiredAuthority: 'approve', actionConfidence: 0.5,
});

test('an answer as the examples ask for it is a valid approval request, with nothing lost', () => {
  const answer = fill(ANSWER_SCHEMA as Schema) as Answer;
  const { perception } = ApprovalRequestSchema.parse({ action, perception: toPerception(answer, opts) });
  assert.deepEqual(perception.evidence, answer.evidence);
  assert.deepEqual(perception.recommendations, answer.recommendations);
  assert.deepEqual(perception.view.unknowns, answer.unknowns);
  assert.deepEqual(perception.view.assumptions, answer.assumptions);
  assert.equal(perception.view.answerSummary, answer.answer);
  compileIntent(perception.view.renderContract, new ComponentRegistryManager(), { validationMode: 'STRICT' });
});

test('an answer that leaves out what it does not know is refused, not filled in', () => {
  const { unknowns: _, ...rest } = fill(ANSWER_SCHEMA as Schema) as Answer;
  assert.throws(() => toPerception(rest as Answer, opts), /no list of unknowns/);
  assert.throws(() => toPerception(null as unknown as Answer, opts), /no list of evidence/);
});

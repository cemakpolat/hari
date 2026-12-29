/**
 * From a model's answer to a HARI perception. Used by every example here.
 *
 * The model writes only what needs judgement. Code adds the IDs, timestamps,
 * expiry and the wrapper, because models get those wrong and need not know them.
 */
import { randomUUID } from 'node:crypto';
import type { SituationalPerceptionInput } from '@hari/core';

const text = (description: string) => ({ type: 'string', description });
const list = (description: string, items: object = { type: 'string' }) => ({ type: 'array', description, items });
const object = (properties: Record<string, object>) => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});
const confidence = { type: 'number', description: 'From 0 to 1. Without live data use 0.3 to 0.5. Never 0.99 or 1.' };

/** JSON Schema of what the model has to write. */
export const ANSWER_SCHEMA = object({
  answer: text('Your answer to the question, in one or two sentences'),
  systems: list('The systems this answer is about. At least one.'),
  riskLevel: { type: 'string', enum: ['low', 'medium', 'high', 'critical'], description: 'If unsure, use the higher one' },
  confidence,
  unknowns: list('What you do not know that matters here. Without live data there is always something.'),
  assumptions: list('What you take for granted'),
  evidence: list('What you observed, not what you conclude. If you have no data, say so with low confidence.', object({
    claim: text('The observation'),
    source: text('The system or dataset it comes from'),
    confidence,
  })),
  recommendations: list('What should be done. Empty if nothing.', object({
    action: text('The action, in one sentence'),
    rationale: text('Why'),
    confidence,
  })),
});

export type Answer = Pick<SituationalPerceptionInput, 'evidence' | 'recommendations'> & {
  answer: string;
  systems: string[];
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  confidence: number;
  unknowns: string[];
  assumptions: string[];
};

export const INSTRUCTIONS = `You assess operational situations for a person who has to decide what to do.
You have no live access to production systems. Never invent measurements: say what you do not know instead.`;

/**
 * Wrap a model's answer. Parse the result with SituationalPerceptionSchema:
 * the answer comes from a model, so its type is a hope and not a fact.
 */
export function toPerception(
  answer: Answer,
  opts: { question: string; agentId: string; expiresInMs: number; priority?: number },
): SituationalPerceptionInput {
  // The schema would fill these with [], which hides that the model left them out
  for (const key of ['evidence', 'unknowns', 'assumptions'] as const) {
    if (!Array.isArray(answer?.[key])) throw new Error(`The answer has no list of ${key}`);
  }
  const now = Date.now();
  const generatedAt = new Date(now).toISOString();
  const scope = { systems: answer.systems, riskLevel: answer.riskLevel };
  return {
    perceptionId: randomUUID(),
    schemaVersion: '1.0.0',
    originatingQuestion: opts.question,
    scope,
    submittedAt: generatedAt,
    agentId: opts.agentId,
    evidence: answer.evidence,
    recommendations: answer.recommendations,
    view: {
      situationId: randomUUID(),
      question: opts.question,
      answerSummary: answer.answer,
      scope,
      confidence: answer.confidence,
      unknowns: answer.unknowns,
      assumptions: answer.assumptions,
      generatedAt,
      expiresAt: new Date(now + opts.expiresInMs).toISOString(),
      priority: opts.priority,
      renderContract: {
        version: '1.0.0',
        intentId: randomUUID(),
        type: 'chat',
        domain: 'operations',
        primaryGoal: opts.question,
        confidence: answer.confidence,
        data: { messages: [{ id: randomUUID(), role: 'agent', content: answer.answer, timestamp: now }] },
      },
    },
  };
}

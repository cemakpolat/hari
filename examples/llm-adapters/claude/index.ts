/**
 * HARI × Claude: Reference Integration
 *
 * Claude answers by calling a tool. The tool's schema asks only for what needs
 * judgement: the answer, evidence, unknowns, assumptions, confidence. Code adds
 * the rest and validates the result (see ../../shared/perception.ts).
 *
 * `strict: true` makes the tool input follow the schema. The tool is requested
 * in the prompt and not forced with `tool_choice`, which current models reject.
 *
 * To run (after `ant auth login`, or with ANTHROPIC_API_KEY set):
 *   npx tsx examples/llm-adapters/claude/index.ts
 *   npx tsx examples/llm-adapters/claude/index.ts "Is our auth service degraded?"
 *
 * Prerequisites:
 *   npm install @anthropic-ai/sdk
 */

import {
  SituationalPerceptionSchema,
  LLMValidationError,
  compileIntent,
  ComponentRegistryManager,
  checkPerceptionMisuse,
  assertPerceptionNotExpired,
} from '@hari/core';
import type { SituationalPerception, AuthorityMode } from '@hari/core';
import { ANSWER_SCHEMA, INSTRUCTIONS, toPerception, type Answer } from '../../shared/perception.js';

// ── Configuration ─────────────────────────────────────────────────────────────

const CLAUDE_MODEL = process.env['CLAUDE_MODEL'] ?? 'claude-opus-5-6';
const AUTHORITY_MODE: AuthorityMode = 'observe';

const ANSWER_TOOL = {
  name: 'answer',
  description: 'Give your assessment to the person who asked. Always answer with this tool, never with text.',
  strict: true,
  input_schema: ANSWER_SCHEMA,
};

// ── LLM call ──────────────────────────────────────────────────────────────────

async function callClaude(question: string): Promise<unknown> {
  // Dynamic import to keep example runnable without SDK as a workspace dep
  type AnthropicConstructor = new () => {
    messages: {
      create: (opts: {
        model: string;
        max_tokens: number;
        system: string;
        tools: unknown[];
        messages: Array<{ role: 'user'; content: string }>;
      }) => Promise<{ stop_reason: string | null; content: Array<{ type: string; name?: string; input?: unknown }> }>;
    };
  };

  const { default: Anthropic } = await import('@anthropic-ai/sdk' as string).catch(() => {
    throw new Error('@anthropic-ai/sdk not installed. Run: npm install @anthropic-ai/sdk');
  }) as { default: AnthropicConstructor };

  const response = await new Anthropic().messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 16000,
    system: `${INSTRUCTIONS}\nAnswer by calling the "${ANSWER_TOOL.name}" tool once.`,
    tools: [ANSWER_TOOL],
    messages: [{ role: 'user', content: question }],
  });

  // Only with this stop reason is the input complete and does it follow the schema
  const call = response.stop_reason === 'tool_use' && response.content.find((b) => b.type === 'tool_use');
  if (!call) {
    console.error(`[HARI] Claude gave no answer with the tool (stop reason: ${response.stop_reason}).`);
    return null;
  }
  return call.input;
}

// ── Perception pipeline ───────────────────────────────────────────────────────

async function perceive(question: string): Promise<SituationalPerception | null> {
  // Step 1: Get Claude's answer (already parsed JSON)
  const toolInput = await callClaude(question);
  if (!toolInput) return null;

  console.log('\n[HARI] Raw tool input received from Claude:');
  console.log(JSON.stringify(toolInput, null, 2));

  // Step 2: Validate against the HARI SituationalPerception schema (STRICT)
  //
  // This is the critical trust boundary.  Even though Claude used a strongly-
  // typed tool definition, we never trust unvalidated LLM output.  The Zod
  // schema is the authoritative contract.
  try {
    const perception = SituationalPerceptionSchema.parse(
      toPerception(toolInput as Answer, { question, agentId: CLAUDE_MODEL, expiresInMs: 15 * 60_000 }),
    );

    // Step 3: Dev-mode misuse checks
    checkPerceptionMisuse(
      {
        originatingQuestion: perception.originatingQuestion,
        confidence: perception.view.confidence,
        view: { expiresAt: perception.view.expiresAt ?? null },
        evidence: perception.evidence,
        recommendations: perception.recommendations,
      },
      'claude-adapter',
    );

    return perception;
  } catch (err) {
    if (err instanceof LLMValidationError) {
      console.error('[HARI] STRICT validation failed (LLMValidationError):');
      err.violations.forEach((v) => console.error('  •', v));
    } else {
      console.error('[HARI] Schema validation failed (Zod parse error):', err);
    }
    return null;
  }
}

// ── Uncertainty renderer (console) ────────────────────────────────────────────
//
// In a real UI this is rendered by <UncertaintyIndicators /> from @hari/ui.
// Here we print it to stdout to demonstrate the mapping.

function printUncertainty(perception: SituationalPerception): void {
  const { view } = perception;
  const confidencePct = (view.confidence * 100).toFixed(0);
  const level =
    view.confidence >= 0.75 ? 'HIGH' :
    view.confidence >= 0.5  ? 'MODERATE' :
                              'LOW ⚠';

  console.log(`\n┌─ UNCERTAINTY PROFILE ${'─'.repeat(35)}`);
  console.log(`│ Overall Confidence : ${confidencePct}% (${level})`);
  console.log(`│ Confidence < 50%   : ${view.confidence < 0.5 ? 'YES — UI warning displayed' : 'no'}`);

  if (view.unknowns.length > 0) {
    console.log(`│`);
    console.log(`│ Known Unknowns (Epistemic Uncertainty):`);
    view.unknowns.forEach((u) => console.log(`│   ? ${u}`));
  }

  if (view.assumptions.length > 0) {
    console.log(`│`);
    console.log(`│ Assumptions (UncertaintyIndicators panel):`);
    view.assumptions.forEach((a) => console.log(`│   ~ ${a}`));
  }

  console.log(`│`);
  console.log(`│ Evidence Sources   : ${perception.evidence.length}`);
  perception.evidence.forEach((e) => {
    const conf = (e.confidence * 100).toFixed(0);
    console.log(`│   [${conf}%] ${e.source}: "${e.claim.slice(0, 80)}${e.claim.length > 80 ? '…' : ''}"`);
  });

  console.log(`└${'─'.repeat(57)}`);
}

// ── Render pipeline ───────────────────────────────────────────────────────────

function render(perception: SituationalPerception, authorityMode: AuthorityMode): void {
  // 1. Enforce time-bounding — reject expired views before rendering anything
  assertPerceptionNotExpired(perception.view);

  const { view } = perception;

  console.log('\n═══════════════════════════════════════════════════════════');
  console.log(`HARI Perception Output — Claude Adapter`);
  console.log('═══════════════════════════════════════════════════════════');
  console.log(`Question    : ${perception.originatingQuestion}`);
  console.log(`Agent       : ${perception.agentId}`);
  console.log(`Model       : ${CLAUDE_MODEL}`);
  console.log(`Authority   : ${authorityMode.toUpperCase()}`);
  console.log(`Confidence  : ${(view.confidence * 100).toFixed(0)}%`);
  console.log(`Expires     : ${view.expiresAt ?? `on condition: ${view.invalidationCondition}`}`);
  console.log(`Status      : ${view.status}`);
  console.log('───────────────────────────────────────────────────────────');

  if (view.answerSummary) {
    console.log(`Summary     : ${view.answerSummary}`);
  }

  console.log(`Scope       : ${view.scope.systems.join(', ')} | risk=${view.scope.riskLevel ?? 'unspecified'}`);

  // 2. Print uncertainty analysis (in UI: rendered by <UncertaintyIndicators />)
  printUncertainty(perception);

  // 3. Compile intent through the HARI registry
  const registry = new ComponentRegistryManager();
  try {
    const compiled = compileIntent(view.renderContract, registry, { validationMode: 'STRICT' });
    console.log(`\n[Renderer] ${compiled.domain}/${compiled.type} — "${compiled.primaryGoal}"`);
    console.log(`[Renderer] Density: ${compiled.density}`);
  } catch (err) {
    if (err instanceof LLMValidationError) {
      console.error('[HARI] Intent compilation failed (STRICT):', err.violations);
    } else {
      console.error('[HARI] Intent compilation error:', err);
    }
  }

  // 4. Authority gate
  console.log(`\n[Authority] Mode: ${authorityMode}`);
  if (authorityMode === 'observe') {
    console.log('[Authority] Read-only. Human is observing. No actions can be triggered.');
  } else if (authorityMode === 'approve') {
    console.log('[Authority] Approval mode. HARI governance controls surfaced.');
    if (perception.recommendations.length > 0) {
      console.log('[Authority] Pending recommendations:');
      perception.recommendations.forEach((r) =>
        console.log(`  ${r.action}: ${r.rationale}`),
      );
    }
  }

  console.log('\n═══════════════════════════════════════════════════════════\n');
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const question =
    process.argv[2] ??
    'Is the authentication service healthy enough to support tonight\'s planned deployment?';

  console.log(`\n[HARI] Claude Adapter`);
  console.log(`[HARI] Model        : ${CLAUDE_MODEL}`);
  console.log(`[HARI] Validation   : STRICT (Zod schema)`);
  console.log(`[HARI] Authority    : ${AUTHORITY_MODE}`);
  console.log(`[HARI] Question     : "${question}"\n`);
  console.log('[HARI] Calling Claude via Tool Use...');

  const perception = await perceive(question);

  if (!perception) {
    console.log('\n[HARI] Insufficient information — rendering error state.');
    console.log('       The Claude tool output did not meet the HARI perception contract.');
    console.log('       UI should surface: "The agent could not produce a valid assessment."');
    process.exit(1);
  }

  render(perception, AUTHORITY_MODE);
}

main().catch((err) => {
  console.error('[HARI] Fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
});

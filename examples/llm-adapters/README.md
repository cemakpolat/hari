# HARI LLM Adapters — Reference Implementations

This directory contains reference integrations showing how to adapt various LLM
provider APIs to HARI's `SituationalPerception` pipeline.

| Adapter | Model | Key Technique |
|---------|-------|---------------|
| [`claude/`](./claude/) | Claude Opus 5.6 | Tool Use → `SituationalPerception` |

---

## Claude (`claude/index.ts`)

Claude answers by calling a tool with `strict: true`, so its input follows the
schema. The prompt asks for the tool call. It is not forced with `tool_choice`,
which current Claude models reject.

Claude writes only what needs judgement. Code adds the rest:

| Claude writes | Becomes |
|---|---|
| `answer` | `view.answerSummary` and the rendered message |
| `systems`, `riskLevel` | `scope` and `view.scope` |
| `confidence`, `unknowns`, `assumptions` | the same fields in `view` |
| `evidence[]`: `claim`, `source`, `confidence` | `evidence[]` |
| `recommendations[]`: `action`, `rationale`, `confidence` | `recommendations[]` |
| *(nothing)* | IDs, timestamps, `expiresAt` (15 minutes) and `renderContract`, added by `toPerception()` |

An answer that leaves out its evidence, unknowns or assumptions is refused.

### Running

```bash
npm install @anthropic-ai/sdk
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart

npx tsx examples/llm-adapters/claude/index.ts
npx tsx examples/llm-adapters/claude/index.ts "Is the payment service ready for Black Friday traffic?"
CLAUDE_MODEL=claude-haiku-5-5 npx tsx examples/llm-adapters/claude/index.ts
```

### Conformance Checklist

- [x] `originatingQuestion` is ≥ 10 chars, not generic
- [x] Every view has `expiresAt`
- [x] Confidence reflects real uncertainty (system prompt enforced)
- [x] `evidence` is non-empty
- [x] `unknowns` is non-empty when Claude has no real data
- [x] STRICT Zod validation applied before any render
- [x] `assertPerceptionNotExpired()` called before render
- [x] `checkPerceptionMisuse()` called in dev mode

---

## Adding More Adapters

To add a new LLM provider adapter (e.g. Gemini, Mistral, Cohere):

1. Create `examples/llm-adapters/<provider>/index.ts`
2. Ask for `ANSWER_SCHEMA` and wrap the answer with `toPerception()` (`examples/shared/perception.ts`)
3. Always validate with `SituationalPerceptionSchema.parse()`
4. Always call `assertPerceptionNotExpired()` before render
5. Add your adapter to the table in this README

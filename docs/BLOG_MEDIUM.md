# The Last Interface: Why AI Agents Need a Governance Runtime Before They Run Our World

*A deep technical and philosophical look at HARI — the Human–Agent Reasoning Interface*

> **Suggested Medium subtitle:** HARI is not just system architecture for AI agents. It is social architecture for trust, authority, accountability, and human judgment in an agent-driven world.
>
> **Suggested Medium tags:** `Artificial Intelligence`, `AI Agents`, `System Design`, `Future`, `Governance`
>
> **Audience:** founders, product leaders, infrastructure teams, AI platform engineers, policy thinkers, and anyone trying to understand what real human oversight of autonomous systems should look like.

---

It is 2:47 AM. You are on-call. Your phone lights up.

Not with a push notification. Not with a Slack message saying "something seems off." An AI agent has detected a cascading database failure across three production shards. It has already simulated 14 recovery paths. It knows the blast radius of each. It has ranked them. It is waiting for you.

You have four minutes before the cascade becomes unrecoverable.

What does the screen show you?

If your answer is "it depends on what's in our dashboards," you have already lost. And this is the problem that HARI was built to solve.

---

## The Asymmetry That Defines Our Era

There is a fundamental mismatch between AI agents and humans that most of the tech industry is quietly ignoring.

On one side, you have the **AI Agent**, which operates at millisecond speed, processes thousands of signals simultaneously, and feels no fatigue. On the other side, you have the **Human**, who operates at a minute-scale, relies on narrative context, and absorbs a limited amount of information at once. Yet, it is the human who carries the full legal, moral, and operational accountability.

```mermaid
graph LR
    subgraph ag ["AI Agent"]
        a1["Millisecond cycles"]
        a2["No fatigue"]
        a3["No accountability"]
        a4["Processes 10,000+ signals"]
        a5["Executes"]
    end
    subgraph hu ["Human"]
        h1["Minute-scale comprehension"]
        h2["Cognitive bandwidth limits"]
        h3["Full legal and moral weight"]
        h4["Needs to understand 'why'"]
        h5["Judges and authorizes"]
    end
    ag <-->|"Fundamental Mismatch"| hu
```

This gap is not a temporary engineering problem. As agents grow more capable—reasoning over longer contexts, orchestrating other agents, and executing multi-day plans autonomously—this mismatch deepens. Humans are not suddenly going to "think faster" to compensate. We cannot simply slow the agents down. Instead, we must redesign the human-agent connection point *around* this reality, rather than pretending it does not exist.

The technology industry responded to this mismatch in the worst possible way: it built **dashboards**.

A dashboard makes dangerous assumptions:
- It assumes the human has time to wander through charts and find the insight.
- It assumes the underlying data is perfectly current.
- It assumes the human already knows what question to ask.
- Above all, it assumes that evaluating uncertainty is the human's problem.

None of these assumptions hold during a 2:47 AM severity-1 incident, a market flash-crash, or when a fleet of autonomous vehicles requires an edge-case override in a split second.

Something different was needed. We needed an interface that respects the speed and scope of agents, while honoring the cognitive limits and ultimate accountability of humans.

---

## Introducing HARI

**HARI — Human–Agent Reasoning Interface** — is not a UI kit. It is not a dashboard framework. It is not a chatbot wrapper. It is not a monitoring tool.

HARI is a **perception and governance runtime**: the structured middleware layer between autonomous AI agents and the humans who must authorize their highest-stakes actions.

> "UI is not output. It is perception."

Every HARI view answers a *specific question* that a human asked or that the agent determined the human urgently needs answered. There are no persistent screens. There are no menus. There are no dashboards. There is a question, an answer with expiry, and a set of governed actions the human can authorize.

```mermaid
flowchart LR
    subgraph noh ["Without HARI"]
        direction TB
        n1["Open dashboard"] --> n2["Scan for anomalies"]
        n2 --> n3["Guess what matters"]
        n3 --> n4["Click a button"]
        n4 --> n5["No decision record"]
        n5 --> n6["Data 6+ hours stale"]
    end
    subgraph wh ["With HARI"]
        direction TB
        w1["Agent surfaces question"] --> w2["Read confidence-scored answer"]
        w2 --> w3["See unknowns and evidence"]
        w3 --> w4["Authorize governed action"]
        w4 --> w5["Immutable record auto-created"]
        w5 --> w6["View expires — stale is blocked"]
    end
```

---

## The Perception Contract: The Hard Boundary

The most important concept in HARI is the **Perception Contract**.

Before a single pixel is rendered to a human, the AI agent must produce a validated JSON object called a `SituationalView`. It is not the agent's raw output. It is not a stream of text. It is a formally structured declaration of what the agent observed, what it recommends, how confident it is, what it does not know, and how long this understanding is valid.

```mermaid
graph TD
    PC(["PERCEPTION CONTRACT"])
    PC --> Q["originatingQuestion\n'Is the EU-WEST-2 DB cluster recovering\nfrom the replication lag spike?'"]
    PC --> CF["confidence: 0.73"]
    PC --> EX["expiresAt: 2026-03-17T02:54:00Z\n7 minutes from now"]
    PC --> UN["unknowns\nCause of initial lag spike\nWhether replica-3 rejoined"]
    PC --> AS["assumptions\nMonitoring heartbeat is accurate\nNo concurrent schema migration"]
    PC --> EV["evidence\nreplication_lag: 8400ms\naffected_shards: 2, 5, 7"]
    PC --> RC["recommendations\nFailover to replica-1\nEnable read-throttling"]
```

In **STRICT mode** — the only mode permitted in production — if the agent's output does not pass schema validation, the human sees two words: **"Insufficient Information."** Not a hallucinated UI. Not a partial render. Not a best-guess chart. Two words, and a prompt to ask a better-formed question.

For developers, HARI also provides **LENIENT mode** (violations collected as warnings, best-effort render) and **DIAGNOSTIC mode** (full violation context returned, render blocked). These exist for development and debugging only. In production, STRICT is not optional; it is the contract.

This is radical. This is intentional. This is what makes HARI different from every AI interface built on the assumption that the model's output can be trusted.

---

## Architecture: The Four-Layer Stack

HARI is built as a pnpm monorepo with four packages that compose into a complete governance stack. Each layer has a single responsibility: `@hari/core` defines the contracts; `@hari/ui` renders them with governance semantics enforced; `@hari/dev-services` provides transport servers and audit persistence; `@hari/demo` shows it all working end-to-end.

```mermaid
graph TD
    A["@hari/demo\nInteractive reference app — Vite + React\n24 scenarios including 4 governance-specific"]
    B["@hari/ui\n19,430 lines — React 18\nTrustSurface · GovernedActionPanel · ApprovalWorkflow\n13 intent renderers · 17 primitives · 6 hooks"]
    C["@hari/core\n5,710 lines — TypeScript strict\nZod schemas · Compiler · Transport bridges\nGovernance engine · Audit · Telemetry"]
    D["@hari/dev-services\nSSE + WebSocket + MCP servers\nSQLite audit backend · Governance server"]
    A --> B
    B --> C
    C --> D
```

### The Data Flow: From Human Question to Decision Record

Every interaction follows the same pipeline. The question is always the origin; the DecisionRecord is always the terminus. Nothing bypasses validation; nothing renders without a governance frame.

```mermaid
flowchart TD
    A(["Human asks a question"]) --> B["QuestionIntent\ntyped · structured · urgency-tagged"]
    B --> C["LLM reasoning + tool calls"]
    C --> D["SituationalView JSON"]
    D --> E{"STRICT Mode Validation\nZod schema + business rules"}
    E -->|"PASS"| F["Intent Compiler"]
    E -->|"FAIL"| G["Insufficient Information\n+ question reformulation prompt"]
    F --> H["React component tree"]
    H --> I1["TrustSurface\nmandatory"]
    H --> I2["QuestionIntentBar\nalways visible"]
    H --> I3["Domain renderer\nchart / form / timeline / map..."]
    H --> I4["GovernedActionPanel"]
    I1 & I2 & I3 & I4 --> J{"Human decision\napprove · reject · escalate · defer"}
    J --> K(["DecisionRecord\nimmutable · auto-generated\nlinked to perception, question, human"])
```

### Technical Stack

| Layer | Technology | Why |
|---|---|---|
| Language | TypeScript (strict mode) | End-to-end type safety for governance data |
| Schema validation | Zod + business refinements | Runtime validation of LLM output |
| UI | React 18 | Industry standard, ecosystem breadth |
| State | Zustand + Immer | Predictable governance state transitions |
| Build | tsup (library), Vite (demo) | Modern ESM + CJS distribution |
| Testing | Vitest + Testing Library | 1,502 assertions, 47 test files |
| Transport | WebSocket, SSE, MCP | Native Model Context Protocol (MCP) support + decoupled bridges |
| Persistence | SQLite → PostgreSQL | Audit trail with full compliance querying |
| Containers | Docker Compose | Zero-friction local governance stack |

Technical architecture explains how HARI is built. But technical architecture alone does not explain why people inside an organization would trust it, adopt it, or accept its authority during high-stakes decisions. That requires a second layer.

---

## Social Architecture: How Humans, Agents, and Institutions Stay Aligned

Every serious infrastructure system has an implicit social architecture: who is allowed to decide, who is expected to understand, who carries the consequences, who reviews what happened afterward, and who is trusted to intervene when things go wrong. Most AI products leave that architecture informal. HARI makes it explicit.

If the system architecture answers *how information moves*, the social architecture answers *how legitimacy moves*. It defines how agent perception becomes human judgment, how human judgment becomes organizational action, and how organizational action remains reviewable by auditors, regulators, customers, and future teammates.

```mermaid
flowchart LR
  AG["Agent\nObserves, reasons, proposes"] --> OP["Operator\nBuilds situational understanding"]
  OP --> AP["Approver\nAuthorizes governed action"]
  AP --> ORG["Organization\nActs and accepts consequences"]
  ORG --> AU["Auditor / Compliance / Leadership\nReviews why the decision was made"]
  AU --> LEARN["Institutional Learning\nPolicy changes, new preconditions, updated authority rules"]
  LEARN --> AG

  OP -->|"asks better question"| AG
  AP -->|"escalation + justification"| AU
  ORG -->|"public accountability"| EXT["Customers / Regulators / Society"]
```

This matters because the human-agent problem is not only a UI problem or a model-quality problem. It is also an organizational design problem. In a hospital, a doctor may approve but a compliance office may later review. In a bank, a trader may request but a risk officer may authorize. In critical infrastructure, an operator may intervene while a regulator later investigates. HARI is designed to work inside those social structures rather than pretending they do not exist.

HARI's social architecture has five recurring roles:

| Role | Responsibility | What HARI gives them |
|---|---|---|
| **Agent** | Produces structured perception and recommendations | Validation boundaries, uncertainty disclosure, governed output contract |
| **Operator** | Understands the live situation | Question-anchored view, temporal validity, evidence surface |
| **Approver** | Decides whether action is authorized | Authority mode controls, blast radius, preconditions, deliberation timer |
| **Reviewer** | Examines whether the decision was legitimate | Immutable DecisionRecord, rationale, timestamps, escalation trail |
| **Institution** | Learns and updates policy | Audit history, conformance model, reusable governance templates |

This is the piece many agent products are missing. They imagine a single heroic human supervising a single powerful model. Real organizations do not work that way. Real organizations are layered, political, regulated, asynchronous, and accountable across time. HARI is substantial because it is built for that reality.

Another way to say it: HARI is not merely a runtime for rendering machine output. It is a runtime for coordinating **shared belief** under uncertainty. The operator, approver, auditor, and institution do not need to agree on everything. They do need a common artifact that records what the agent knew, what the human saw, what was uncertain, what was authorized, and why. That common artifact is the Perception Contract plus the DecisionRecord.

---

## The Four Authority Modes: Cognition, Not Hierarchy

This is where HARI departs most sharply from conventional access control.

Authority in HARI is **cognitive**, not hierarchical. The four modes do not correspond to org chart levels. They correspond to different *cognitive postures* a human adopts depending on what they need to accomplish:

```mermaid
graph TD
    OB["OBSERVE\nRead-only perception\nSees evidence only — no recommendations\nNo action capability"]
    IN["INTERVENE\nModify parameters and constraints\nCan adjust, tune, and approve low-risk actions"]
    AP["APPROVE\nAuthorize agent-proposed actions\nFull recommendations visible\nAll reversible actions unlocked"]
    OV["OVERRIDE\nEmergency control\nEverything including irreversible actions\nRequires justification — Maximum audit pressure"]
    OB -->|"escalate + justification"| IN
    IN -->|"escalate + justification"| AP
    AP -->|"escalate + justification"| OV
    style OB fill:#2e7d32,color:#fff
    style IN fill:#1565c0,color:#fff
    style AP fill:#e65100,color:#fff
    style OV fill:#b71c1c,color:#fff
```

A CTO reading a system status in OBSERVE mode sees exactly the same view as a junior engineer in OBSERVE mode. Same data. The difference is not what they see — it is what they can authorize. Escalation from one mode to another is always *explicit*, requires a written justification, and is time-limited. The audit trail records the exact transition.

This means HARI's authority model scales from a solo developer with full override access to a regulated enterprise where a single Override action requires a human approval chain with delegation tracking and an expiry countdown.

Consider what a real escalation looks like in practice:
- **The Situation:** An on-call engineer receives a perception contract at INTERVENE mode and reads the evidence.
- **The Block:** The recommended action (restarting a primary shard) is irreversible under current load conditions, so the system marks it as requiring APPROVE authority. The engineer cannot simply click it.
- **The Escalation:** The engineer opens the escalation dialog, writes a two-sentence justification referencing the PagerDuty incident ID, and escalates their mode.
- **The Audit:** The system records the previous mode (INTERVENE), the new mode (APPROVE), the justification text, a timestamp, and the human identifier.
- **The Deliberation:** Only now does the action become approvable. A deliberation timer starts. The engineer reviews the data for two more minutes.
- **The Action:** The engineer approves the action. The database cascade stops.

No shortcut. No rubber stamp. A governed decision.

---

## The Seven Governance Properties: What Every HARI View Must Guarantee

Every view that HARI renders must satisfy all seven properties simultaneously. Not five. Not six. All seven.

### 1. It Answers a Question
`originatingQuestion` is mandatory. No generic labels. No "status." No "dashboard." A real question that a human would plausibly ask. Minimum 10 characters. The schema enforces this.

### 2. It Expires
`expiresAt` (ISO 8601 timestamp) or `invalidationCondition` (event-driven string) is mandatory. Stale views are visually degraded. Expired views block action approval entirely.

### 3. Evidence and Recommendations Are Separated
What was *observed* and what was *suggested* are in different schema fields, rendered in different visual zones, and never merged. An agent that says "the servers are failing, therefore you should failover" must present the observation and the recommendation as distinct artifacts that a human can accept independently.

### 4. Uncertainty Is Never Hidden
Confidence (0–1) is color-coded: green (≥ 0.8), amber (0.5–0.8), red (< 0.5). Unknowns and assumptions are always surfaced in the UI. There is no way to render a HARI view without surfacing what the agent doesn't know.

### 5. Every Action Is a Governed Request
There are no buttons in HARI. Every proposed action is an `AuthorityRequest` — a formal object declaring: who must approve, what the impact scope is, whether it is reversible, what preconditions must hold, and what happens if not approved within the time window.

### 6. Every Decision Creates a Record
`DecisionRecord` is auto-generated for every human choice: approve, reject, modify, escalate, defer. It is linked to the situation ID, question ID, authority mode, deliberation time, and the human identifier. It is immutable.

### 7. Collaborative Decisions Are Synchronized
When multiple humans are authorizing the same action — a common pattern in regulated environments where dual approval is required — HARI's WebSocket-based collaboration layer provides real-time decision locking, conflict detection, authority synchronization, and escalation notifications. If one approver modifies the action parameters, every other active session is notified immediately. If two observers attempt to escalate to Override simultaneously, the system detects the conflict and requires coordination. You cannot accidentally approve an action that a colleague already rejected, because the second reviewer sees the updated decision state in real time.

---

## The Eight Anti-Patterns HARI Was Designed to Prevent

These patterns are not hypothetical. They are how most AI interfaces work today. HARI's dev-time `checkPerceptionMisuse()` function detects seven of them at runtime and emits structured warnings before they reach production.

```mermaid
mindmap
  root((HARI Anti-Patterns))
    The Dashboard
      No expiry set
      Becomes ignored noise
    LLM-Designed UI
      Model controls rendering
      TrustSurface bypassed
      Uncertainty suppressed
    Skipping Uncertainty
      Fabricated high confidence
      Bad decisions look certain
    Auto-Approval Flows
      Audit shows approved
      No human ever decided
    No Question Anchor
      Data without context
      No basis for judgment
    Long-Lived Views
      Valid for weeks
      Humans stop trusting
    Hiding Governed Actions
      Observe-mode users blind
      Incomplete situational awareness
    HARI as Component Library
      TrustSurface stripped
      Audit trail removed
```

Anti-pattern #4 is the darkest one. **Auto-Approval Flows.** The audit trail shows human approval. But no human ever made a decision. This satisfies a checkbox. It does not satisfy governance. HARI makes it structurally impossible: every decision requires a deliberation-time measurement, a human identifier, and an authority-mode record. An automated approval would fail schema validation.

Anti-pattern #8 is the subtlest one. A team discovers HARI's `FormRenderer` or `TimelineRenderer` and decides to use them as standalone visualization components, outside the governance context. The views look professional. The governance layer — the TrustSurface, the QuestionIntentBar, the DecisionRecord generation — is silently absent. The humans interacting with those views think they are in a governed system. They are not. This is the HARI equivalent of a fire exit door with the alarm disabled: it looks like safety infrastructure and provides none.

---

## The Intent Compiler: Agent-Driven Dynamic UI and Extensibility

HARI completely abandons hardcoded dashboards in favor of **Agent-Driven Dynamic UI**. The system uses a generative UI approach powered by the Intent Compiler. 

When the compiler receives a validated `SituationalView` (or its base `IntentPayload`), it maps the agent's data to a component registry. The selection is automatic and deterministic — the agent declares the semantic meaning of the data (e.g., a `spatial_map` vs. a `diagnostic_timeline`), and the compiler generates the UI on the fly. 

Crucially, **HARI is extensible via the Component Registry**. Developers can register their own custom React components (e.g., a proprietary `NetworkTopologyChart`). Once registered, an agent can dynamically spin up that custom domain component exactly when it's needed. The human never sees the schema. They see the right visualization, injected at runtime, governed and time-bounded.

```mermaid
mindmap
  root((Intent Types))
    Analytical
      comparison
      diagnostic_overview
      sensor_overview
      snapshot
    Content
      document
      chat
      form
    Temporal
      timeline
      calendar
    Workflow
      workflow
      kanban
      action
    Spatial
      map
      diagram
      tree
    Collaborative
      presence
    Meta
      ambiguity
      explainability
      question-intent
```

Every one of these renderers is wrapped in the same governance layer: TrustSurface, QuestionIntentBar, uncertainty indicators, temporal validity, and authority-gated action panels. The renderer changes. The governance doesn't.

---

## The Governance Marketplace: Pre-built Safety for Common Scenarios

Not every team needs to define governance rules from scratch. HARI ships a **Marketplace** of over 30 precondition templates and authority hierarchy presets that cover the most common high-stakes scenarios.

Precondition templates define the conditions that must hold before a governed action can be authorized: *"Health check returning 200 for 60+ seconds"*, *"No other active deployments in the environment"*, *"The action target has a recent backup completed within 4 hours."* These are not soft suggestions — they are runtime-enforced gates that block the GovernedActionPanel from surfacing an action if the preconditions do not hold.

Authority hierarchy presets define which modes are allowed for which action types in different operational contexts:

| Preset | Use Case | Override Restriction |
|---|---|---|
| **HARI Standard** | General-purpose deployments | Requires written justification |
| **SRE** | Incident response | Override requires incident ID reference |
| **Finance** | Trade authorization | Override requires dual-approval chain |
| **Security** | Emergency response | Override auto-escalates to CISO notification |
| **Hotfix** | Production bug fix | Override permitted only during declared incident window |

These presets can be composed and extended. A regulated fintech team running HARI Finance preset automatically inherits dual-approval requirements for any action marked as high-impact — without writing a line of governance code.

---

## Temporal Intelligence and "What-If" Overlays

HARI introduces **Temporal Lenses** — a concept that does not exist in any conventional UI framework.

Every view can be explored across three temporal dimensions:

- **Before (Past):** What did the system look like before this event? What was the baseline that makes this deviation significant?
- **Now (Present):** What is the agent's current assessment with what confidence and what unknowns?
- **After (Future):** What will happen if each proposed action is taken, with what probability and what assumptions?

```mermaid
timeline
    title Timeline of a Governed Decision
    T minus 20min : Agent detects cascading anomaly : Simulates 14 recovery paths : Ranks by blast radius
    T-0 Question surfaced : Human receives Perception Contract : Confidence 0.73 : 7-minute expiry : 3 unknowns surfaced
    T plus 4min : Human escalates to APPROVE mode : Justification recorded in audit trail
    T plus 6min 14s : Recovery Path A approved : Deliberation time 2 minutes 14 seconds
    T plus 8min : DecisionRecord created as immutable : Cascade stopped
```

The `TemporalProjectionPanel` shows what-if scenarios with confidence intervals. If you approve Failover Action A, here is the projected recovery curve (confidence: 0.81, assumes no concurrent migrations). If you approve Action B, here is the projected impact (confidence: 0.65, three unknowns listed). The human chooses with full information about what they do not know.

Beyond static projections, HARI natively supports **Interactive Hypothetical Overlays**. Using the `queryWhatIf` function, an operator can ask the agent, *"What if I scale up the replica right now?"* The system dynamically generates a new, hypothetical `SituationalView` and visually overlays it onto the current state. The human can directly compare the projected future state—along with its distinct confidence score and risk profile—before ever authorizing the action.

---

## The Conformance Ladder: Building Trust at Scale

HARI defines three conformance levels, allowing teams to adopt governance progressively without requiring a full rewrite. Each level builds on the previous; none of the requirements at any level are optional.

```mermaid
graph BT
    A["HARI-compatible\nAll MUST requirements satisfied\n• originatingQuestion required\n• temporal invalidation required\n• evidence and recommendations separated\n• uncertainty always surfaced\n• TrustSurface rendered\n• DecisionRecord created\n• Expired views block approvals"]
    B["HARI-compliant\nAll MUST + SHOULD requirements\n+ Deliberation time recorded\n+ Confidence color-coded per threshold\n+ ApprovalChain for multi-level decisions"]
    C["HARI-certified\nHARI-compliant + passes conformance test suite\n45 refusal tests · 1,502 total assertions\nZero regressions permitted"]
    A --> B
    B --> C
    style A fill:#2e7d32,color:#fff
    style B fill:#1565c0,color:#fff
    style C fill:#6a1b9a,color:#fff
```

This ladder matters for regulated industries. A HARI-certified integration does not just claim good governance — it proves it with reproducible tests.

---

## Why This Will Reshape How We Live and Work

We are entering a decade in which autonomous agents will not be assistants. They will be actors. They will make hiring recommendations, adjust drug dosages, reroute supply chains, set interest rates, and manage critical infrastructure — with or without humans who genuinely understand what they are doing.

The question is not whether agents will have this power. They already do. The question is whether humans will exercise *real* authority over them, or rubber-stamp authority that looks real in the audit trail.

### The Coming Decade of Agent Authority

By the time self-driving vehicles are commonplace on every road, we will have already normalized the idea that algorithms make split-second decisions on our behalf. But the ethical frameworks for *when a human must be in the loop* — and *how* they must be presented with what the algorithm knows — will be written now. HARI is a proposal for how to write those frameworks.

```mermaid
timeline
    title The Decade of Agent Authority
    2026 : AI assistant suggests actions : Minimal governance in place : HARI addresses current state
    2028 to 2029 : AI co-pilot executes low-stakes actions autonomously : Governance urgently needed : HARI deployment becomes critical
    2030 to 2035 : AI co-actor executes high-stakes decisions with authority gates : Cannot function without HARI-class governance
```

### The Sectors That Cannot Wait

**Healthcare:** Autonomous diagnostic agents will recommend dosages, flag drug interactions, and suggest triage priorities. Without a Perception Contract, a doctor approves a recommendation *without seeing the confidence level* (0.62), the unknowns (patient's updated weight from last week), or the expiry (based on 48-hour-old lab results).

**Finance:** Algorithmic trading agents already execute billions in trades per second. Humans have nominal authority. Real authority — deliberate, evidence-based, uncertainty-aware, recorded — requires exactly what HARI provides.

**Critical Infrastructure:** Power grids, water treatment, air traffic — these systems are increasingly managed by agents. A grid operator who "approves" a load redistribution by clicking OK on a persistent dashboard is not exercising authority. They are performing a ritual. HARI replaces ritual with decision.

**Military and Emergency Response:** When authority is highest-stakes and cognitive bandwidth is lowest (2:47 AM, active incident), the human needs a Perception Contract, not a dashboard. The blast radius of the wrong decision is not a feature request.

---

## The HARI Doctrine: Eight Principles for the Agent Era

The project's design philosophy is formalized in eight principles that represent a complete break from conventional UI/UX thinking:

| # | Principle | What It Means |
|---|---|---|
| 1 | Perception over presentation | Views are answers, not screens |
| 2 | Questions drive views | When the question is resolved, the view disappears |
| 3 | Trust through transparency | Confidence, unknowns, assumptions always shown |
| 4 | Actions are governed decisions | No buttons; only AuthorityRequests with preconditions |
| 5 | Authority is cognitive, not hierarchical | 4 modes tied to human cognitive state, not org chart |
| 6 | Time is always visible | Past / Present / Future temporal lenses |
| 7 | Dynamic over fixed | Views generated per question + agent state + authority + time |
| 8 | Speed is irrelevant; trust is everything | Deliberate slowing of high-stakes decisions is a feature |

Principle 8 is the most counterintuitive and the most important. Every other interface framework is optimized for speed: reduce clicks, reduce load time, reduce friction. HARI deliberately introduces friction at high-stakes moments. The deliberation timer — visible in every ApprovalWorkflowPanel — is not a UX concession. It is a governance feature. A decision made in 400 milliseconds is not a governed decision. It is a button click.

The HARI Doctrine represents a philosophical break from thirty years of UI/UX convention. Conventional UX asks: *how do we minimize effort for the user?* The HARI Doctrine asks: *how do we ensure the user is genuinely present for this decision?* These are opposite questions. Conventional UX optimizes for the frictionless transaction. HARI optimizes for the authentic judgment. In a world of autonomous agents, authentic judgment is the only thing that makes human authority real rather than ceremonial.

---

## The 2:47 AM Scenario, Completed

You remember where we started. Let's finish it.

The on-call engineer's phone lights up. HARI opens. There is no dashboard. There is only a question: *"Is the EU-WEST-2 database cluster in an unrecoverable state?"*

Here is exactly how the interaction unfolds:
- **The Perception:** The answer occupies the screen with a confidence score of 0.73 (amber). There are seven minutes before this view expires. Three "unknowns" are explicitly surfaced.
- **The Options:** Two recovery paths are presented as AuthorityRequests. Each shows its potential blast radius and reversibility.
- **The Escalation:** The engineer elevates their access from INTERVENE to APPROVE mode, providing the justification: *"Active incident, authorized by PagerDuty #4521"*.
- **The Deliberation:** The engineer reads the 68 words of evidence while the deliberation timer runs.
- **The Decision:** They approve Recovery Path A. The cascade stops at minute 4.

The system then generates an immutable Decision Record capturing the situation ID, the question ID, the authority escalation, the exact deliberation time (2 minutes 14 seconds), the chosen recommendation, and the human identifier.

By 8 AM, the VP of Engineering isn't reading through a wall of messy log files. They are reading a structured narrative: what the agent knew, what it did not know, what it recommended, what the engineer decided, how long they paused to think, and the outcome. Every unknown from 2:47 AM is cross-referenced with what was later confirmed.

This is not a feature. This is a new category of software.

---

## By the Numbers: The HARI v1.0.0 Release

```
Total TypeScript lines          ~150,000
@hari/core                        5,710 lines
@hari/ui                         19,430 lines
@hari/demo                       10,547 lines
@hari/dev-services                2,863 lines

Intent schema types                    20
Governance schemas                      9
UI renderers                           18
Governance-specific components         15
React hooks                             6
Demo scenarios                         24
Marketplace precondition templates    30+
Test suites                        47 files
Total test assertions               1,502
Conformance refusal tests              45
Reference LLM integrations              3
  (OpenAI, Ollama/local, multi-agent)
```

---

## Compared to Everything Else

| Tool | What It Does | HARI Gap |
|---|---|---|
| **MUI / Ant Design** | UI components | No governance semantics at all |
| **Grafana / Retool** | Dashboards | HARI explicitly *forbids* these patterns |
| **Vercel AI SDK** | LLM streaming UI | No authority model, no Perception Contracts |
| **LangSmith** | LLM observability | Post-hoc debugging, not real-time governance |
| **Guardrails AI** | Output validation | Validates text; HARI validates structured perception schemas for governed rendering |
| **AutoGen / CrewAI** | Agent orchestration | No human oversight layer at all |

The deepest differentiator: **HARI treats every LLM output as untrusted input.**

Every other AI interface in production today trusts whatever the model returns and renders it. HARI requires schema validation before render. Invalid output in production means "Insufficient Information" — never a hallucinated chart, never a suppressed confidence score, never a fabricated recommendation.

---

## Getting Started: Two Commands to a Governed Agent Interface

```bash
# Install
git clone https://github.com/your-org/hari && cd hari
pnpm install

# Run the full governance stack
docker-compose up -d          # SSE, WebSocket, MCP, audit backend
pnpm --filter @hari/demo dev  # Interactive demo with 24 scenarios
```

The demo includes four governance-specific scenarios that run end-to-end through:
- Incident response with authority escalation
- Production deployment approval workflow
- Finance trade authorization with multi-level chain
- Security emergency with Override-mode audit pressure

Each scenario generates real DecisionRecords queryable from the SQLite audit backend.

Because HARI's transport layer is decoupled via Agent Bridges (`WebSocketAgentBridge`, `SSEAgentBridge`), you can connect it to any backend orchestrator. It even includes native support for the **Model Context Protocol (MCP)**, allowing your agents to stream governed views directly from standard tools.

For LLM integration, HARI provides three reference implementations — OpenAI GPT-4o, Ollama (air-gapped/local), and multi-agent orchestration — each with a complete `SituationalView` schema prompt and Zod validation pipeline.

---

## The Vision, Restated

The question that defines the next decade of software is not "how do we make AI agents more powerful?"

They are already powerful enough to outpace human comprehension on most tasks.

The question is: **how do we keep humans genuinely in the loop when the loop runs faster than humans can think?**

HARI's answer is to slow down the connection point. Not the agent. The *translation* between what the agent knows and what the human perceives and decides. To formalize that translation as a Perception Contract. To make uncertainty non-hideable. To make authority explicit. To make every decision a record.

This is not user experience design. This is **governance infrastructure** for the agent era.

It is also social infrastructure. If agents become part of daily life, then homes, hospitals, transport systems, banks, schools, and governments will all need a way to answer the same question: *who was informed enough to decide, and on what basis did they decide?* HARI is a concrete answer to that question. It provides not only the system architecture for human-agent interaction, but the social architecture for legitimate authority.

The agents are coming. HARI is how humans stay in authority.

---

## Publishing Notes

If you publish this on Medium, the framing should emphasize both the technical and social layers. HARI is easier to dismiss if it is described only as a developer framework. It becomes much more compelling when presented as a new category of infrastructure spanning interface design, institutional trust, and AI governance.

**Recommended tag set for Medium:**

- `Artificial Intelligence`
- `AI Agents`
- `System Design`
- `Governance`
- `Future`

**Alternative tag set for a more technical audience:**

- `Software Architecture`
- `Distributed Systems`
- `Human Computer Interaction`
- `Developer Tools`
- `AI Safety`

**Core framing sentence to reuse in the Medium intro, social card, or publication description:**

HARI is both a system architecture and a social architecture for the age of autonomous agents: it structures what the machine can say, what the human can see, what the organization can authorize, and what history can later verify.

---

## Resources

- **[GitHub Repository](https://github.com/your-org/hari)** — full source, examples, conformance tests
- **[Perception Contract Specification](docs/PERCEPTION-CONTRACT.md)** — normative spec, RFC 2119
- **[HARI Doctrine](HARI_DOCTRINE.md)** — the eight design principles
- **[HARI With LLMs](HARI-WITH-LLMS.md)** — LLM integration guide
- **[Anti-Patterns Reference](ANTI-PATTERNS.md)** — the eight failure modes
- **[Conformance Specification](CONFORMANCE.md)** — what HARI-certified means
- **[Getting Started Guide](GETTING_STARTED.md)** — 15-minute hands-on onboarding

---

*HARI v1.0.0 · Architecture locked · Feature freeze through June 2026 · TypeScript · Apache 2.0*

*Written March 2026 · If you are reading this in 2028, the governance infrastructure either caught up with the agents, or it didn't. This was the proposal.*

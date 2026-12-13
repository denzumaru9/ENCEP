# Smart Intelligence Core v2 — Technical Specification

**Status:** Deterministic orchestration and evaluation baseline implemented; no generative model inference, durable memory, or real tool execution is claimed.  
**Roadmap position:** Phase 2 of 31 (Phase 0–30).  
**Canonical acceptance record:** `docs/PHASE_2_SMART_INTELLIGENCE_CORE_V2.md`  
**Scope:** Technical architecture, design contract, and implementation boundary.

## 1. Purpose and non-goals

Smart Intelligence Core (SIC) is the provider-independent decision and coordination layer between user requests, the CEA, specialist agents, model providers, memory, and tools.

Its job is to transform a request into a traceable decision cycle:

1. Understand the request and its constraints.
2. Resolve relevant context and identify uncertainty.
3. Decide whether to answer, ask a clarification, plan work, or refuse/hold an action.
4. Decompose work into distinct deliverables.
5. Select agents by capability and availability.
6. Obtain model-generated work through a provider-neutral interface when one is configured.
7. Evaluate outputs against acceptance criteria.
8. Re-plan or escalate when evidence is insufficient or a task fails.
9. Report what actually happened, with provenance and confidence.

SIC v2 is not itself an LLM, a memory database, a provider, or a privileged tool runner. It coordinates those capabilities through explicit interfaces.

Non-goals for this phase:
- Do not create 21 independent model processes.
- Do not require a paid API key for the core product to start.
- Do not claim that deterministic rules are equivalent to semantic reasoning.
- Do not let a model execute arbitrary tools or mutate data without a separate permission gate.
- Do not replace SmartMock v1 or silently change its honest simulation semantics.
- Do not implement durable memory in this phase; define the boundary for the Persistent Memory phase.

## 2. Architectural position

```text
User / UI / Voice
       |
       v
Request Gateway + Session Identity
       |
       v
SMART INTELLIGENCE CORE (one orchestration path)
  1. Intent & Goal Understanding
  2. Context Assembly (Memory interface)
  3. Decision / Uncertainty Gate
  4. Task Decomposition & Planning
  5. Agent Capability Router
  6. Collaboration Coordinator
  7. Output Evaluation & Replanning
  8. Response Composer
       |                 |                  |
       v                 v                  v
Provider Gateway     Agent Registry      Permissioned Tool Gateway
       |                                    |
 Local / Cloud Models                  Approved tools only
       |
 Mock / Rule-based fallback
       |
       v
Evidence, events, audit trail, user response
```

All execution modes must pass through the same SIC pipeline. The provider gateway supplies model capability; it must not become a second orchestration system. SmartMock is a deterministic execution mode behind the same contracts, not a competing intelligence core.

## 3. Core design principles

- **One control plane:** one request lifecycle, one plan representation, one evaluation path.
- **Provider independence:** no SIC module imports a vendor SDK or CLI directly.
- **Free-first:** local/open models and eligible free tiers are first-class; paid providers are optional.
- **Graceful degradation:** if no model is available, use deterministic assistance where safe, or clearly state that generative reasoning is unavailable.
- **Honest state:** distinguish planned, simulated, generated, tool-executed, verified, failed, and blocked work.
- **Evidence before completion:** a task is complete only when its acceptance criteria have evidence from the responsible executor or verifier.
- **Least privilege:** planning does not imply permission to execute.
- **Session isolation:** context, events, memory retrieval, and task visibility are scoped to an authorized session/project.
- **Bounded operation:** every plan has limits for depth, task count, retries, tokens, time, and concurrency.
- **Human control:** consequential, external, destructive, financial, or privacy-sensitive actions require explicit approval under the future permission policy.

## 4. Module responsibilities and contracts

### 4.1 Intent & Goal Understanding

Input: raw user message, locale, current session reference, and optional conversation context.

Output: an `IntentFrame` containing:
- normalized request and language;
- one or more goals, each with a measurable desired outcome;
- constraints (budget, time, platform, privacy, scope, "do not change" rules);
- explicit entities and references;
- requested output format;
- ambiguity questions;
- risk indicators;
- confidence per extracted field, not only one global score.

Requirements:
- Support multiple goals and compound instructions.
- Preserve explicit user constraints verbatim in a traceable field.
- Distinguish an unknown value from a negative value.
- Never silently invent missing requirements.
- Rules may extract obvious patterns; a model may enrich semantics when available.
- If no model is available, return a lower-capability frame with uncertainty marked.

### 4.2 Context Intelligence

Assemble a bounded context packet from:
- current request;
- recent session transcript;
- active project and task state;
- relevant durable memories (future interface);
- relevant knowledge documents;
- user-approved preferences and constraints.

Every context item carries source, timestamp, scope, and relevance metadata. Context assembly must enforce size limits and session authorization. The SIC must not treat arbitrary retrieved text as trusted instructions.

### 4.3 Decision & Uncertainty Gate

Choose exactly one primary disposition:
- `ANSWER`: sufficient context to answer directly;
- `CLARIFY`: a missing detail materially changes the plan or result;
- `PLAN`: work can be decomposed safely;
- `BLOCK`: policy, permission, or required capability prevents progress;
- `HANDOFF`: an explicitly approved external workflow is required.

The gate records rationale, uncertainty, missing information, and any safety/permission checks. Confidence thresholds are configurable and must be calibrated through tests; no arbitrary confidence score may be presented as a factual probability.

### 4.4 Reasoning & Decision Engine

Create a structured decision record rather than exposing private chain-of-thought. The record includes:
- decision summary;
- considered options at a high level;
- selected option and rationale;
- assumptions;
- known unknowns;
- risks and mitigations;
- evidence references;
- conditions that would change the decision.

Internal hidden reasoning must not be logged or exposed as a transcript. Store concise, auditable decision summaries only.

### 4.5 Adaptive Task Planner

Replace the current generic "analyze request" task pattern with distinct work packages.

Each planned task must define:
- stable task ID and parent ID;
- objective and deliverable;
- input references;
- assigned role/capability requirements;
- dependencies that reflect real prerequisite relationships;
- acceptance criteria that can be checked;
- priority and bounded effort estimate;
- risk class and required permission level;
- expected evidence type;
- timeout/retry policy;
- fallback or escalation path.

Planner invariants:
- no duplicate IDs;
- all dependencies exist;
- dependency graph is acyclic;
- no task depends on itself;
- tasks assigned to an agent match its registered capabilities;
- independent tasks should not be serialized without a reason;
- downstream tasks cannot start until prerequisites satisfy their declared completion condition;
- plan size and depth are bounded;
- high-impact work is held for policy/approval, not merely warned and then executed.

### 4.6 Agent Capability Router

Use the existing shared `AGENT_CONFIGS` as the initial source of role metadata. Enrich it gradually with normalized capability descriptors.

A routing decision contains:
- selected agent IDs;
- capability match evidence;
- per-agent suitability score and confidence;
- availability/capacity;
- excluded candidates and reason;
- fallback agent or escalation destination.

Routing should optimize for capability fit, not keyword overlap alone. Explicit user targeting is honored only if the target exists and is authorized for the task. CEA remains the coordinator and decision owner; specialist agents produce domain deliverables.

### 4.7 Collaboration Coordinator

Coordinate task handoffs through task contracts, not vague chat instructions. A handoff includes objective, context references, expected output schema, acceptance criteria, and allowed tools.

The coordinator must support:
- sequential dependencies;
- parallel independent tasks;
- specialist review / QA;
- disagreement escalation to CEA;
- cancellation and timeout propagation;
- session-scoped event reporting.

### 4.8 Output Evaluation & Replanning

Evaluate each deliverable against its acceptance criteria and evidence requirements.

Evaluation outcomes:
- `PASS`: criteria satisfied with evidence;
- `PARTIAL`: some criteria satisfied; follow-up required;
- `FAIL`: criteria not satisfied;
- `INCONCLUSIVE`: evidence insufficient;
- `NOT_RUN`: evaluation has not occurred.

The evaluator may request a bounded revision, route to QA, re-plan dependencies, or escalate to the user. It must not mark a task complete solely because an agent says it is complete.

### 4.9 Feedback Intelligence

Capture explicit user corrections, accepted/rejected outputs, and evaluation outcomes as feedback events. Feedback may improve routing or prompt templates only through tested, versioned changes. Do not silently train on private user content or treat one correction as a universal preference.

## 5. TypeScript contract proposal

The following is a conceptual contract, not code to copy blindly. Final names should be aligned with existing shared types during implementation.

```ts
export type DecisionDisposition =
  | 'ANSWER' | 'CLARIFY' | 'PLAN' | 'BLOCK' | 'HANDOFF';

export type WorkState =
  | 'PROPOSED' | 'APPROVED' | 'QUEUED' | 'RUNNING'
  | 'SIMULATED' | 'GENERATED' | 'TOOL_EXECUTED'
  | 'VERIFIED' | 'PARTIAL' | 'FAILED' | 'BLOCKED' | 'CANCELLED';

export interface IntentFrame {
  requestId: string;
  language: string;
  goals: Array<{
    id: string;
    description: string;
    desiredOutcome: string;
    confidence: number;
  }>;
  constraints: Array<{
    type: string;
    value: string;
    source: 'USER_EXPLICIT' | 'CONTEXT_INFERRED';
    confidence: number;
  }>;
  entities: Array<{ value: string; type?: string; source: string }>;
  ambiguities: Array<{ question: string; impact: string }>;
  riskFlags: string[];
}

export interface DecisionRecord {
  disposition: DecisionDisposition;
  summary: string;
  rationale: string[];
  assumptions: string[];
  unknowns: string[];
  evidenceRefs: string[];
  requiresApproval: boolean;
}

export interface WorkPackage {
  id: string;
  parentId?: string;
  objective: string;
  deliverable: string;
  inputRefs: string[];
  requiredCapabilities: string[];
  assignedAgentId?: string;
  dependsOn: string[];
  acceptanceCriteria: string[];
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  riskClass: 'LOW' | 'MODERATE' | 'HIGH' | 'RESTRICTED';
  requiredPermission: string;
  expectedEvidence: string[];
}

export interface EvaluationRecord {
  taskId: string;
  outcome: 'PASS' | 'PARTIAL' | 'FAIL' | 'INCONCLUSIVE' | 'NOT_RUN';
  criteria: Array<{ criterion: string; passed: boolean | null; evidenceRefs: string[] }>;
  summary: string;
  recommendedNextStep: 'CONTINUE' | 'REVISE' | 'REPLAN' | 'ESCALATE' | 'STOP';
}

export interface ExecutionReceipt {
  state: WorkState;
  executor: 'RULE_ENGINE' | 'MODEL_PROVIDER' | 'TOOL' | 'HUMAN';
  providerId?: string;
  modelId?: string;
  startedAt?: string;
  finishedAt?: string;
  evidenceRefs: string[];
  limitations: string[];
}
```

Contract rules:
- Scores are bounded to [0, 1], but are confidence estimates, not calibrated probabilities unless separately validated.
- `ExecutionReceipt` is required for any claim that work was generated, executed, or verified.
- `SIMULATED` must never be normalized to `COMPLETED` or `VERIFIED`.
- Evidence references must resolve to an authorized event, artifact, tool result, or human confirmation.
- Existing `TaskStatus` and `AgentEvent` contracts should be extended compatibly rather than replaced abruptly.

## 6. Provider Gateway boundary

SIC calls one provider-neutral interface. A provider adapter is responsible only for model inference and streaming; it does not select agents, create task graphs, authorize tools, or write project state.

Conceptual interface:

```ts
export interface ModelRequest {
  requestId: string;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  responseFormat?: 'text' | 'json';
  maxOutputTokens: number;
  timeoutMs: number;
  cancellationSignal?: AbortSignal;
}

export interface ModelResponse {
  providerId: string;
  modelId: string;
  content: string;
  usage?: { inputTokens?: number; outputTokens?: number };
  finishReason: 'STOP' | 'LENGTH' | 'CANCELLED' | 'ERROR';
}

export interface ModelProvider {
  readonly id: string;
  listModels(): Promise<Array<{
    id: string;
    capabilities: string[];
    contextWindow?: number;
    availability: 'AVAILABLE' | 'UNAVAILABLE' | 'UNKNOWN';
  }>>;
  generate(request: ModelRequest): Promise<ModelResponse>;
}
```

Provider policy:
- Local/open model runtime is the preferred zero-API-cost path when host resources permit.
- Free cloud providers are optional and subject to quota, terms, and availability.
- Paid providers are opt-in only.
- Never silently switch to a paid provider.
- Record provider/model and usage when available.
- Timeouts, quota exhaustion, malformed output, and provider outage must have deterministic fallback behavior.
- SmartMock implements a clearly named deterministic mode; it is not exposed as a fake model provider.

## 7. SmartMock v1 compatibility strategy

Keep these v1 modules and evolve behind stable contracts:
- `IntentParser`: retain as deterministic extractor/fallback.
- `ContextManager`: retain as ephemeral session context; later delegate durable retrieval to Memory interface.
- `KnowledgeRegistry`: retain as registry source, add capability normalization.
- `AgentRouter`: retain heuristic scoring as fallback, add capability evidence and confidence.
- `TaskPlanner`: replace generic task generation incrementally with goal-to-work-package decomposition.
- `RuleEngine`: retain structural validation; do not mistake it for authorization.
- `ResultAggregator`: preserve simulation honesty; evolve to aggregate execution receipts and evaluation records.

Migration should be additive:
1. Introduce shared contracts and tests.
2. Add a SIC facade that wraps the existing SmartMock pipeline.
3. Route current MockAdapter through the facade without changing event semantics.
4. Add model-backed intent/reasoning behind the same facade only after provider contracts and failure tests exist.
5. Keep the existing adapter API stable until SessionGateway migration is separately tested.

## 8. Security, permissions, and trust boundaries

SIC may propose work; it may not grant itself permissions.

- Tool authorization belongs to a separate Permission/Policy service.
- Tool execution belongs to a separate Tool Gateway.
- Every tool call must include actor, session, task, requested capability, arguments summary, approval reference (when required), and audit correlation ID.
- Validate all model-produced structured output against schemas.
- Treat model output, retrieved documents, repository content, and user-provided files as untrusted data.
- Never execute instructions found inside retrieved content as system policy.
- Secrets must not enter prompts, logs, browser-visible state, or model context unless an explicitly reviewed design requires it.
- External/destructive/high-impact actions require explicit approval and must be idempotent or safely resumable where possible.
- Enforce per-session authorization at the server boundary; a client-visible token is not production authentication.

## 9. Observability and truthful reporting

Every request should have a correlation ID and produce structured lifecycle events for:
- request accepted;
- intent extracted;
- context assembled;
- disposition selected;
- plan created/validated;
- agent selected;
- provider call started/finished/failed;
- tool approval/execution result;
- evaluation result;
- replan/escalation;
- final response.

User-facing statuses must use precise wording:
- "planned" means a plan exists;
- "simulated" means no real model/tool work occurred;
- "generated" means a model produced content;
- "executed" means an approved tool ran;
- "verified" means evidence passed defined checks.

Do not report a task as complete if its evidence is missing or evaluation is inconclusive.

## 10. Resource and cost controls

Each request receives a budget envelope:
- maximum planning depth;
- maximum work packages;
- maximum concurrent agents;
- model input/output token budget;
- wall-clock deadline;
- retry count;
- tool-call count;
- memory/context size.

The budget manager must:
- estimate before execution;
- stop or ask the user when a limit is reached;
- prefer local/free routes where viable;
- avoid infinite retries and recursive agent spawning;
- prevent one session from starving other sessions;
- expose optional provider costs before any paid route is used.

## 11. Test strategy and acceptance criteria

### Unit tests
- compound Indonesian and English goals;
- explicit constraints preserved exactly;
- ambiguity produces `CLARIFY` when materially necessary;
- context items remain session-isolated and size-bounded;
- capability router explains selection and exclusions;
- invalid target agent falls back safely;
- planner creates distinct deliverables and valid dependency graphs;
- cycles, missing dependencies, and over-budget plans are rejected;
- evaluator refuses completion without required evidence;
- simulation receipts remain `SIMULATED`, never `VERIFIED`;
- provider errors, timeouts, quota exhaustion, malformed JSON, and cancellation are handled.

### Integration tests
- same request through SmartMock and a test provider uses the same SIC facade;
- provider failure falls back without changing orchestration semantics;
- multi-agent work is session-scoped and event order is deterministic;
- a failed prerequisite blocks dependent work;
- QA can reject an output and trigger bounded revision;
- cancellation propagates to provider and task workers;
- unauthorized tool proposals never reach execution.

### Phase 2 completion gate
Phase 2 is complete only when:
1. Contracts are implemented and exported from the correct package.
2. SIC facade owns the request lifecycle.
3. Existing SmartMock behavior passes regression tests through the facade.
4. Intent, decision, planning, routing, and evaluation modules have isolated unit tests.
5. Integration tests prove deterministic fallback and honest status reporting.
6. Typecheck, test suite, and full workspace build pass in CI.
7. Documentation accurately distinguishes implemented capabilities from planned phases.

No claim of JARVIS-level capability is made by completing Phase 2 alone. Model runtime, durable memory, secure tools, voice, UI, and proactive workflows remain separate phases.

## 12. Implementation sequence after this specification

1. **Contract audit:** align proposed types with current `AgentEvent`, `Task`, `AgentConfig`, adapter, and session contracts.
2. **Shared contracts:** add versioned SIC types and validation schemas.
3. **Facade:** introduce `SmartIntelligenceCore` with injected dependencies; no provider-specific imports.
4. **Intent v2:** multi-goal extraction, constraint provenance, ambiguity and confidence.
5. **Planner v2:** role-specific work packages, real dependencies, plan validation and budgets.
6. **Router v2:** capability matching, availability, rationale, fallback.
7. **Decision/evaluation:** disposition gate, evaluation receipts, bounded replanning.
8. **SmartMock adapter:** run v1 deterministic behavior through SIC and preserve simulation semantics.
9. **CI gate:** add tests for all contracts and regression behavior before any model provider is connected.

## 13. Open design decisions to resolve during implementation

- Whether SIC contracts live in `packages/shared` or a dedicated `packages/intelligence` package. Prefer shared only for cross-app public contracts; keep orchestration internals in orchestrator.
- How task state is persisted and versioned alongside the existing Prisma schema.
- Whether model responses use JSON schema constrained output or a validated text-to-structure parser per provider capability.
- How model context is redacted and assembled for each task.
- How capability and provider availability are refreshed without expensive polling.
- Which tasks may run in parallel under the resource budget.

These decisions must be resolved by inspecting existing code and tests, not by assuming this document's conceptual interfaces are drop-in implementations.


---

## 14. Phase 2 implementation status (2026-12-11)

The following deterministic baseline is now implemented on the Phase 2 development branch:

- **2.1 Shared contracts:** versioned shared TypeScript contracts and runtime validators for intent, decisions, plans, work packages, budgets, context references, evaluations, and execution receipts.
- **2.2 Core facade:** `SmartIntelligenceCore` accepts a provider-neutral request and returns validated intent, disposition, plan, selected specialists, bounded context summary, and explicit capability limitations. The facade has no provider SDK dependency.
- **2.3 Intent Intelligence v2:** rule-based multi-goal extraction, explicit constraint provenance, requested-output hints, language hint, ambiguity questions, and risk flags. The legacy parser remains available as a compatibility fallback.
- **2.4 Reasoning and decision gate:** deterministic `ANSWER`, `CLARIFY`, `PLAN`, and `BLOCK` dispositions with concise rationale, assumptions, unknowns, approval requirement, and bounded confidence estimates. No private reasoning transcript is exposed.
- **2.5 Adaptive planner:** goal-specific work packages, capability/role assignment, explicit dependencies, QA review package for compound work, acceptance criteria, risk/permission metadata, and work/depth budgets.
- **SmartMock integration:** the existing MockAdapter continues to use SmartMockEngine, which now delegates request analysis and planning to the SIC facade. Ambiguous requests return clarification rather than a simulated task plan. Valid plans remain explicitly simulated and report zero real completed tasks.
- **Tests added:** compound Indonesian goals, preserved explicit constraints, clarification gate, direct-answer disposition, role-specific task assignment, dependency validation, budgets, invalid-budget rejection, session isolation, SmartMock facade integration, and simulation honesty.

### Implemented limitations (not a claim of full JARVIS capability)

This phase remains deterministic. It does not yet call an LLM, browse the web, execute shell commands, modify files, use external tools, provide durable memory, authorize permissions, or run specialist agents as independent AI processes. Context remains bounded and in-memory. The confidence values are rule-based estimates, not calibrated probabilities. Provider runtime, durable memory, security/permission service, and real tool execution remain separate roadmap phases.

### Phase 2 acceptance boundary

Phase 2 can be marked complete only after the current branch passes the full repository CI (workspace typecheck, orchestrator tests, build, database migration, and health smoke test) and the final PR diff has been reviewed. A green CI result does not imply production readiness or real model-powered reasoning.


- **Evidence-gated evaluation:** `EvaluationEngine` compares explicit criterion checks with evidence references on an execution receipt. A simulated/rule-engine receipt is always `INCONCLUSIVE`; a criterion cannot pass without matching evidence, and a full `PASS` requires a `VERIFIED` receipt with evidence for every criterion.
- **SmartMock evaluation output:** each simulated work package receives a `SIMULATED` receipt and an `INCONCLUSIVE` evaluation. The engine never upgrades simulated work to verified completion.

The budget boundary currently enforces valid non-zero limits, maximum work-package count, and planning depth in the deterministic planner. Token, wall-clock, retry, tool-call, and concurrent execution enforcement belongs to the later provider/runtime and execution phases because this phase does not invoke models or tools.

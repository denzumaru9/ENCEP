# Phase 1 — SmartMock Engine v1

**Roadmap position:** Phase 1 of 31 (Phase 0–30).  
**Status:** Deterministic simulation engine implemented; real AI inference and real task execution are explicitly out of scope.

## Goal

Provide a lightweight, local, deterministic workflow simulator so the dashboard and orchestration lifecycle can be developed without paid provider credentials or external side effects.

## Implemented pipeline

1. IntentParser normalizes requests and classifies broad domains, goals, and explicit constraints using deterministic rules.
2. ContextManager maintains bounded in-memory context per session with session isolation and LRU eviction.
3. KnowledgeRegistry builds a read-only specialist index from shared agent definitions.
4. AgentRouter ranks specialists using domain hints and profile keyword overlap; a valid explicit target takes precedence.
5. TaskPlanner creates a small dependency-aware plan with acceptance criteria.
6. RuleEngine validates task identifiers, assignments, dependency references, and cycles. High-impact requests are warned/held; SmartMock does not execute them.
7. ResultAggregator combines simulated task outcomes and preserves the distinction between simulated and completed work.

## Acceptance checklist

- [x] Deterministic request parsing and broad intent classification.
- [x] Bounded, session-isolated in-memory context.
- [x] Read-only specialist registry and deterministic routing.
- [x] Dependency-aware task planning and acceptance criteria.
- [x] Plan validation for identifiers, assignments, dependencies, and cycles.
- [x] Honest simulation semantics: task results are SIMULATED and completedTasks remains zero.
- [x] No provider credentials, external AI calls, shell, filesystem writes, browser automation, or external service calls are required.
- [x] Orchestrator unit tests cover Indonesian intent parsing, context isolation, specialist routing, plan validation, event emission, and simulation labeling.
- [ ] Durable memory; explicitly belongs to a later roadmap phase.
- [ ] Real model inference or real tool execution; not a Phase 1 deliverable.

## Exit boundary

Phase 1 delivers a deterministic simulator, not an AI model. Heuristic routing and classification can be wrong and must not be described as semantic reasoning. Context is in-memory and is lost on process restart.

## Source of detail

See `docs/SMARTMOCK_ENGINE.md` for the implementation pipeline and guarantees. Current workspace CI remains the acceptance gate for tests, typecheck, build, migration, and health.

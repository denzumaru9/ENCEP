# Phase 2 — Smart Intelligence Core v2

**Roadmap position:** Phase 2 of 31 (Phase 0–30).  
**Status:** Deterministic orchestration and evaluation baseline implemented; generative reasoning, durable memory, and real tool execution are not claimed.

## Goal

Establish one provider-neutral orchestration path for intent understanding, context assembly, uncertainty handling, task planning, specialist routing, evaluation, and truthful response composition. SmartMock remains a deterministic mode behind the shared contracts rather than a competing orchestration system.

## Implemented baseline

- Structured intent and goal understanding with explicit constraints and clarification signals.
- Bounded planning with task-count/depth limits and dependency validation.
- Deterministic capability/specialist routing using known shared definitions.
- Clarification and disposition handling for ambiguous or unsupported requests.
- Evidence-aware evaluation: simulated/rule-engine receipts remain INCONCLUSIVE; criteria cannot pass without matching evidence, and full PASS requires a verified receipt with evidence for every criterion.
- SmartMock integration through the SIC facade while preserving SIMULATED outcomes and zero real completed tasks.
- Tests for compound Indonesian goals, explicit constraints, clarification, direct-answer disposition, role-specific assignments, dependencies, budgets, invalid budgets, session isolation, and simulation honesty.

## Acceptance checklist

- [x] One shared orchestration facade is used by the Mock path.
- [x] Ambiguous requests can be held for clarification rather than silently planned.
- [x] Plans are bounded and dependency-validated.
- [x] Specialist routing uses known registry entries.
- [x] Simulated work cannot be upgraded to verified completion.
- [x] Evaluation requires matching evidence for a passing criterion.
- [x] Deterministic behavior and limits are covered by tests.
- [ ] LLM/provider-backed semantic reasoning; belongs to later provider infrastructure work.
- [ ] Durable persistent memory; belongs to the Persistent Memory phase.
- [ ] Real shell, filesystem, browser, or external tool execution; requires separate security and permission gates.
- [ ] Independent final design/security review.

## Exit boundary

The current implementation is a deterministic decision and planning baseline. Rule-based confidence is not a calibrated probability. Selecting a specialist does not mean that an independent AI specialist executed work. No model inference, durable memory, or real external tool execution is implied.

## Source of detail

See `docs/SMART_INTELLIGENCE_CORE_V2.md` for the technical architecture and implementation notes. This phase must preserve SmartMock's honest simulation semantics.

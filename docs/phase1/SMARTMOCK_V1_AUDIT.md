# Phase 1 — SmartMock Engine v1 audit

Date: 2026-12-15
Audit base: `main` at `89cf8e94d0db531833d7f6b6d04a2720ba8667d1`
Branch: `phase1/smartmock-v1-audit`
Status: source audit in progress; no Phase 1 acceptance claimed.

## Scope and evidence

This audit follows the official Phase 1 focus in `ROADMAP.txt`: inspect the existing SmartMock implementation, map contracts and call paths, compare Android adaptation, inventory tests and gaps, then implement only verified in-scope gaps.

Inspected:
- `apps/orchestrator/src/engine/smart-mock-engine.ts`
- `apps/orchestrator/src/engine/smart-mock-engine.test.ts`
- `apps/orchestrator/src/adapters/mock-adapter.ts`
- `apps/orchestrator/src/adapters/mock-adapter.test.ts`
- `apps/orchestrator/src/adapters/index.ts`
- `apps/orchestrator/src/services/session-gateway.ts`
- `apps/android/app/src/main/java/com/encep/app/SmartMockEngine.java`
- `apps/android/app/src/test/java/com/encep/app/SmartMockEngineTest.java`
- `apps/android/app/src/main/java/com/encep/app/MainActivity.java`

## Current implementation map

### Orchestrator
- `SmartMockEngine.selectSpecialists` performs deterministic keyword/hint routing against shared `AGENT_CONFIGS`, excludes CEA from specialist candidates, and applies a result limit.
- `SmartMockEngine.execute` emits simulated lifecycle, assistant, collaboration and mock tool events. It explicitly states that no external AI, real tool execution, or file modification occurs.
- `MockAdapter` creates in-memory sessions and serializes concurrent sends through a promise queue. It delegates each message to `SmartMockEngine.execute`.
- `createAdapter('mock')` selects `MockAdapter`; Claude mode is loaded separately.
- `SessionGateway` delegates session creation and messages to the selected adapter, while persistence and event publication are separate concerns.

### Android
- `SmartMockEngine.java` is a local adaptation with a hard-coded specialist catalog and a text-only `simulate` flow.
- `SmartMockEngineTest.java` covers routing, limits, uniqueness, deterministic selection and simulation disclaimer.
- The inspected `MainActivity.java` contains no direct reference to `SmartMockEngine`; end-user wiring from the main chat flow is therefore not established by this file. A full call-site search is still required before declaring Android integration absent.

## Existing tests observed

- Orchestrator SmartMock engine: routing hints, direct target, invalid/non-finite limits, explicit simulation disclaimer, event ordering/correlation, lifecycle boundaries, stable representative routing, UI/UX token handling, deterministic/empty input behavior.
- Mock adapter: session lifecycle, follow-up sends, concurrent-send serialization, and queue recovery after callback rejection.
- Android SmartMock: specialist routing, limit normalization, direct/unknown target behavior, uniqueness, explicit simulation disclaimer, stable representative vectors and deterministic routing.

These are source-level test inventory findings, not a claim that tests were rerun on this audit branch.

## Verified gaps and risks

1. **Cross-platform parity is not demonstrated.** Orchestrator routing derives specialists from shared `AGENT_CONFIGS`; Android keeps a separate hard-coded catalog and search vocabulary. The two algorithms can drift.
2. **Execution contract differs.** Orchestrator emits typed `AgentEvent` sequences; Android `simulate` returns a formatted string. No shared event contract or parity suite is present in the inspected files.
3. **Android integration is unclear.** MainActivity is the inspected local chat entry point, but it does not reference the Android SmartMock class. Search all app call sites before changing wiring.
4. **Simulation boundary must remain explicit.** Both implementations are mocks; they must not be presented as real AI, code changes, tool execution, or verified deliverables.
5. **Error/cancellation contract needs review.** Orchestrator tests cover callback rejection and queue recovery at the adapter level, but explicit cancellation, bounded queue behavior, and partial event-stream failure semantics are not established by the inspected SmartMock tests.
6. **Routing quality needs a broader fixture set.** Current representative vectors are narrow. Add multilingual, ambiguous, typo, mixed-domain, empty, very long, and adversarially repetitive prompts only after defining expected routing behavior from the existing Phase 1 contract.
7. **No phase acceptance decision is implied.** This audit does not change Phase 1 scope, acceptance gates, or status.

## Proposed acceptance checks (derived checks, not new owner-approved gates)

- Specialist IDs emitted by each implementation exist in the canonical specialist catalog.
- Routing is deterministic, unique, bounded by the requested limit, and excludes CEA as a specialist.
- Direct target behavior and unknown-target fallback are consistent and documented.
- Event sequence IDs, run/session correlation and lifecycle boundaries are valid for every selected specialist.
- Callback failure does not silently report a successful completed simulation.
- All output clearly labels mock/simulation behavior and never claims real AI/tool/file execution.
- Android call path is traced end-to-end; if Android is intended to execute SmartMock locally, UI wiring and persistence behavior are tested.
- Cross-platform routing vectors are shared or generated from one canonical source to prevent drift.
- Orchestrator unit tests and Android unit tests pass on the exact commit; workspace validation is rerun after any code changes.

## Next bounded work

1. Complete repository-wide Android call-site and shared-agent-catalog trace.
2. Compare the official Phase 1 section and existing tests against the full implementation; record unresolved behavior without expanding scope.
3. Select one concrete, in-scope gap and implement a small regression-tested patch.
4. Run targeted Orchestrator and Android tests, then relevant monorepo CI on the exact SHA.
5. Keep Phase 1 marked active/partial until its established acceptance gates are met and the project owner accepts it.

## Explicit non-goals for this audit

- No Smart Intelligence Core v2 feature work (Phase 2).
- No Cloudflare D1/DO migration as part of Phase 1.
- No real agent execution or external AI provider invocation.
- No merge to `main`, production deployment, paid provisioning, or data migration.

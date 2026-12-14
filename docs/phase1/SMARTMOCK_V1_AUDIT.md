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


## Follow-up trace — 2026-12-15

The earlier integration note above is superseded by this repository-wide call-path trace.

### Corrected Android call path

The Android chat integration is present and directly traced:

`MainActivity.sendMessage()` → `LocalConversationEngine.respond(...)` → `SmartIntelligenceCore.respond(...)` → `SmartMockEngine`.

Evidence:
- `MainActivity.java` invokes `LocalConversationEngine.respond` from the message-send flow.
- `LocalConversationEngine.respond` delegates to `SmartIntelligenceCore.respond`.
- `SmartIntelligenceCore` owns a `SmartMockEngine` instance. Explicit `mock:` / `simulasikan:` commands call `simulate`; recognized-domain analysis calls `selectSpecialists` to recommend specialists.
- The same `SmartMockEngine` therefore participates in the Android chat path. It is not accurate to say Android integration is absent.

### Catalog and routing comparison

The Android catalog contains the same 20 specialist IDs as the shared Orchestrator catalog (excluding CEA from specialist selection). This is a useful parity point: there is no catalog-ID omission in the inspected source.

However, routing behavior is not a shared contract:
- Orchestrator scoring searches shared agent metadata: name, role, capability domains, languages, frameworks, and core responsibilities.
- Android scoring searches a separately maintained display name and manually written searchable string for each specialist.
- Orchestrator uses regular-expression hints; Android uses substring checks for most hints plus a separate token-boundary check for UI/UX.
- Orchestrator and Android maintain separate stop-word lists and tokenization implementations.
- Orchestrator's sort tie-break uses JavaScript `localeCompare`; Android uses Java `String.compareTo`.
- Orchestrator broad-task detection and Android broad-task detection are not identical (for example, Android's list includes `build` and `code`, while Orchestrator removes `build` from scoring stop words but still includes it in broad-task detection).

Therefore matching IDs and representative tests do not establish cross-platform routing parity. A shared fixture suite is the safest next step before changing either algorithm.

### Phase 1 milestone status

The official roadmap's initial milestone explicitly asks for call-path mapping, Android/Smart Intelligence Core relationship, test inventory, and derived acceptance checks. This follow-up completes the Android call-path trace and narrows the parity finding. It does not establish full Phase 1 acceptance and does not authorize Phase 2 work.

### Next bounded action

Create a shared routing fixture contract from existing representative cases, run it against both implementations, and record mismatches. Only then make a small parity fix with regression coverage. No behavior change is made in this follow-up audit.


## Follow-up — 2026-12-15: shared routing invariants and hint parity

- The shared Android/Orchestrator fixture tests now assert deterministic output, unique IDs, no CEA specialist selection, requested-limit bounds, and QA inclusion when the limit permits it.
- Added spaced-separator regression vectors for `CI CD` and `e commerce`. The Orchestrator regular-expression hints accept these whitespace variants; Android's literal hints now include the matching forms.
- Removed Cloudflare Worker/OpenNext config and dependency changes from this Phase 1 PR. They are unrelated to SmartMock acceptance and remain separate hosting work.
- No Phase 2 features, D1/DO migration, production deployment, or merge were performed.


## Follow-up — 2026-12-15: Android domain-token boundary regression

- Static review found that `SmartIntelligenceCore.containsAny` used raw substring matching for short domain hints. The token `ui` therefore matched inside the ordinary word `build`, which could incorrectly classify a backend build request as UI/UX.
- Updated the matcher to require non-letter/non-digit boundaries around every configured hint while retaining multiword phrase matching.
- Added regression coverage proving `Build backend API` does not trigger UI/UX classification and standalone `UI` still does.
- This is a narrow Android Smart Intelligence Core integration correction supporting the Phase 1 audit; it does not introduce Phase 2 behavior or change the official acceptance gate.
- Validation is pending on the current branch head; earlier CI results do not cover this new change.


## Follow-up — 2026-12-15: API token boundary regression

- Static review found that the backend hint `/api/` in Orchestrator and Android substring matching treated the letters `api` inside `rapid` as an API request.
- Both implementations now require token boundaries for the standalone `api` hint while preserving the existing backend/server/endpoint hints.
- Added the shared `rapid-adjustment-is-not-api` fixture to exercise the false-positive regression on Android and Orchestrator.
- This is a narrow SmartMock routing correctness fix within Phase 1. Validation is pending on the resulting commit; no acceptance, merge, or deployment is implied.

- Follow-up test analysis showed the same substring also affected Orchestrator broad-task detection and Android broad-task detection. Both paths now apply the standalone-token check there as well; the shared fixture uses `Rapid adjustment` to isolate that false positive from legitimate `response` metadata scoring.

## Follow-up — 2026-12-15: broader parity and execution-contract boundaries

### Shared routing parity expansion

The shared fixture corpus has been expanded beyond the original nine vectors to include mixed security/backend and performance/database prompts, cloud deployment, automated testing, backend/API endpoint wording, empty input, a one-slot explicit target, and mixed load-test/throughput wording. Both the Android JUnit test and Orchestrator Vitest test consume the same JSON fixture file and assert the expected ordered specialist IDs, determinism, uniqueness, CEA exclusion, QA inclusion when the limit permits it, and result-limit compliance.

A shared fixture is an executable parity assertion, not proof that every natural-language prompt is equivalent. Ambiguous wording, typos, long/repetitive prompts, locale/tokenization edge cases, and broader mixed-domain ranking remain unspecified and are not represented as accepted behavior.

### Output contract comparison

The two implementations do not expose the same public output contract:

- Orchestrator `SmartMockEngine.execute` emits typed `AgentEvent` objects through an asynchronous callback. Events carry an event ID, agent ID, run ID, sequence number, timestamp, stream kind, data payload, and session correlation key. Lifecycle, collaboration, assistant, and mock-tool events are separate records. Callback rejection propagates to the caller; the engine does not emit a successful terminal lifecycle event after a rejected callback.
- Android `SmartMockEngine.simulate` returns one formatted `String`. It renders a human-readable approximation of lifecycle, collaboration, and mock-tool steps and ends with an explicit statement that no AI, network, tool execution, file change, or real test occurred. It does not emit typed events, event IDs, run/session correlation, callback acknowledgements, or a machine-readable execution summary.

Therefore, parity currently means **specialist-routing parity only**. It does not mean event-stream, lifecycle, cancellation, or execution-contract parity. Do not treat the Android text rendering as an implementation of the Orchestrator `AgentEvent` protocol. A shared cross-platform event protocol would be a separate contract change and is not introduced in this Phase 1 parity patch.

### Failure, close, cancellation, and queue semantics

Verified Orchestrator behavior:
- A rejected event callback rejects the current send; the existing regression test confirms the failure propagates and no successful CEA terminal lifecycle event is emitted.
- `MockAdapter` serializes sends per session. The queue recovers after a rejected send, allowing a subsequent send to run.
- Closing a session marks it closed and removes its session/handle records. A send already executing is not interrupted; it is allowed to finish. Sends still waiting in the queue reject when their turn arrives because the session is closed. A regression test now exercises this boundary.

Explicit limitations:
- There is no AbortSignal/cancellation token in `SessionHandle.send`, `AgentEventCallback`, or `SmartMockEngine.execute`. Closing a session is **not** cancellation of an in-flight simulation.
- The per-session promise queue has no configured maximum depth, admission control, or backpressure. It is serial but **unbounded**. The tests do not claim a queue capacity or bounded-memory guarantee.
- Android simulation is synchronous string construction and has no cancellation or queue API.

These limitations are recorded as unsupported behavior, not silently represented as guarantees. No arbitrary queue limit or new cancellation API is added because the current Phase 1 contract does not define a capacity, cancellation signal, or cancellation terminal-event semantics. Defining those would require an explicit contract/acceptance decision before implementation.

### Evidence and remaining acceptance work

- Shared fixture CI must pass on the exact PR head for both Android and Orchestrator.
- Orchestrator event ordering/correlation, callback failure, queue serialization/recovery, and close-vs-queued-send behavior are covered by unit tests.
- Android simulation disclaimer and deterministic local output remain covered by Android tests.
- Phase 1 remains active and unaccepted. This work does not authorize a merge, production deployment, Phase 2 work, or a new event/cancellation/queue-capacity contract.
### Parity mismatch found and corrected during CI

The expanded fixture run exposed a concrete catalog-search mismatch: the shared Orchestrator metadata for Load Tester includes the domain phrase `load testing`, so the token `testing` in an automated-testing prompt contributes to its score. Android's manually maintained Load Tester search string omitted that canonical domain phrase and therefore did not select the same specialist. Android's Load Tester searchable metadata has now been extended with the corresponding load/stress testing, performance analysis, capacity planning, bottleneck, and soak-test vocabulary. The shared fixture remains strict and expects the Orchestrator's observed ordered output; it is not weakened to hide the mismatch. Exact-head Android and Orchestrator CI must pass before parity is considered validated.

## Follow-up — 2026-12-15: expanded routing corpus and exact behavior notes

- Expanded the shared routing corpus from 17 to 23 cases. New vectors cover UI/dashboard design, database schema work, cloud service deployment, website creation, API endpoint design, and a backend API build. Both platform test suites consume the same JSON and compare the full ordered ID list, not just membership.
- Aligned Android's scoring stop-word list with Orchestrator for the token `build`. This prevents a generic instruction verb from contributing an extra specialist score on Android when Orchestrator intentionally excludes it from scoring.
- The fixture suite still does not prove equivalence for all natural language. Its claim is limited to the 23 explicit vectors and their asserted invariants; typo, ambiguous, long/repetitive, and locale edge cases remain unspecified.
- Output remains intentionally asymmetric: Android returns a display string; Orchestrator emits typed `AgentEvent` records. The Android string is not an event protocol implementation, and no event-schema unification was introduced.
- Failure semantics remain: Orchestrator propagates callback rejection; no success terminal lifecycle event is emitted after that failure, and partial events already delivered are not rolled back. The MockAdapter queue remains FIFO/serial and recovers after rejection.
- Close semantics remain: close rejects queued sends that have not started, while the active simulation is allowed to finish. There is no in-flight cancellation API or AbortSignal contract in Phase 1, and Android's synchronous simulation has no cancellation control.
- Queue capacity remains unspecified and currently unbounded; no backpressure or admission limit is promised. Existing adapter tests cover serialization, recovery after failure, and close-versus-queued-send behavior, not a capacity guarantee. Introducing a finite capacity or active-run cancellation would require a defined product contract and acceptance decision, so neither was invented here.
- The exact-head shared-fixture workflow is required to pass on the resulting commit before parity is called validated. No merge, production deploy, Phase 2 implementation, or roadmap acceptance is implied.

## Follow-up — 2026-12-15: DevOps metadata scoring parity

- Exact-head Android CI exposed one remaining mismatch in the `database-schema-design` vector: Orchestrator selected `devops-engineer` as its third specialist, while Android did not.
- Root cause: Orchestrator scoring includes each agent's canonical `core_responsibilities`; DevOps metadata contains the verb `Implement` in its deployment-strategy responsibility. Android's manually maintained DevOps searchable vocabulary omitted `implement`, so that legitimate metadata score was lost.
- Android's DevOps searchable vocabulary now includes `implement`, mirroring the canonical metadata token without changing the shared fixture expectation or inventing a new routing hint.
- Validation is pending on commit `3a16450a33351bbd597e63b9123408f51e962ee2`; exact-head CI must pass before this correction is considered validated.


## Exact-head validation — 2026-12-15

The prior follow-up notes above correctly describe validation as pending at their respective historical commits. That pending status is superseded by the following exact-head results:

- Tested branch head: `5d34b6e9c96612af887e84f1dbe88d82eb3f6399`.
- `ENCEP Workspace Validation` — success (run `49407933585`).
- `Phase 1 SmartMock shared fixtures` — success (run `49407933715`); both Orchestrator and Android fixture jobs completed successfully.
- `ECEP-S5 Quality and Security Gate` — success (run `49407933677`); dependency install/audit, typecheck, tests, build, secret scan, isolated-container boundary, and backend exact-branch verification completed successfully.
- `Android Offline Core` — success (run `49407933649`); local unit tests, debug APK build, signed release APK build, package/version/signing-certificate verification, and artifact uploads completed successfully.

These results validate the listed checks only for the exact SHA above. They do not establish untested natural-language routing parity, add cancellation/backpressure guarantees, or constitute owner acceptance of Phase 1. PR #53 remains open and unmerged; no deployment was performed.


## Follow-up — separator coverage expansion (2026-12-15)

- A source comparison found additional literal-vs-regex separator mismatches: Orchestrator's `ci.cd`, `e.commerce`, and `end.to.end` patterns accept underscore/hyphen/space separators, while Android previously recognized only a subset of those literal forms.
- Android now explicitly recognizes `CI_CD`, `e_commerce`, and hyphenated/spaced/underscored `end-to-end` forms.
- The shared regression corpus has expanded from 23 to 27 cases, adding CI/CD underscore, e-commerce underscore, and end-to-end hyphen/space vectors. Both platforms consume the same expected ordered results.
- This is a bounded parity correction derived from existing Orchestrator matching behavior, not a new routing capability or a change to the Phase 1 acceptance gate.
- Validation is pending on the new branch head; no result from earlier commits is being used as evidence for these additions.

## Exact-head validation — 2026-12-15 (27 shared fixtures)

The separator-coverage expansion above is now validated on exact branch head `a80969527a9125c313b44dc06e126a1493fba39d`:

- `Phase 1 SmartMock shared fixtures` — success (run `49409289434`); both Orchestrator and Android fixture jobs completed successfully against all 27 shared cases.
- `ENCEP Workspace Validation` — success (run `49409289571`).
- `ECEP-S5 Quality and Security Gate` — success (run `49409289457`).
- `Android Offline Core` — success (run `49409289498`); local unit tests, debug APK build, signed release APK build, package/version/signing-certificate verification, and artifact uploads completed successfully.

The workflow job listing confirms the Android job's steps, including APK builds and signing verification, all completed successfully. These checks validate only the listed workflows on this exact SHA. The 27 fixtures are bounded regression vectors, not proof of general natural-language equivalence. Phase 1 remains active and unaccepted; PR #53 remains open and unmerged. No deployment or production change was performed.

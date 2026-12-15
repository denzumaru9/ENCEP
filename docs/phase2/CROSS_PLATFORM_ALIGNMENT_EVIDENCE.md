# Phase 2 — Cross-platform alignment evidence

Date: 2026-12-15  
Review type: static source inspection only  
Status: technical evidence record; not a build/test result and not phase acceptance.

## Scope and source snapshots

- Android implementation reviewed from the open Phase 2 PR #56 branch `docs/phase2-hybrid-intelligence-contract`.
- Shared TypeScript contract reviewed from PR #57 branch `work/phase2-shared-intelligence-main`, head `c7b60b0ae998fc6f0abb752c522426469b4b6478`.
- PR #56 remains Draft/open and unmerged. Its latest PR head is documentation-only; the recorded code-bearing validation head is `4332823099aa834958e34bb975f00b520c3c90d8`.
- PR #57 remains Draft/open and unmerged. Its two workflow runs on the exact head completed with `action_required`; this is not a successful validation result.

## Existing implementation — do not recreate

### Android

The Phase 2 Android branch already contains:
- `SmartIntelligenceContract`: request/result, intent, connectivity, capability, context provenance, policy, route, capability label, and status types.
- `SmartIntelligenceCore.analyze(...)`: deterministic local analysis, ambiguity handling, local/cloud-candidate/unsupported routing metadata, and explicit limitations.
- Short-term conversation context integration in `LocalConversationEngine`, `LocalMessageDao`, and `MainActivity`.
- Structured unit tests for the Android contract and core, plus conversation/context regression tests.

The Android implementation explicitly does not invoke a cloud provider. SmartMock recommendations remain recommendations, not task execution.

### Shared TypeScript

PR #57 already contains:
- Provider-neutral request/result types and the shared enum-like unions.
- Immutable request construction with local-first defaults.
- A deterministic keyword classifier.
- Export through `packages/shared/src/types/index.ts`.

These are existing foundations; they must be extended or integrated rather than recreated.

## Static alignment findings

1. The shared contract is currently a library surface. The reviewed PR #57 diff adds the shared types and exports, but does not yet wire a request/result flow into the web client or orchestrator runtime.
2. The shared classifier currently covers security, performance, database, Android, UI/UX, testing/debugging, and explicit planning prefixes. It does not yet classify a positive `general` intent; unmatched inputs return `unknown` with clarification.
3. The Android core has richer handling around short conversational replies, trusted short-term context, likely-random input, and introduction requests. Those behaviors are not represented by the current shared classifier.
4. Android and TypeScript currently have separate classifier implementations. There is no reviewed shared fixture set proving parity for Phase 2 v2; Phase 1 SmartMock fixtures cover specialist routing, not this new contract's full behavior.
5. The request contract includes context provenance and policy fields, but the shared classifier accepts only text. No TypeScript context-selection or policy-aware routing service is present in the reviewed PR #57 patch.
6. The shared contract intentionally does not call a provider or execute specialists/tools. Provider gateway work remains assigned to Phase 24, and low-cost runtime evaluation remains assigned to Phase 25.

## Next in-scope work

- Reuse the Android behavior already present; do not recreate Android modules.
- Define parity fixtures for the shared request/result contract and Android's existing behavior before attempting broader integration.
- Add the smallest provider-neutral shared analysis entry point that consumes the existing request contract and returns a structured result, with policy/connectivity checks and no network side effects.
- Integrate that shared entry point at the existing web/orchestrator boundary only after inspecting the actual call paths and ownership boundaries.
- Keep physical Android multi-turn/UI verification outstanding until it can be performed on a device.

## Verification boundary

No build, typecheck, unit test, Android build, E2E test, merge, release, or production deployment was run as part of this static review. The previously recorded CI results apply only to their exact historical commit SHAs and are not transferred to PR #57.

No phase acceptance is claimed. Phase 2 remains active and its formal acceptance remains with the project owner.

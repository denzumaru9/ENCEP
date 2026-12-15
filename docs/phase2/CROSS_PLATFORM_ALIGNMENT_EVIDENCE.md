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

1. The shared contract now includes a provider-neutral `analyzeSmartIntelligenceRequest(...)` entry point in addition to types and exports. It remains a library surface and is not yet wired into the web client or orchestrator runtime.
2. The shared classifier currently covers security, performance, database, Android, UI/UX, testing/debugging, and explicit planning prefixes. It does not yet classify a positive `general` intent; unmatched inputs return `unknown` with clarification.
3. The Android core has richer handling around short conversational replies, trusted short-term context, likely-random input, and introduction requests. Those behaviors are not represented by the current shared classifier.
4. Android and TypeScript currently have separate classifier implementations. There is no reviewed shared fixture set proving parity for Phase 2 v2; Phase 1 SmartMock fixtures cover specialist routing, not this new contract's full behavior.
5. The request contract includes context provenance and policy fields, but the shared classifier accepts only text. No TypeScript context-selection or policy-aware routing service is present in the reviewed PR #57 patch.
6. The shared contract intentionally does not call a provider or execute specialists/tools. Provider gateway work remains assigned to Phase 24, and low-cost runtime evaluation remains assigned to Phase 25.

## Work completed on PR #57 after the initial static review

- Added `analyzeSmartIntelligenceRequest(...)` as the shared provider-neutral analysis entry point.
- Added greeting classification for the `general` intent while retaining clarification for unknown or multi-domain input.
- Aligned shared behavior with Android for short valid replies, likely-random letter input, underspecified commands, and explicit contextual follow-ups. Short replies remain clarification states rather than being silently converted into inferred tasks.
- Applied context policy, trusted conversation provenance, a six-item window, and a 2,000-character bound; short replies may use the latest trusted user-context item.
- Added conservative local/cloud-candidate/unsupported routing based on declared capabilities, connectivity, and policy. Cloud-candidate remains metadata only; no provider is invoked.
- Kept explicit limitations and empty specialist recommendations so analysis cannot be mistaken for agent/tool execution.
- Wired the analysis result into the orchestrator WebSocket chat boundary as a private `chat:intelligence` event to the requesting socket; the existing adapter/session execution path remains unchanged.
- Connected the web socket client, Zustand store, and chat panel to receive and display the latest analysis, including intent, status, response, and route reason. The displayed analysis resets on new messages and session changes.
- Added Vitest coverage for general greetings, empty/unknown input, multi-domain ambiguity, short replies, contextual follow-ups, likely-random input, trusted-context policy, cloud-candidate metadata, and unsupported capability (8 test cases).

## Next in-scope work

- Add shared parity fixtures against the Android v2 behavior; current tests exercise matching cases but do not yet consume one canonical fixture file on both platforms.
- Review the remaining adapter-level difference: Android handles greetings in its conversation layer, while the shared contract reports them as `general`.
- Add a device/browser integration check for the new private `chat:intelligence` event and confirm the UI indicator remains separate from the adapter's actual response.
- Keep physical Android multi-turn/UI verification outstanding until it can be performed on a device.

## Verification boundary

The initial static review did not run a build or test. The new shared entry point has been committed to PR #57; its validation status must be read from GitHub Actions on the resulting exact head SHA, not inferred from earlier runs. No merge, release, or production deployment was performed.

No phase acceptance is claimed. Phase 2 remains active and its formal acceptance remains with the project owner.

# ADR-002: Android-First Offline Core for Low-Memory Devices

**Status:** Proposed  
**Date:** 2026-12-13  
**Decision scope:** Android client and local-first runtime boundary  
**Target device class:** Android devices with 4 GB RAM or less  
**Related roadmap:** Fase 0, 21, 22, 23, 24, 25, 26, 27, 29, 30; ECEP E0–E6

## 1. Context

The current `main` branch contains the Next.js dashboard (`apps/web`) and the Node.js/TypeScript orchestrator (`apps/orchestrator`). It does not contain an Android application directory. The orchestrator currently expects PostgreSQL and Redis at startup, so it must not be treated as an Android-process dependency.

Earlier Android work exists on separate branches and is not integrated into `main`:

- `android-native-client` contains a small native Java Android UI preview. Its README explicitly says it is not connected to the orchestrator; chat controls are disabled and the app is an online-client preview.
- `mobile/android-apk-foundation` contains a Capacitor wrapper configured to load a trusted remote HTTPS dashboard. It requires `AICOMP_APP_URL`, so it is not an offline application.
- `mobile/android-apk-on-free-hosting` documents the hosted/online direction.

Those branches have diverged from current `main`. They are reference material only; this ADR does not merge or transplant their histories.

The primary user device is Android with 4 GB RAM or less. The application must remain useful when no network is available and must not require a local computer, PostgreSQL, Redis, or a cloud AI provider for its core mobile workflows.

## 2. Decision

Adopt an **Android-native, local-first client** as the primary user application. Reuse the existing native Android preview as a UI starting point after its code is reconciled against current `main`; do not create a second competing Android shell.

Keep the existing Next.js web dashboard as an optional companion/admin surface. Keep the existing orchestrator as a computer/server-side worker for heavier and shared workloads. Do not run the current Node orchestrator, PostgreSQL, or Redis inside the Android app.

### 2.1 Android application responsibilities

The Android app owns the capabilities that must work offline:

- Local conversation and task views.
- Durable task drafts and a local pending-work queue.
- Local task state transitions and lightweight deterministic routing.
- Locally stored user-approved notes, preferences, and conversation history.
- Viewing and editing locally available project metadata and small text artifacts.
- Explicit display of whether a task is local, queued for a paired computer, or requires an online provider.

A local task engine is not represented as an AI model. Mock/deterministic routing must be labelled as such and must never claim to have performed code execution, repository edits, web research, or test verification.

### 2.2 Android storage and background work

Use Android-native storage primitives:

- **Room over SQLite** for structured conversations, tasks, event records, sync cursors, and local metadata.
- **DataStore** for non-sensitive application preferences.
- **Android Keystore-backed encryption** for secrets and encryption keys. Do not put credentials or access tokens in plain preferences, logs, or task payloads.
- **WorkManager** for bounded, deferrable synchronization and cleanup only. It is not a permanent daemon and must not be used to promise continuous background execution.
- Keep the app useful in the foreground without any worker or network service running.

The database schema must support schema versioning, migrations, stable UUIDs, timestamps, and idempotency keys. Queue state must survive process death and device restart.

### 2.3 Memory and inference policy

For devices with 4 GB RAM or less:

- Keep the default application usable without loading an on-device language model.
- Do not auto-download or auto-load model weights.
- Treat on-device inference as an optional capability, enabled only after a device-specific memory, thermal, latency, and battery benchmark.
- Use a single bounded inference session at a time if a compatible model is later validated.
- Avoid keeping multiple agent contexts or model sessions resident simultaneously.
- Prefer short context windows, incremental retrieval, bounded caches, and pagination.
- When local inference is unavailable or too slow, explain the limitation and preserve the task for later execution by a paired computer or an explicitly enabled cloud provider.

No model size or performance target is fixed by this ADR. Establish the baseline in ECEP E0 on actual supported devices before choosing a model.

### 2.4 Hybrid execution boundary

Use three explicit execution targets:

1. **Device-local:** offline-safe mobile tasks and local data operations.
2. **Paired computer:** repository indexing, large builds/tests, code execution, and workloads exceeding phone resource limits.
3. **Cloud provider:** online AI, GitHub operations, internet research, and optional backup/synchronization.

Every task records its execution target, network requirement, permission scope, status, and evidence. If a task requires a network or computer that is unavailable, it remains queued or blocked with a clear reason; it must not silently fall back to a mock result.

The paired-computer connection is optional. The phone remains the primary interface and retains its local data when the computer is absent.

## 3. Synchronization contract

Synchronization is event-based and conflict-aware:

- Each task, message, event, and artifact has a stable globally unique ID.
- Each mutation has an idempotency key and a monotonic local sequence or version.
- Retries must not duplicate messages or execute a task twice.
- The client records delivery state separately from task execution state.
- Conflicts are surfaced for resolution; code or file changes from different workspaces are never auto-merged.
- Sync must be resumable after app termination, network loss, or computer disconnection.
- The server must authenticate the paired device and authorize each operation by scope.

Local-first does not mean automatically syncing every private item. Sync scope must be explicit and user-visible.

## 4. Security boundaries

- Pairing requires an authenticated, user-confirmed flow and revocable device identity.
- Use least privilege for every task and connected tool.
- Do not expose PostgreSQL, Redis, or orchestrator ports directly to the public internet or to the Android app.
- Network access is opt-in per integration; offline device operations must not depend on cloud availability.
- Repository code execution and build/test workloads run on the paired computer in an isolated workspace with resource limits, timeouts, restricted filesystem access, network-deny-by-default, and cleanup.
- The mobile app does not execute arbitrary shell commands or silently modify the installed ENCEP application.
- Self-modification remains governed by ROADMAP Section J: explicit authorization, approved scope, approver identity, expiry/time, and audit record are required. Missing or unverifiable authorization fails closed.
- Provide a visible task cancel action and an Emergency Stop path for remote/local workers where supported.
- Record security-relevant actions without logging secrets or private message contents unnecessarily.

## 5. Architecture sketch

```text
Android app (primary)
  ├── Native UI
  ├── Room / SQLite
  ├── Local task queue + lightweight task engine
  ├── DataStore + Keystore
  └── Sync coordinator (only when a network is available)
          ├── Paired computer runtime (optional)
          │     └── Existing Node orchestrator + local infrastructure
          └── Cloud integrations (optional)
                ├── AI provider
                ├── GitHub
                └── Internet research / backup

Existing Next.js web dashboard: optional companion/admin surface
```

## 6. Implementation sequence

### Slice A — Reconcile existing Android work

- Use `android-native-client` as a reference for the native UI preview.
- Compare its base and changed files against current `main` before porting any code.
- Do not merge the old branch wholesale; it is behind/diverged and contains preview-only behavior.
- Keep the Capacitor remote-dashboard approach out of the offline core.

### Slice B — Offline mobile foundation

- Bring a single Android application into the current development line.
- Add Room schema and migrations for conversations, messages, tasks, task events, and sync outbox.
- Add DataStore preferences and Keystore-backed secret handling.
- Add repository interfaces so UI state is not coupled to network availability.
- Add offline/online/paired-computer connection states.

### Slice C — Local task and memory workflows

- Implement durable task drafts, queue, retry policy, cancellation, and restart recovery.
- Implement local conversation history and user-controlled memory records.
- Label deterministic/mock behavior clearly.
- Add bounded pagination and retention controls.

### Slice D — Pairing and hybrid execution

- Define shared versioned JSON contracts with the existing TypeScript packages.
- Add pairing, device identity, scoped authorization, event acknowledgements, idempotent delivery, and conflict reporting.
- Delegate heavy engineering work to the existing computer-side orchestrator only when paired and authorized.

### Slice E — Optional local AI and ECEP

- Benchmark device capabilities before selecting any model/runtime.
- Keep inference optional and independently switchable.
- Add repository intelligence and isolated engineering execution on the computer worker first; mobile acts as controller and evidence viewer.
- Map ECEP capabilities to the official phases without creating or renumbering roadmap phases.

## 7. Acceptance gates

The Android offline core is not accepted until evidence exists for all applicable gates:

1. A clean install can open the app and use core screens with airplane mode enabled.
2. Conversations, task drafts, and queued work survive force-stop, process recreation, and device restart.
3. No startup path requires PostgreSQL, Redis, an orchestrator URL, or a cloud credential.
4. Offline actions are not reported as remotely executed or AI-generated unless that work actually occurred.
5. Queue retries are idempotent and do not duplicate messages or task execution.
6. Pairing can be revoked; unauthorized and expired operations fail closed.
7. Secret values do not appear in logs, backups, or exported task payloads.
8. The app remains responsive on a representative Android device with 4 GB RAM or less; memory, startup, battery, and thermal measurements are recorded rather than guessed.
9. Model loading is disabled by default until a separate benchmark and explicit capability decision.
10. Computer/cloud outages do not corrupt or erase local data.
11. Automated tests cover database migrations, queue recovery, duplicate delivery, conflict handling, authorization, and offline startup.
12. CI results are tied to the exact commit SHA. CI success alone does not constitute roadmap phase acceptance.

## 8. Consequences and trade-offs

**Benefits**

- The phone is a genuine primary client, not merely a remote window into a hosted website.
- Core workflows survive network outages.
- Low-memory devices are not forced to run server infrastructure or large models.
- Existing TypeScript orchestrator and web dashboard remain useful as optional companion components.
- Heavy ECEP work can scale to a paired computer without making it mandatory for basic mobile use.

**Costs**

- Native Android storage, lifecycle, and sync behavior require dedicated implementation and tests.
- Shared contracts need explicit versioning across Kotlin/Java and TypeScript.
- Full offline AI capability cannot be promised for every low-memory device.
- Existing remote Capacitor APK work does not satisfy this ADR and must not be treated as evidence of offline readiness.

## 9. Current status

This ADR records a proposed architecture and implementation plan only. It does not claim that the Android app, local database, offline task engine, pairing protocol, local AI, or ECEP runtime has been implemented or accepted.

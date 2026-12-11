# Phase 4 — Real AI Execution Runtime

## Scope source and status

The repository does not currently contain a numbered Phase 4 specification. This phase is therefore scoped from the explicit next-phase requirements in `README.md` and `AUDIT_REPORT.md`: move beyond the Smart Mock simulation toward an optional real AI provider while preserving the secure, low-cost Mock-first development path.

## Goal

Implementation branch: `phase-4/real-ai-execution-runtime` (stacked on Phase 3).

Provide a real, observable, session-scoped AI execution path that can be enabled deliberately, while keeping Mock as the default and never claiming simulated work is real.

## P0 — Safety and isolation invariants

- Creator authentication, authorization, ownership checks, and Emergency Stop from Phase 3 remain mandatory for every operation.
- Mock remains the default adapter. Selecting a real provider must be an explicit server-side configuration decision.
- No `--dangerously-skip-permissions`, blanket permission grants, or public unauthenticated execution endpoints.
- Real provider processes must be bounded by startup, idle, and shutdown timeouts; failures must be surfaced as errors rather than successful completions.
- Events, hook state, task state, and transcripts must remain isolated by Creator and session.
- Secrets and provider credentials remain server-side and must never be emitted to browser events or logs.

## Deliverables

1. **Provider contract and readiness**
   - Keep a provider-neutral adapter interface.
   - Add a deterministic provider readiness/diagnostic check that reports configuration and executable availability without exposing secrets.
   - Fail closed when Claude mode is selected but the CLI cannot be started or authenticated.
   - Preserve Mock mode without loading the Claude SDK or requiring provider credentials.

2. **Real session lifecycle**
   - Validate working directories against an explicit workspace root.
   - Handle process startup failure, malformed output, unexpected exit, stdin backpressure, timeouts, and graceful termination.
   - Ensure each process and event stream is tied to one persisted Creator-owned session.
   - Do not infer success from process creation; surface the provider's final result and exit status.

3. **Specialist execution**
   - Connect the existing specialist definitions to the real execution path, or document and test the supported CLI-native equivalent.
   - Apply a least-privilege tool policy. Read-only capabilities are the default; write or command execution must require explicit Creator authorization and remain inside the workspace boundary.
   - Never silently enable broad tool access.

4. **Session state and collaboration**
   - Persist user and assistant transcript messages and restore them after reconnect/restart.
   - Keep hook collaboration state session-scoped.
   - Convert valid team/task file changes into structured events only when they can be safely attributed to an authenticated Creator-owned session. Do not broadcast global home-directory events across Creators.

5. **Verification and operations**
   - Unit tests for provider readiness, process errors, output parsing, backpressure, timeout, cleanup, and session isolation.
   - CI continues to verify Mock mode with no provider credentials.
   - Add opt-in integration tests for a configured real CLI; tests must skip with a clear reason when no CLI/auth is available.
   - Document setup, provider costs/account requirements, private-port requirements, limitations, and rollback to Mock.

## Acceptance criteria

- [ ] Mock remains default and CI passes without a Claude login or paid API credential.
- [ ] Selecting Claude mode fails clearly and safely when the CLI is absent or unauthenticated.
- [ ] A real provider session can start, receive a message, emit a final result, and stop cleanly in an explicitly configured environment.
- [ ] Startup/stream/exit failures never appear as successful task completion.
- [ ] No provider process can be started outside the configured workspace root.
- [ ] No write/command capability is enabled by default.
- [ ] Creator ownership and Emergency Stop are enforced for all real provider operations.
- [ ] Transcripts survive browser reconnect and orchestrator restart.
- [ ] Hook/task/team events cannot leak between Creator sessions.
- [ ] CI passes; optional real-provider integration test status is reported separately from Mock CI.
- [ ] An operational runbook and rollback procedure are present.

## Explicit non-goals

- No autonomous financial transactions, real-money trading, or transfers.
- No public self-registration or public execution endpoint.
- No deployment that exposes the Orchestrator or database directly to the public internet.
- No claim that a provider is free; provider authentication and usage costs depend on the provider account and its current terms.
- No automatic merge or production deployment.

## Known implementation baseline

Some prerequisites already exist in the Phase 3 branch: a provider adapter interface, a Claude CLI adapter, Mock adapter, transcript persistence in SessionGateway, per-session HookReceiver state, and a FileWatcher. Phase 4 must verify and complete these capabilities rather than duplicating them.

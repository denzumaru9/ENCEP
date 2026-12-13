# Phase 11 — Scheduler and Recurrence Policy

## Current scheduler contract

The Phase 11 runtime currently supports **one-shot tasks only**.

- A task may be scheduled immediately or at a single `runAt` timestamp.
- The API accepts only the allowlisted `SYSTEM_HEALTH_CHECK` task type.
- `runAt` must be valid and no more than 30 days in the future.
- The worker polls PostgreSQL for `QUEUED` and due `RETRY_WAIT` tasks, ordered by `nextRunAt` and creation time.
- Retries are bounded by `maxAttempts` (currently three) and use capped exponential delay.
- Creator-scoped idempotency prevents duplicate submissions with the same key.
- A task is never treated as recurring merely because it has a future `runAt`.

## Recurrence is intentionally not enabled

Do not add a recurrence field to the public API or infer recurrence from task payloads until the recurrence design and tests are accepted. The current strict request-field allowlist rejects unknown fields.

A future recurrence implementation must define and test all of the following before activation:

1. A constrained recurrence grammar (not arbitrary code or user-supplied cron execution).
2. Time-zone identity and daylight-saving transition behavior.
3. A maximum scheduling horizon and a maximum number of generated occurrences.
4. Per-occurrence idempotency and a uniqueness constraint preventing duplicate materialization.
5. Misfire policy after worker downtime (skip, coalesce, or bounded catch-up); never unbounded catch-up.
6. Per-Creator quotas, permission and emergency-stop checks at materialization and execution.
7. Pause, resume, cancel, and deletion semantics for both the schedule and already materialized occurrences.
8. Audit events for schedule creation, edits, materialization, skipped occurrences, and cancellation.
9. Tests for concurrent schedulers, clock boundaries, DST transitions, retries, and Creator isolation.

## Safety and operational requirements

- Scheduler work must remain database-backed and safe across multiple worker replicas.
- Use transactions and uniqueness constraints rather than in-memory timers as the source of truth.
- Never execute arbitrary shell commands, scripts, or unrestricted tools from a scheduled task.
- Long-running handlers require lease renewal/heartbeat and fencing tests before entering the task allowlist.
- Financial, external-write, outreach, account, permission, and security-sensitive actions require explicit authorization and their own approval gates.
- Metrics and lifecycle visibility must not expose another Creator's task metadata.

This document describes the current contract and future acceptance criteria. It does not claim that recurring schedules have been implemented.

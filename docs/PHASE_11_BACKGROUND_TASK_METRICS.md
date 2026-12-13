# Phase 11 — Background Task Operational Metrics

## Purpose

Define a bounded, privacy-preserving operational metrics contract for the background-task runtime. This document does not claim that a metrics endpoint or exporter is implemented.

## Required aggregate metrics

The runtime maintains process-local counters/histograms and now has a database-authoritative lifecycle aggregate reader:

- aicomp_background_tasks_total{status,type} — task count by lifecycle status and allowlisted task type.
- aicomp_background_tasks_active{status} — currently active task count.
- aicomp_background_task_attempts_total{type,outcome} — execution attempts by type and outcome.
- aicomp_background_task_execution_duration_seconds{type} — bounded duration histogram for completed executions.
- aicomp_background_task_queue_delay_seconds{type} — time between scheduled due time and claim.
- aicomp_background_task_lease_expirations_total{type} — expired leases.
- aicomp_background_worker_up — worker process state.
- aicomp_background_worker_last_success_timestamp_seconds — timestamp of the most recent successful worker cycle.

## Cardinality and privacy rules

- Never use Creator IDs, task IDs, idempotency keys, email addresses, payload values, or error messages as metric labels.
- Use only finite enumerations such as status, allowlisted task type, and normalized outcome.
- Do not expose per-Creator metrics through a public or shared endpoint.
- Keep detailed task data behind Creator authentication and the existing permission boundary.
- Do not put secrets, database URLs, tokens, or request bodies in metric labels or logs.

## Reliability requirements

- Prefer aggregate database queries or in-process counters with documented reset semantics.
- Metrics collection must not block task claiming or completion.
- Metrics failures must not fail task execution.
- Bound histogram buckets and label values.
- Document whether counters reset on process restart and whether values are process-local or database-derived.
- Scrape endpoints, if later added, must bind to a private interface/network and must not be exposed publicly without an authenticated gateway.

## Acceptance tests

1. Metrics reflect queued, running, retry-wait, succeeded, failed, and cancelled task states.
2. Metrics never contain Creator IDs or task IDs as labels.
3. A Creator cannot infer another Creator's activity from Creator-facing APIs.
4. A metrics collection error does not change task lifecycle state.
5. High task volume does not create unbounded label cardinality.
6. Worker shutdown and restart behavior is documented and tested.
7. No public unauthenticated metrics endpoint is introduced.

## Implementation sequence

1. Add a metrics abstraction with a no-op-safe default.
2. Instrument claim, execution, retry, lease-expiry, and completion transitions.
3. Add bounded aggregation tests.
4. Add private-only scrape/export integration only after the production gateway and network boundary are defined.

This contract is intentionally aggregate-only and is not a production observability deployment.

## Current implementation boundary

The in-memory collector records worker up/down, last successful execution, claims, bounded queue-delay and execution-duration histograms, attempt outcomes, and lease expirations. These process-local counters and histograms reset when the worker restarts. The collector uses finite labels and accepts no Creator, task, or idempotency identifiers.

The new `DatabaseBackgroundTaskMetrics` reader uses a single Prisma `groupBy(status)` aggregate query and returns a fixed set of eight status buckets, including zero-valued buckets. It exposes only total, active, terminal, and per-status counts; it never selects or returns Creator IDs, task IDs, payloads, or idempotency keys. Because the query is global and database-backed, its counts are authoritative across worker replicas and survive worker restarts.

The database reader is currently a separate internal service, not yet wired to a scrape endpoint or scheduled exporter. No HTTP metrics endpoint or public exporter is enabled. The existing Creator-facing task summary remains Creator-scoped and permission-protected; it must not be replaced by this global aggregate reader. Metrics failures must remain isolated from task lifecycle transitions.

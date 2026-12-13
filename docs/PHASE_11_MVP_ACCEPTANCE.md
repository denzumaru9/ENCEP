# Phase 11 — MVP acceptance boundary

This document keeps the first Business Automation Engine delivery bounded. It supplements the official roadmap; it does not rename, reorder, or redefine Phase 11.

## Required for the Phase 11 MVP

- Creator-scoped task creation, listing, retrieval, pause, resume, and cancellation.
- Idempotent creation and protection against duplicate execution.
- Explicit allowlist of executable task types; V1 permits only the read-only `SYSTEM_HEALTH_CHECK`.
- Lease ownership, fencing tokens, heartbeat/renewal, and rejection of stale or expired owners.
- Bounded retry behavior and retry-budget enforcement.
- Both `background_task:manage` and `creator_context:manage` permission, disabled-state, and Emergency Stop rechecks before execution and again at completion.
- Atomic audit records for lifecycle and execution transitions.
- Graceful worker shutdown.
- PostgreSQL integration coverage for task claim/completion, lease fencing/recovery, concurrent claims, least-privilege worker access, and recovery of the same worker Prisma client after a transient TCP/network outage.
- Required CI checks: formatting/lint or configured validation, typecheck, Prisma validation/migration, unit and integration tests, build, worker image/Compose validation, and worker runtime smoke test.

## Explicitly deferred

These items are not Phase 11 MVP blockers and must not be added to this PR merely to expand scope:

- Recurring/cron schedules.
- Notification outbox and delivery integrations.
- Quotas, billing, and budget enforcement.
- External metrics exporter or public metrics endpoint.
- Additional task handlers or arbitrary code execution.
- Production gateway integration and production deployment.
- Docker image size optimization and unrelated refactors.

## Test boundary and failure policy

The MVP requires proof that the worker remains safe through a transient database network outage and can use the same Prisma client after connectivity returns. It also requires lease fencing and recovery integration tests against PostgreSQL.

A separate test that forcibly terminates an individual PostgreSQL backend session with `pg_terminate_backend` is not an MVP acceptance gate: that probes driver/pool behavior under a narrower server-side session-kill condition and is not equivalent to the supported TCP/network outage recovery scenario. Keep it out of the blocking CI path unless a reproducible product defect demonstrates that it is necessary.

For each CI failure:
1. Identify the failing test/step and exact root cause before changing code.
2. Make one focused correction; do not increase timeouts or add retries without evidence.
3. Re-run the smallest relevant test first, then the full required CI suite.
4. If the same root cause remains after two focused correction cycles, stop edits and reassess the test design or implementation rather than repeating the same approach.

## Completion rule

The MVP is complete when every required item above is implemented, reviewed, and passes the required CI checks on the same PR head. Deferred items remain backlog. Passing CI is necessary but does not replace independent security review or production deployment approval. Keep this PR Draft and do not merge or deploy without the required dependency/review approvals.

## Creator dashboard surface

The authenticated dashboard includes a collapsible background-task panel:
- Both `background_task:read` and `creator_context:read` permissions are required for visibility and access to the Creator-scoped summary/history, matching the API authorization chain.
- Both `background_task:manage` and `creator_context:manage` permissions are required for creation, pause, resume, and cancellation controls.
- The only create action is the allowlisted, read-only `SYSTEM_HEALTH_CHECK`; the Creator's explicit button submission is the consent event for that task.
- The panel supports the existing one-shot schedule contract and uses an idempotency key for every submission.
- The panel does not expose arbitrary task payloads, recurring schedules, external writes, or financial actions.

The dashboard surface is implemented in the Phase 11 runtime branch. Its final authenticated UI/API regression acceptance pass remains scheduled for the end of the implementation stage, as requested. Automated CI continues to run on every branch update and does not replace that final acceptance pass.

## Current CI evidence — 2026-12-12

- Previously validated implementation head: `74c19c3271c85ce16b17a51e00b89bb3c27d9c4d`.
- Push workflow run `48980530569`: **success**.
- Pull-request workflow run `48980534657`: **success**.
- Both runs completed the required pipeline, including PostgreSQL integration, least-privilege role boundary, same-client TCP outage recovery, workspace build, worker image/Compose checks, and worker runtime smoke tests.
- These earlier results apply only to the exact head above.

## Latest documentation-head CI evidence — 2026-12-12

- Validated PR head: `1c4e62ebc733d3946d37a7ae9916ddc3d31458db`.
- Push workflow run `48980887549`: **success**.
- Pull-request workflow run `48980892276`: **success**.
- Both runs completed all 19 primary steps, including dependency installation, root lifecycle script validation, Prisma generation/schema validation/migration, workspace typecheck, Phase 8 legacy-data validation, orchestrator tests, workspace build, isolated worker image build, Compose validation, worker-container runtime smoke test, orchestrator health smoke test, and standalone worker startup/graceful-shutdown smoke test.
- The exact same head passed both push and pull-request workflows. This verifies the latest documentation update and tested code state represented by that commit.
- CI success does not constitute independent security review, authenticated manual dashboard/API acceptance, production approval, or merge authorization.

## Initial code-path review — 2026-12-12

- The Creator API route checks both `background_task` and `creator_context` permissions; reads use the `read` action and mutations use `manage`.
- The dashboard panel applies the corresponding combined permission gates before rendering task history or management controls.
- The worker independently rechecks both management permissions, Creator disabled state, and Emergency Stop before execution and in the audited completion transaction.
- This was a source-level consistency review, not an independent security audit or live authenticated UI/API acceptance test.


## Combined permission regression test — 2026-12-12

- Added an HTTP-boundary regression test proving the task summary route is denied before service access when `creator_context:read` is missing, even when the dedicated task permission succeeds.
- The successful summary route test now asserts both permission checks and their order.
- Implementation/test head `2c2451b41bed64db3de5922d2b1399bef7268347` passed push CI `48981885045` and pull-request CI `48981889967`; both completed all 24 job steps successfully.
- The new regression test is automated boundary coverage; it does not replace the deferred authenticated dashboard UI/API acceptance pass.

## Latest exact-head verification — 2026-12-12 (follow-up)

- Runtime PR #14 head: `c72ef9798e7e8b0f3a74e1f99157e388a649f279`.
- Push workflow run `48982172696`: **success**.
- Pull-request workflow run `48982177713`: **success**.
- Both exact-head workflows completed successfully, including the Creator-context permission regression test, PostgreSQL integration, workspace build, isolated worker image/Compose validation, worker-container runtime smoke test, orchestrator health smoke test, and standalone worker startup/graceful-shutdown smoke test.
- Design PR #13 head: `2ff7007744463d93b46d3c6d2520a959127a7517`; pull-request workflow run `48982763861`: **success**. No push-event run was returned for this head.
- These CI results validate their respective exact PR heads only. They do not constitute independent security review, authenticated manual dashboard/API acceptance, production approval, or merge authorization.

## Documentation follow-up verification — 2026-12-12

- Runtime PR #14 exact head: `37be18f24ee95dbc99821aded802dc3a39c71cbb`.
- Push workflow run `48982960996`: **success**.
- Pull-request workflow run `48982966785`: **success**.
- Both exact-head workflows completed successfully, including workspace typecheck, orchestrator tests, PostgreSQL integration, workspace build, worker image/Compose validation, and worker runtime smoke checks.
- This is the latest recorded verification for PR #14 at the time of this update. It does not replace independent security review, authenticated manual dashboard/API acceptance, production approval, or merge authorization.


## Latest exact-head verification — 2026-12-12 (documentation evidence)

- Runtime PR #14 exact head: `bf1a45ac48b91430300e24711b01984e66324992`.
- Push workflow run `48983294421`: **success**.
- Pull-request workflow run `48983298957`: **success**.
- Both exact-head workflows completed successfully, including Prisma validation/migration, workspace typecheck, orchestrator tests, workspace build, isolated worker image build, Compose validation, worker-container runtime smoke test, orchestrator health smoke test, and standalone worker startup/graceful-shutdown smoke test.
- This evidence applies only to the exact head above. It does not constitute independent security review, final authenticated dashboard/API acceptance, production approval, or merge authorization.
- The worker Compose template accepts its database URL through the deployment environment. Production deployment must provision and supply the documented dedicated least-privilege worker role; the CI role-boundary test does not automatically configure production credentials.


## Latest exact-head verification — 2026-12-12 (role-boundary confirmation)

- Runtime PR #14 exact head: `c37eb09d3afa23c57780f87a9e93cfe802cc7fe1`.
- Push workflow run `48983756706`: **success**.
- Pull-request workflow run `48983761598`: **success**.
- Both workflows ran the full PostgreSQL-backed integration suite. The CI workflow explicitly sets `AICOMP_TEST_DB_ROLE_BOUNDARY=true`, enabling the least-privilege worker role integration test rather than skipping it.
- That test creates a temporary login role, grants only the documented worker table/column privileges, executes the allowlisted task, and asserts the role cannot update Creator records, change task ownership or payload, insert/delete tasks, update audit records, or create schemas. It also confirms the required task status updates and audit inserts succeed.
- This proves the documented privilege boundary against the CI PostgreSQL environment. It does not provision a production role or prove that a deployment is configured to use one; production must separately provision the dedicated role and supply its credential through the secret manager.
- Both workflows also passed Prisma validation/migration, typecheck, orchestrator tests, workspace build, worker image/Compose validation, worker-container runtime smoke test, orchestrator health smoke test, and standalone worker startup/graceful-shutdown smoke test.
- CI success remains separate from independent security review, final authenticated dashboard/API acceptance, production approval, and merge authorization.

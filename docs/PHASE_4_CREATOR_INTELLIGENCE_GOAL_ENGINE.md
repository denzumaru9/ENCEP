# Phase 4 — Creator Intelligence & Goal Engine

**Status:** Implementation complete; acceptance pending independent verification  
**Branch:** `phase-4/creator-intelligence-goal-engine`  
**Prerequisite:** Phase 3 — Creator Identity & Critical Security  
**Roadmap position:** Official Phase 4 of AIComp (31 phases, Phase 0–30)

## 1. Purpose

Give AIComp a durable, creator-owned understanding of the Creator's vision, goals, priorities, preferences, and operating constraints. The system must use this context to shape recommendations and future work plans instead of treating every request as isolated.

The target is to help the Creator build sustainable income and an AI-managed digital company, while supporting all Creator-defined goals. The implementation must be free/low-cost first and must not silently select paid providers or services.

This phase builds the Creator context and goal-management foundation. It does not claim that AIComp can autonomously execute real business operations; execution capabilities belong to later phases and remain subject to Creator authorization.

## 2. Priority hierarchy

1. **P0 — Creator Security:** Phase 3 authentication, ownership isolation, permission checks, auditability, and Emergency Stop remain mandatory.
2. **P1 — Creator Control:** the Creator owns and can inspect, change, pause, archive, or delete their goals and context. AIComp cannot grant itself permissions.
3. **P2 — Creator Intelligence:** context is structured, explainable, evidence-aware, and used to prioritize goals.
4. **P3 — Automation Readiness:** provide safe, bounded inputs for future planning and operations. No autonomous execution is enabled by this phase.

## 3. Scope and workstreams

### 4.1 Creator Profile & Vision
- Persist a Creator-owned profile containing vision, mission, operating principles, preferred language/time zone, and cost posture.
- Preserve the existing Creator identity fields; do not duplicate credentials or authentication data.
- Expose only the authenticated Creator's profile.
- Make profile fields editable and validate length, enum, and JSON bounds.

### 4.2 Goal Management & Prioritization
- Support multiple simultaneous Creator goals.
- Each goal has a title, description, desired outcome, category, priority, lifecycle status, optional target date, measurable success criteria, and optional progress note.
- Support create, read, update, archive, and reorder/prioritize operations.
- Reject invalid dates, oversized payloads, invalid enum values, and malformed success criteria.
- Prioritization is deterministic and explainable; it must not invent progress or claim an outcome is achieved without evidence.

### 4.3 Constraint Management
- Persist Creator-defined constraints, including budget/cost ceiling, time availability, resource limits, allowed operating domains, prohibited actions, and approval requirements.
- Distinguish explicit Creator constraints from inferred context. Inferred constraints must never silently become hard policy.
- Security and permission policy remain in Phase 3; this store cannot grant capabilities.

### 4.4 Creator Preference Memory
- Persist explicit, useful preferences with provenance, confidence, and timestamps.
- Support list, update, pin, and delete operations.
- Store minimal data. Do not store passwords, tokens, recovery codes, payment credentials, or other secrets.
- Inferred memories must be labeled as inferred and must not override explicit Creator instructions.
- Keep all records scoped by Creator ID.

### 4.5 Goal Context Assembly
- Produce a bounded, deterministic context snapshot for the Smart Intelligence Core containing the Creator profile, active goals, active constraints, and selected preferences/memories.
- Include provenance and timestamps for each item.
- Exclude archived/deleted data, secrets, and records belonging to other Creators.
- Respect explicit constraints and cost posture. Do not choose paid providers or paid services without explicit Creator approval.
- When material ambiguity exists, return a clarification requirement rather than guessing.

### 4.6 Autonomous Business Loop — readiness only
Define the future loop as:
**Understand goals → Discover opportunities → Evaluate value and risk → Propose products/services → Operate with approved permissions → Measure evidence → Improve.**

Phase 4 implements the Creator context and goal foundation only. Opportunity discovery, product creation, marketing, customer operations, financial analytics, and autonomous operation are later roadmap workstreams. Money movement, contracts, account ownership changes, and other high-impact actions always require explicit human control.

## 4. API and data boundaries

- All profile, goal, constraint, preference, memory, and context endpoints require a valid Phase 3 access token.
- Every database query and mutation must include the authenticated `creatorId`; never trust a Creator ID supplied by the browser.
- Apply the corresponding Creator permission check before access or mutation.
- Record create/update/archive/delete operations in the security audit log without logging secret values or full sensitive payloads.
- Responses use `Cache-Control: no-store`.
- Enforce request-body and field-size limits.
- Emergency Stop remains authoritative. Phase 4 must not introduce background execution or bypass the existing stop state.

## 5. Cost and autonomy policy

- Free/local-first architecture; paid providers and subscriptions are opt-in only.
- No automatic paid fallback.
- No real-money trading, transfers, purchases, or financial transactions.
- No signing contracts, accepting terms, publishing externally, or irreversible actions without explicit Creator approval.
- Recommendations must distinguish facts, assumptions, and unknowns.
- Progress and success are evidence-based; planned or simulated work is never described as completed.

## 6. Test strategy

### Unit tests
- Schema validation, field limits, date handling, and enum validation.
- Goal priority ordering is deterministic and explainable.
- Explicit constraints outrank inferred preferences.
- Inferred memories cannot override explicit Creator instructions.
- Context snapshots are bounded and exclude archived records and secrets.
- No cross-Creator reads or writes.
- Paid options are never selected implicitly.
- Missing or conflicting context requests clarification.

### Integration tests
- Authenticated CRUD for profile, goals, constraints, preferences, and memories.
- Unauthorized requests fail closed.
- Creator A cannot read, update, or delete Creator B's records, even when guessing record IDs.
- Every Creator context mutation and its success audit record are written in the same Prisma transaction; an audit-write failure rolls back the mutation.
- Emergency Stop and Phase 3 permissions remain effective.
- Context assembly only includes the requesting Creator's eligible records.
- Existing Phase 0–3 tests remain green.

## 7. Acceptance criteria

- [x] Phase 3 authentication and Creator ownership remain mandatory.
- [x] Creator can read and update a persistent profile and vision.
- [x] Creator can manage multiple goals and measurable outcomes.
- [x] Goal priorities and conflicts have deterministic, explainable handling.
- [x] Creator constraints are stored with explicit/inferred provenance.
- [x] Preferences and memories are Creator-scoped, inspectable, editable, and deletable.
- [x] No secrets are stored in preference memory.
- [x] Context assembly is bounded, provenance-aware, and isolated by Creator.
- [x] Explicit instructions outrank inferred context.
- [x] No paid provider/service or external action is enabled implicitly.
- [x] Audit logs cover context mutations without leaking sensitive values.
- [x] Tests cover validation, ownership isolation, permissions, and context assembly.
- [x] Workspace typecheck, tests, build, migrations, and health checks pass in CI.
- [x] Documentation clearly states what is implemented and what remains future work.

## 8. Explicit non-goals

- Real AI provider/runtime implementation.
- Shell, filesystem, browser, or external tool execution.
- Autonomous business operations or agent scheduling.
- Opportunity discovery, marketing campaigns, customer messaging, or product publishing.
- Financial transactions, trading, transfers, purchases, or contract execution.
- Public registration, public Orchestrator exposure, or production deployment.
- Automatic merge or deployment.

## 9. Implementation sequence

1. Audit current Creator/auth/permission/schema contracts and identify extension points.
2. Add versioned shared contracts and validation schemas for profile, goals, constraints, preferences, and memory.
3. Add Creator-owned persistence models and additive Prisma migration.
4. Implement a Creator context service with deterministic prioritization and bounded context assembly.
5. Add authenticated HTTP endpoints with permission checks, strict validation, audit logging, and no-store responses.
6. Add unit and integration tests for CRUD, isolation, precedence, and audit behavior.
7. Add concise API/operations documentation and run full CI.
8. Review Phase 3 prerequisite/security findings; do not merge Phase 4 if critical/high security issues remain unresolved.

## Verification snapshot (2026-12-11)

Latest full CI: [#201 — success](https://github.com/denzumaru9/AIComp/actions/runs/48785417721), head commit `d2e18ad92c624e613eb868e4241d724e1bd7b590`.

- Prisma client generation and schema validation: passed.
- Workspace typecheck: passed.
- Orchestrator tests: **87 passed across 14 test files**.
- Workspace build: passed.
- All 7 database migrations deployed successfully in the CI database, including Phase 4.
- Orchestrator health smoke test in Mock mode: passed.
- Creator ownership tests cover profile scoping, goal/constraint/preference/memory mutations, guessed cross-Creator IDs, preference composite identity, and Creator-scoped context queries.
- HTTP boundary tests cover authenticated Creator derivation, read permission checks, unauthenticated rejection, disallowed Origin rejection, and oversized request rejection.
- Mutation validation rejects unknown constraint, preference, and memory fields before database access.
- Credential-like memory filtering checks labeled secrets and common token-shaped values. This is a defensive filter, not a substitute for never submitting secrets to Creator context.

Still not verified: real-browser end-to-end flows for login/refresh cookies and CSRF, multi-client Emergency Stop behavior, and independent Phase 3 security review. These remain explicit release gates; the current CI has no browser E2E runner. Phase 4 must not be called production-ready until these are independently verified.

### Acceptance handoff checklist (not a claim of completed E2E)

Run against a non-production test deployment with two separate Creator accounts and isolated browser contexts:

1. Sign in as Creator A; verify the access credential is not readable by page JavaScript and the refresh cookie has the expected HttpOnly, Secure (HTTPS), and SameSite attributes.
2. Refresh the session; verify the old refresh token cannot be replayed and the new session remains authenticated.
3. Submit a state-changing request from an untrusted Origin; verify it is rejected and no Creator data changes.
4. Open the Creator Intelligence panel; create, edit, archive, and delete a test goal, then update profile, constraints, preferences, and memories; reload and verify persistence.
5. Sign in as Creator B in a separate browser context; attempt to access Creator A records by guessed IDs; verify no data is disclosed or changed.
6. Open two authenticated sessions for Creator A; trigger Emergency Stop in one and verify the other cannot continue protected session actions until the owner explicitly resumes.
7. Inspect audit records; confirm mutation events are present and contain no passwords, tokens, recovery codes, or full sensitive payloads.

Record browser, commit SHA, test account identifiers (non-secret aliases only), results, and evidence for each step. Do not use production accounts or real secrets. These steps require a real browser and controlled test environment; a written checklist is not equivalent to passing E2E tests.

## 10. Relationship to the earlier mistaken PR

The separate branch `phase-4/real-ai-execution-runtime` and PR #4 are not the official Phase 4 in the roadmap. They are not a prerequisite for this work and must not be merged as Creator Intelligence & Goal Engine. This branch is the correctly scoped official Phase 4 and is stacked on the Phase 3 branch.

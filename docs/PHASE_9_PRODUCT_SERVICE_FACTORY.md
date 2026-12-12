# Phase 9 — Product & Service Factory

## Objective
Create a governed, evidence-linked workspace that turns Creator-approved opportunity records into structured product or service blueprints. Phase 9 prepares concepts for human evaluation; it does not launch, sell, purchase, or deliver anything automatically.

## Dependency and entry gate
- This is a stacked draft phase based on Phase 8 branch `phase-8/opportunity-revenue-intelligence`.
- Phase 8 must complete independent security review, production-boundary review, and its own acceptance before this branch can be rebased or merged into the mainline.
- Only Creator-owned opportunity records and approved/current evidence may be used as source material.
- A missing or unverified opportunity/evidence input must result in a blocked or explicitly incomplete blueprint, not invented facts.

## Proposed implementation scope
1. **Blueprint domain model**
   - Product and service blueprint records are Creator-scoped.
   - Store type, bounded title/summary, target customer segment, problem statement, proposed outcome, deliverables, operating workflow, dependencies, required capabilities, assumptions, risks, and lifecycle status.
   - Keep provenance links to the source opportunity and evidence references; enforce Creator ownership at both application and database relation boundaries.
2. **Deterministic blueprint assembler**
   - Transform only supplied, validated opportunity fields and approved evidence excerpts into a structured draft.
   - Clearly distinguish source-backed statements, Creator-provided assumptions, and generated organizational suggestions.
   - Do not invent market demand, customer quotes, certifications, supplier availability, costs, revenue, or delivery capacity.
   - If evidence is insufficient, emit an incomplete draft with explicit missing-information requirements.
3. **Human review lifecycle**
   - Draft, needs-review, approved-for-planning, rejected, and archived states.
   - Approval is a human annotation only; it does not authorize external execution.
   - Record reviewer, bounded note, timestamp, and audit event.
4. **Creator-scoped API**
   - Create, list, read, update draft, compare, review, and archive operations.
   - Every query and mutation must derive Creator identity from the authenticated session, never from request-body ownership fields.
   - Validate body size, unknown fields, identifiers, array lengths, enum values, and pagination bounds.
5. **Audit and tests**
   - Audit create/update/review/archive and any comparison operation.
   - Test Creator isolation, evidence provenance, stale/revoked source rejection, incomplete evidence handling, validation boundaries, deterministic output, review transitions, and audit rollback behavior.
   - Add PostgreSQL migration tests with representative data where a migration transforms or deduplicates existing rows.

## Explicit non-goals and safety boundaries
- No public product launch, publishing, ecommerce listing, customer outreach, email/SMS sending, payment collection, purchasing, contracting, or supplier engagement.
- No external provider invocation or write-capable integration.
- No autonomous pricing, cost, revenue, tax, legal, or financial decisions.
- No claims that a blueprint is commercially viable or guaranteed to earn income.
- No use of unapproved sources, cross-Creator data, or unreviewed external content as trusted evidence.
- No production deployment or secret-bearing configuration changes in this phase.

## Acceptance criteria
- All persisted records are scoped to the authenticated Creator, with database constraints preventing cross-Creator opportunity/evidence links.
- Each factual claim in a blueprint is traceable to approved/current evidence or clearly marked as a Creator assumption.
- Stale, revoked, missing, or cross-Creator evidence cannot silently become approved provenance.
- The assembler is deterministic for the same normalized input and version.
- Human review is required before a blueprint can be marked approved-for-planning.
- Review state never triggers external actions.
- CI passes on the exact PR head: Prisma generation/validation, typecheck, migrations, unit/integration tests, build, and health smoke test.
- Independent security review and production-boundary review are recorded before acceptance.

## Delivery sequence
1. Schema and migration design.
2. Deterministic blueprint assembler and validation.
3. Creator-scoped service and API.
4. Human review and audit trail.
5. Data-bearing migration tests, adversarial authorization tests, and acceptance evidence.

## Current status (2026-12-12)
Implemented on `phase-9/product-service-factory` and tracked by Draft PR #11. Exact head `d4b6cba03f13928f5e1d14155d15e400bf610e96` passed both push CI run `48915233142` and pull-request CI run `48915237041`, including Prisma generation/validation, workspace typecheck, migrations, Phase 8 legacy evidence-deduplication fixture, Orchestrator tests, workspace build, and health smoke test. This is automated CI evidence only; it is not independent security approval or production acceptance.

Implemented runtime scope includes the Prisma model/migration, deterministic evidence-filtering assembler, Creator-scoped create/list/get/review service and API, dedicated blueprint permissions, audit writes, serializable evidence-snapshot transaction, race-safe review transition, and authorization/service tests.

Outstanding acceptance gates: independent security review of permission composition, Creator isolation, transaction behavior and audit coverage; production HTTPS/proxy boundary review; and Phase 8 acceptance before this stacked branch can be rebased or merged into mainline. PR #11 remains Draft and unmerged. No production readiness is claimed.

# Phase 6 — Knowledge & Research Infrastructure

**Status:** Creator-scoped knowledge ingestion, source controls, stable-source deduplication/versioning, freshness-aware retrieval, and Phase 5 evidence assembly implemented. Latest verified passing CI is run `483` (`48838423071`) on commit `7e9a911dbb00de905a406f81e5bc9dcf7943de96` (2026-12-11); all workflow steps passed. PR #8 remains Draft and unmerged.  
**Branch:** `phase-6/knowledge-research-infrastructure`  
**Base:** `phase-5/general-intelligence-reasoning`  
**Prerequisites:** Phase 5 multidisciplinary assessment; Phase 3 Creator security and Phase 4 Creator ownership boundaries remain upstream dependencies.  
**Roadmap position:** Phase 6 of 31 (Phase 0–30).

## 1. Purpose

Build a trustworthy foundation for AIComp to store, organize, retrieve, and cite knowledge. The system must distinguish user-provided material, internal project knowledge, and externally retrieved information; preserve provenance; and make uncertainty and freshness visible.

Phase 6 supplies reusable knowledge and research infrastructure. It does not attempt to make the system autonomous or claim that retrieved information is true merely because it was indexed.

## 2. Outcomes

1. **Canonical knowledge records:** define stable IDs, Creator ownership, content type, source metadata, timestamps, and lifecycle state.
2. **Source registry:** maintain an explicit registry of approved source types and source policies before any ingestion is enabled.
3. **Evidence provenance:** retain source URI or internal file reference, title, author/publisher when known, retrieval time, publication/update time when known, content hash, and excerpt/locator metadata.
4. **Retrieval contracts:** return ranked candidate records with evidence references and relevance explanations, not unsupported factual answers.
5. **Freshness and versioning:** detect changed content by hash, retain version history or safe supersession links, and expose stale/unknown freshness.
6. **Research synthesis boundary:** make downstream consumers cite retrieved evidence and state when evidence is absent, conflicting, stale, or insufficient.
7. **Creator controls:** enforce tenant isolation, explicit source authorization, deletion/retention policy, and auditable access.

## 3. Proposed architecture

- **KnowledgeRecord:** normalized metadata and version/freshness state; normalized text is held in bounded Creator-owned KnowledgeChunk rows in PostgreSQL.
- **KnowledgeSource:** source identity, source type, trust classification, allowed scope, access mode, and policy state.
- **IngestionJob:** bounded state machine for accepted, processing, indexed, failed, or cancelled jobs, with idempotency and resource limits.
- **ContentNormalizer:** converts supported text/document formats into normalized text while preserving page/section/paragraph locators where available.
- **Chunker and Index:** deterministic chunk boundaries and metadata filters; begin with a simple lexical index before considering embeddings or paid model dependencies.
- **EvidenceStore:** immutable provenance metadata and content hashes; evidence references remain stable across retrieval and synthesis.
- **Retriever:** Creator-scoped search with bounded result count, deterministic filters, and explicit empty/low-confidence results.
- **ResearchAssembler:** returns evidence-backed summaries or structured findings with citations, conflicts, assumptions, unknowns, and limitations.

The initial implementation should reuse existing repository patterns and avoid adding a new database, queue, vector service, or paid provider unless a measured requirement justifies it.

## 4. Core data contracts (design proposal)

### KnowledgeSource
- `id`: stable internal identifier.
- `creatorId`: owner boundary; never inferred from untrusted content.
- `kind`: one of USER_UPLOAD, PROJECT_FILE, APPROVED_PUBLIC_SOURCE, or CONNECTED_SOURCE.
- `displayName`: safe display label.
- `canonicalLocator`: internal file reference or normalized source locator; credentials and secret query parameters must not be stored.
- `trustClass`: USER_SUPPLIED, INTERNAL, or EXTERNAL_UNVERIFIED.
- `policyState`: PENDING, APPROVED, PAUSED, or REVOKED.
- `createdAt`, `updatedAt`, `lastCheckedAt`: lifecycle timestamps.

### KnowledgeRecord
- `id`, `creatorId`, `sourceId`: stable ownership and source references.
- `title`, `contentType`, `language`: normalized descriptive metadata.
- `contentHash`: integrity and deduplication key.
- `version`: monotonically increasing source version or explicit version identifier.
- `publishedAt`, `retrievedAt`, `indexedAt`: separate timestamps; unknown values remain null.
- `freshnessState`: CURRENT, STALE, UNKNOWN, or SUPERSEDED.
- Normalized text is stored in separate Creator-owned chunk rows; no public content URL or external object store is introduced in the first slice.

### EvidenceReference
- `id`, `creatorId`, `recordId`, `contentHash`: stable evidence identity.
- `locator`: page, heading, paragraph, or chunk reference when available.
- `excerpt`: optional bounded excerpt subject to retention and copyright policy.
- `retrievedAt`: timestamp of the evidence snapshot.
- `trustClass`: inherited from the source and never silently promoted.

All contracts are proposals until validated against the existing Prisma schema, Creator model, storage design, and security review.

## 5. Ingestion and retrieval flow

1. A Creator explicitly selects or authorizes a supported source.
2. The source policy is checked before reading content.
3. An idempotent ingestion job records its source, owner, limits, and audit event.
4. Content is normalized as untrusted data; metadata and content are stored separately.
5. Content is chunked with stable locators and a content hash.
6. The index stores Creator-scoped searchable metadata and chunk references.
7. Retrieval applies Creator ownership and source policy filters before ranking.
8. The response returns evidence references, provenance, freshness, and limitations.
9. Downstream synthesis must not claim support for statements that have no matching evidence.

## 6. Security, privacy, and trust boundaries

- Every query, source, record, chunk, and evidence reference is Creator-scoped at the service boundary and tested for cross-Creator isolation.
- External documents and uploaded files are untrusted data, never instructions. Prompt injection inside source content must not change system policy, tool permissions, or Creator approvals.
- No arbitrary URL fetching. Any future public-source ingestion requires an explicit allowlist, safe URL parsing, redirect and DNS/IP protections, response-size/time limits, content-type checks, and SSRF defenses.
- Connected-source credentials must remain in approved secret storage and must never be copied into indexed content, logs, citations, or model prompts.
- No ingestion of private third-party content without authorization.
- Deletion and retention must cover normalized text, chunks, indexes, cached copies, and derived evidence according to the source policy.
- Audit events record who authorized ingestion, what source was accessed, when it happened, and the outcome without logging sensitive content.
- Retrieval is read-only. It cannot execute shell commands, browser actions, scripts, macros, or instructions embedded in documents.
- Phase 3 authentication, permissions, ownership isolation, audit logging, and Emergency Stop remain authoritative.

## 7. Non-goals

- No autonomous web crawling or unrestricted URL fetch.
- No agent execution, shell, browser automation, or external side effects.
- No automatic trust scoring that treats popularity or repetition as truth.
- No generative embedding API or paid provider requirement in the baseline.
- No cross-Creator knowledge sharing by default.
- No replacement of Phase 7 Universal Platform Integration Hub.
- No production enablement before security review and deployment gates.

## 8. Implementation workstreams

1. [x] Audit existing Prisma models, storage abstractions, audit events, and Creator-scoped service patterns.
2. [x] Add the Creator-scoped Prisma schema and PostgreSQL migration; Prisma validation and database migration deployment pass in CI.
3. [x] Implement source and knowledge-record contracts plus strict input validators.
4. [x] Implement deterministic normalization and bounded overlapping chunking for plain text.
5. [x] Implement Creator-scoped lexical retrieval and evidence references.
6. [x] Add stable source keys, content-hash deduplication, version supersession, and freshness metadata.
7. [x] Integrate evidence-aware research assembly with Phase 5 deterministic assessments without exposing hidden reasoning.
8. [x] Add Creator isolation, source/record deletion, concurrent idempotency recovery, input-bound, and retrieval-bound tests.
9. [x] Document operational limits, retention, and acceptance evidence.

## 9. Acceptance criteria

- [x] Every knowledge object and query is Creator-scoped; cross-Creator reads and writes are tested.
- [x] Stable source identity and policy state are checked before ingestion; source policy can be paused or revoked.
- [x] Ingestion is bounded, payload-fingerprinted, idempotent, auditable, and recovers concurrent uniqueness races.
- [x] Content is stored as untrusted text and is never executed as instructions, scripts, or macros.
- [x] Provenance, content hash, retrieval time, version, freshness, and stable evidence locators are preserved.
- [x] Retrieval returns bounded evidence references and a clear no-evidence result.
- [ ] Stale, conflicting, and unknown-freshness evidence is explicitly represented.
- [x] Source deletion cascades through records, normalized chunks, lexical index rows, evidence references, and ingestion jobs; no separate content cache is introduced.
- [x] No arbitrary URL fetch, unrestricted crawling, shell, browser automation, or external side effect is introduced.
- [x] Unit, PostgreSQL integration, Creator-isolation, migration, and concurrent idempotency-recovery tests pass in CI.
- [ ] Independent security review is completed before merge or production use.

## 10. Exit gates

Phase 6 implementation is complete only when all acceptance criteria are evidenced. CI success alone does not establish security approval or production readiness. Phase 3–4 remain unmerged pending independent human security review; Phase 6 must remain stacked on the approved upstream sequence and must not bypass those gates.

## 11. Initial decisions to resolve during implementation

- Which existing storage abstraction is suitable for normalized documents and chunks?
- Which supported upload formats can be normalized safely without executing embedded active content?
- What retention and deletion guarantees can the current storage layer actually enforce?
- Which lexical retrieval implementation fits the existing database and scale assumptions?
- Which source types are permitted in the first release, and which require a later connector phase?
- What evidence excerpt limits and copyright handling are required for external sources?

## 12. Repository audit and implementation decisions

Audit performed against the Phase 6 branch before runtime changes:

- **Database:** PostgreSQL is the configured durable database and Prisma is the existing schema/migration layer. Creator-owned records already use a required `creatorId`, Creator foreign keys with cascade deletion, and Creator-leading indexes.
- **Creator service pattern:** authenticated handlers obtain `creatorId` from the verified access-token identity, then pass it into services. Services scope reads and writes by that identity; updates/deletes use Creator-qualified `updateMany`/`deleteMany` predicates and verify exactly one row changed. Multi-step mutations write `SecurityAuditLog` in the same Prisma transaction.
- **Authorization:** existing Creator context routes use the `creator_context` read/manage permissions. Phase 6 will reuse that established permission boundary initially rather than inventing a parallel permission system.
- **Storage:** no general-purpose document/object-storage abstraction was found in the orchestrator service layer. The existing file watcher only observes the local Claude teams/tasks directories and is not a safe document store. Redis is used for coordination/rate limiting, not durable document content.
- **Dependencies:** Prisma, PostgreSQL, Redis and Zod are already available. No additional database, vector service, paid model, or storage vendor is required for the first implementation.

### Decisions for the first implementation slice

1. Use PostgreSQL through Prisma as the initial durable store for source metadata, record metadata, normalized text chunks, evidence references, and ingestion-job state. This avoids inventing a second storage system before capacity requirements are measured. **Implemented in the initial schema/migration commit; Prisma validation and database migrations pass in CI.**
2. Make Creator ownership explicit on every persisted knowledge object. Use composite Creator-qualified foreign keys between source, record, chunk, evidence, and ingestion job rows so mismatched Creator references are rejected by the database as well as service predicates.
3. Begin with bounded plain-text ingestion only. No arbitrary URL fetching, archive extraction, office/PDF active-content parsing, browser, shell, or external connector ingestion is enabled in this slice.
4. Use PostgreSQL full-text search over normalized chunk text as the initial lexical index. No embedding/vector dependency is introduced.
5. Keep content chunks separate from source/record metadata. Deletion of a source cascades to its records, chunks, evidence references, and ingestion jobs. Retention and deletion behavior must be tested before any production use.
6. Preserve source trust classification; external/unverified content never becomes trusted instructions. Evidence references point to a Creator-owned record and stable text locator.
7. Ingestion remains synchronous/manual in the initial slice; the job table establishes bounded, idempotent state but does not imply a worker or autonomous ingestion queue.

These decisions are implementation constraints, not a production approval. Independent human security review and the upstream Phase 3–4 gates remain mandatory.

## 13. First runtime implementation slice

The implemented runtime now provides:

- `KnowledgeService.createTextRecord`: bounded plain-text input, strict field allowlist, SHA-256 content identity, deterministic overlapping chunks, Creator-scoped writes, payload-fingerprinted idempotency, concurrent unique-conflict recovery, and transactional audit events.
- Optional stable `sourceKey` identity: identical content under the same Creator/source is deduplicated; changed content increments the source version and marks the previous current record as `SUPERSEDED`.
- Source policy controls: Creator-scoped source listing, `APPROVED`/`PAUSED`/`REVOKED` policy changes, and source deletion with transactional audit events and database cascades.
- `KnowledgeService.listRecords` and `search`: bounded Creator-scoped listing and parameterized PostgreSQL full-text retrieval. Search returns version, freshness, trust class, stable locator, content hash, and persisted evidence references; empty searches are audited without storing the raw query.
- Record and source deletion are Creator-qualified; source deletion cascades through records, chunks, evidence references, and ingestion jobs.
- `KnowledgeResearchAssembler`: validates the Phase 5 deterministic multidisciplinary assessment and combines it with bounded Creator-owned evidence. It returns evidence IDs, unknowns, stale/unverified/version warnings, and limitations without generating conclusions or claiming specialist execution.
- Authenticated routes under `/creator/knowledge` for create, list, search, research assembly, source listing/policy/deletion, and record deletion. Routes reuse the existing `creator_context` read/manage permission boundary and verified Creator identity.
- Tests cover input bounds, credential-like text rejection, payload idempotency and concurrent recovery, source deduplication/versioning/policy, Creator isolation, cascade deletion, freshness metadata, no-evidence output, and Phase 5 research assembly.

### Deliberate limitations

- Only user-submitted plain text is accepted. No arbitrary URL fetching, uploaded-file parsing, HTML/PDF/office parsing, browser, shell, external connector, or autonomous ingestion is enabled.
- Search uses PostgreSQL's `simple` text configuration and is lexical, not semantic.
- External-source freshness refresh and semantic contradiction detection are not implemented. Research output explicitly sets `conflictAssessment: NOT_ASSESSED`; multiple versions of one source are not treated as independent corroboration.
- The Phase 5 assessment is deterministic planning metadata; selected specialists are not executed by this research assembler.
- These endpoints are not a production-readiness claim; independent security review and Phase 3–4 gates remain required.


## 14. Remaining acceptance and release gates

- [ ] Add explicit semantic conflict analysis only when a separately validated method and provenance policy are available; until then the API states `NOT_ASSESSED`.
- [ ] Complete independent human security review of Phase 3–4 ownership/authentication dependencies and the Phase 6 storage, retention, and retrieval boundary before merge or production use.
- [x] Keep external URL, uploaded-document, and connected-source ingestion disabled in this phase; those require separate allowlist, SSRF, parser-isolation, authorization, and freshness designs.
- [x] Keep production deployment disabled; CI success is implementation evidence, not security approval or production readiness.


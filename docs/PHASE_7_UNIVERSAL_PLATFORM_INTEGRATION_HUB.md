# Phase 7 — Universal Platform Integration Hub

**Status:** Governance foundation implemented: capability registry, fail-closed policy, Creator-owned non-secret connections, audited lifecycle, one-time approval primitives, canonical request binding, and preparation-only invocation gateway. No provider credentials, OAuth flows, live connector calls, or external side effects are enabled. Latest verified pre-sync CI #478 passed on `0c19669ff89096f0f116fb7a795b4957da956e8c`; branch ancestry has since been synchronized with Phase 6. PR CI #48838731376 is still in progress on synchronized/documentation head `a0504d98f056c0ad746adb16bc141c86b00244cb`; do not treat it as passed until GitHub reports completion. Phase 7 is not implementation-complete or production-ready.
**Branch:** `phase-7/universal-platform-integration-hub`
**Base:** `phase-6/knowledge-research-infrastructure`
**Prerequisites:** Phase 6 provenance/evidence contracts; Phase 3 Creator identity, authorization, audit, and Emergency Stop; Phase 4 Creator ownership boundaries.
**Roadmap position:** Phase 7 of 31 (Phase 0–30).

## 1. Purpose

Provide one governed integration layer through which AIComp can eventually connect Creator-authorized external platforms. The hub must standardize provider discovery, capability descriptions, connection lifecycle, permission scopes, health, rate limits, audit, and safe invocation without allowing any provider to bypass Creator security controls.

The integration hub is infrastructure, not permission to execute arbitrary actions. Each provider and each capability must be explicitly registered, reviewed, scoped, and enabled.

## 2. Initial slice and non-goals

The current implementation establishes the registry and fail-closed policy, Creator-owned non-secret connection metadata, audited persistence, and authenticated management endpoints. It does not yet enable OAuth, provider credentials, live provider calls, or external side effects.

Not enabled in this slice:
- OAuth authorization, token exchange, refresh, or credential persistence.
- Real provider SDKs, external API requests, webhooks, polling, or scheduled sync.
- Arbitrary HTTP requests, generic URL fetch, browser automation, shell, or dynamic code loading.
- Write-capable actions, financial actions, account changes, publishing, messaging, or irreversible operations.
- Storage of provider secrets in PostgreSQL, Redis, logs, audit payloads, browser storage, or knowledge records.

No external side effects are performed by the initial slice.

## 3. Core architecture

### 3.1 Provider catalog

A provider definition is reviewed static metadata:
- stable provider ID and display name;
- provider category and documentation URL;
- supported authentication class (descriptive only in the initial slice);
- declared capability IDs;
- status: proposed, reviewed, enabled, paused, or retired;
- data handling and retention notes;
- owner/reviewer and version.

Provider metadata is not executable code and must not contain credentials.

### 3.2 Capability registry

Every capability declares:
- stable capability ID and provider ID;
- read or write classification;
- exact input/output schema and maximum payload sizes;
- required permission scopes;
- risk tier and whether human confirmation is required;
- rate/concurrency limits;
- timeout and retry policy;
- idempotency behavior;
- audit event requirements;
- whether the operation can be reversed.

Unknown capabilities are denied by default. No generic `request(url, method, body)` capability is permitted.

### 3.3 Connection lifecycle

Future Creator-owned connection records may contain provider ID, Creator ID, non-secret account label, granted scope names, lifecycle state, timestamps, and credential-reference metadata. They must never contain raw access tokens, refresh tokens, client secrets, authorization codes, or private keys.

Implemented metadata lifecycle states: pending, connected, paused, revoked, and expired. Every persisted transition is Creator-scoped and audited in the same database transaction. Revocation is terminal in the metadata state machine. Because no credentials or live invocation exist yet, credential invalidation and immediate provider-side revocation remain future work.

### 3.4 Credential boundary

Secrets must be held by a dedicated secret-management boundary, not application tables or client code. The hub may receive only opaque secret references from that boundary. Secret values must not be returned to the dashboard, included in prompts, indexed by Phase 6, or written to logs/audit events.

Before any OAuth implementation, define state/nonce validation, PKCE where supported, exact redirect URI allowlists, CSRF protection, replay protection, scope minimization, token rotation, revocation, encryption-at-rest, key rotation, and incident response.

### 3.5 Invocation gateway

All future calls pass through one server-side gateway:
1. authenticate the Creator using the existing verified identity;
2. authorize the exact provider and capability;
3. verify the connection is active and scopes cover the capability;
4. validate the input against the capability schema and limits;
5. check rate limits, idempotency, confirmation, and Emergency Stop;
6. resolve secrets only inside the credential boundary;
7. execute a provider-specific adapter with strict timeout and response-size limits;
8. redact sensitive output, persist the audit outcome, and return a bounded result.

A provider adapter cannot select its own Creator identity, bypass authorization, or invoke another provider's capability.

## 4. Security and trust requirements

- Creator isolation applies to provider records, connections, capability invocations, results, and audit records.
- Creator identity comes only from the verified access token; never from request body, query parameters, provider payload, or callback state alone.
- Default deny for unknown provider IDs, capability IDs, scopes, and connection states.
- No cross-Creator connection sharing unless a future explicit sharing model is independently reviewed.
- External provider data is untrusted input. It cannot alter system policy, permissions, tool selection, or approval state.
- Enforce outbound destination allowlists and SSRF protections before any network adapter is introduced.
- Bound request/response bytes, timeouts, retries, concurrency, pagination, and rate limits.
- Treat webhook signatures, replay windows, event deduplication, and delivery ordering as mandatory before webhook ingestion.
- Log metadata and outcomes, not tokens, secrets, full private payloads, or sensitive query strings.
- Emergency Stop must block new invocations and provide bounded cancellation behavior for in-flight work.
- Read and write capabilities are separate. Write capabilities require explicit scope and human confirmation by default.
- Financial transfers, trading, purchases, account deletion, and other high-impact or irreversible operations remain out of scope for autonomous execution.

## 5. Integration lifecycle

1. Propose a provider and document its API, data categories, terms, scopes, and threat model.
2. Review provider metadata and capability schemas.
3. Implement a provider-specific adapter behind the invocation gateway.
4. Complete mock contract tests and negative authorization tests.
5. Add secret-management and OAuth flows only after a separate security design/review.
6. Enable read-only capabilities for a limited test cohort.
7. Add write capabilities individually with explicit confirmation and rollback/recovery analysis.
8. Monitor audit events, provider errors, rate limits, and revocation behavior.

## 6. Implementation workstreams

- [x] Define provider catalog, capability, connection lifecycle, credential, and invocation boundaries.
- [x] Define default-deny behavior, Creator isolation, audit, Emergency Stop, and untrusted-provider-data rules.
- [x] Separate read-only from write-capable operations and set human confirmation as the default for writes.
- [x] Implement a static provider/capability registry with strict schemas and deterministic tests.
- [x] Implement a pure fail-closed invocation policy covering Creator ownership, connection state, explicit Creator permission, Emergency Stop, exact scopes, write confirmation, and critical-risk denial.
- [x] Add a pure connection-metadata allowlist and lifecycle state machine with Creator-match checks, terminal revocation/expiry, idempotent transitions, and deterministic tests.
- [x] Persist Creator-scoped non-secret connection metadata with transactional audit and Creator-scoped lifecycle operations.
- [ ] Add a dedicated secret-management interface; no raw secret persistence.
- [ ] Add OAuth state/nonce/PKCE and callback security tests before enabling any OAuth provider.
- [x] Add a preparation-only fail-closed invocation gateway that resolves server-owned registry metadata, validates bounded input, and applies the pure authorization policy. Execution, quotas, idempotency, and invocation audit remain future work.
- [ ] Add provider-specific read-only adapters and mock contract tests.
- [ ] Add webhook verification, replay protection, and bounded event ingestion only for providers that require it.
- [ ] Add write-capable adapters individually with explicit confirmation and human review.

## 7. Implemented registry and authorization-policy slices

The current code adds `ProviderCapabilityRegistry` as a static metadata-only catalog. It validates provider/capability identifiers, uniqueness, HTTPS documentation links, scope syntax, risk/access classification, bounded payload sizes, timeouts, retries, concurrency, and rate limits. Capability input and output are validated with strict Zod schemas and JSON byte limits. Returned metadata uses defensive copies. Write capabilities must require human confirmation; critical capabilities cannot be enabled through this static registry.

Invocation lookup additionally requires both the provider status and the individual capability to be explicitly `enabled`; a proposed, paused, or retired provider cannot yield an invocable capability. The default GitHub repository-metadata capability is **proposed and disabled**. It is only a contract example: there is no SDK, token, credential storage, HTTP client, invocation route, or external request. Unit tests cover unknown IDs, malformed/oversized data, duplicate IDs, provider binding, write confirmation, critical capability enablement, HTTPS documentation URLs, defensive copies, and JSON serialization failures.

A separate pure policy function (`evaluateProviderInvocation`) fails closed unless the verified Creator context matches the connection owner, provider and capability are enabled, the connection is active, Creator permission is explicitly allowed, Emergency Stop is off, all declared scopes are granted, and any required human confirmation has been validated by the caller. It also rejects critical-risk capabilities and write-capability definitions that omit mandatory confirmation. The policy performs no database access, secret resolution, or external calls. The confirmation flag is a trusted gateway input, not a substitute for implementing fresh, Creator- and capability-bound approval records. `ProviderInvocationGateway.prepare` now resolves provider/capability definitions only from the server-owned registry, refuses unknown or disabled capabilities, validates input against the capability schema and byte limit, then evaluates the policy. An allowed result is explicitly marked `execution: 'not_started'` and returns only bounded execution metadata; there is no adapter interface, secret resolution, network call, retry loop, rate limiter, or side effect. Tests cover disabled providers/capabilities, malformed input, cross-provider capability IDs, Creator mismatch, and Emergency Stop.

A pure connection lifecycle module validates a strict non-secret metadata allowlist (`creatorId`, provider ID, account label, granted scopes, and lifecycle status) and rejects additional fields such as token/secret values. Its transition function checks the acting Creator against the connection owner, validates timestamps, supports idempotent repeated transitions, and makes revoked/expired states terminal. The Prisma model persists only this non-secret metadata. `ProviderConnectionService` performs Creator-scoped create/list/status-transition/revoke operations and writes audit events transactionally. Authenticated HTTP endpoints are exposed under `/creator/integrations/connections`; reads require `integration:read`, while mutations require `integration:manage`. The public PATCH route may pause or expire a connection but cannot mark it `connected`; that state must be established only by a future trusted provider-verification/OAuth callback. These endpoints manage metadata only and do not perform OAuth, credential exchange, provider API calls, or other external effects.

## 8. Acceptance criteria

- [x] Unknown providers and capabilities are denied by the registry; pure policies cover connection state, Creator permission, Emergency Stop, scope matching, confirmation gates, metadata allowlisting, and lifecycle transitions.
- [x] Add a Creator-owned provider connection metadata model and migration with Creator-leading uniqueness/indexes, cascade ownership, scopes, and lifecycle timestamps; no credential/token columns.
- [x] Add transactional Creator-scoped create/list/status-transition/revoke service operations with audit events in the same transaction.
- [x] Add PostgreSQL integration coverage for Creator isolation, secret-field rejection, duplicate connections, lifecycle transitions, revocation, audit events, and cascade deletion.
- [x] Wire authenticated HTTP endpoints for connection listing, creation, lifecycle updates, and revocation, guarded by dedicated `integration:read` / `integration:manage` permissions.
- [x] No secret value is stored in the new provider-connection table or returned by its management API; the schema has no token/secret columns and request fields are strictly allowlisted. (Broader future secret-management and logging review remains required.)
- [ ] Provider adapters cannot bypass the invocation gateway or choose a Creator identity. (No adapters are registered yet.)
- [ ] Request/response size, timeout, retry, concurrency, and rate limits are enforced during actual execution. The preparation boundary validates input size and carries bounded execution metadata only.
- [ ] Emergency Stop blocks new invocations and safely handles in-flight operations.
- [ ] Read-only and write-capable permissions are distinct; writes require explicit human confirmation.
- [ ] External provider content is treated as untrusted data.
- [ ] Revocation and deletion prevent further access and honor credential invalidation/retention policy.
- [ ] Unit, integration, authorization, cross-Creator, replay, and failure-mode tests pass in CI.
- [ ] Independent security review is completed before enabling OAuth, external network access, write capabilities, merge, or production use.

## 9. Exit and release gates

This document is an architecture baseline, not a working integration platform. Phase 7 must not be marked implementation-complete until its acceptance criteria are implemented and verified. CI success is not security approval.

Phase 3–4 remain unmerged pending independent human security review. Phase 7 must remain stacked on Phase 6 and must not merge around upstream review gates. No production deployment or real external connector activation is authorized by this phase.


## 7.1 One-time Creator-bound approval records

The current follow-on slice adds `ProviderInvocationApproval`, linked to both the owning Creator and the exact ProviderConnection through a composite ownership relation. Each record binds one capability ID and a server-computed canonical request hash, stores only a SHA-256 hash of a random one-time bearer token, and has a short expiry (30 seconds to 10 minutes) plus a nullable consumption timestamp. Approval creation and successful consumption write audit metadata transactionally; the raw token is returned once and is never persisted or logged. Creation and consumption run at PostgreSQL Serializable isolation; consumption also uses an atomic conditional update requiring the exact Creator, connection, capability, request hash, unconsumed state, unexpired timestamp, and a currently connected provider connection. Serialization conflicts must be treated as a retryable denial, never as permission to proceed. Reuse, expiry, cross-Creator substitution, capability substitution, request substitution, invalid tokens, and paused/revoked/expired connections fail closed.

This remains a storage/service primitive, not an invocation endpoint. A future authenticated confirmation route must derive the canonical request hash server-side from the validated provider, capability, connection, and exact normalized input; it must not accept an arbitrary caller-selected hash as proof of approval. The route must obtain a fresh explicit human confirmation before creating the record, then consume it immediately before any future adapter execution. No provider execution, OAuth, credential resolution, or external network call is wired by this change.


## 7.2 Canonical invocation request binding

A pure helper, `createInvocationRequestHash`, now creates a deterministic SHA-256 digest from the authenticated Creator ID, exact connection ID, provider ID, capability ID, and normalized input. Object keys are sorted using locale-independent UTF-16 code-unit ordering so equivalent JSON objects produce the same digest across runtime locales. The helper rejects provider/capability namespace mismatches, non-JSON values, unsafe object keys, non-finite numbers, excessive nesting, oversized collections, invalid identifiers, and canonical payloads above 12 KiB. It is intentionally not an HTTP endpoint and does not grant approval by itself: callers must first validate input against the enabled server-owned capability schema and derive all binding identifiers from trusted server context. The client must never submit the digest as an authorization claim. Unit tests cover stable serialization, binding substitution, invalid values, and resource bounds.

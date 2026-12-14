# M1 — Portable application core interface design

Date: 2026-12-14
Repository: denzumaru9/encep
Branch: chore/cloudflare-free-hosting
Status: interface contract design; existing Node/Prisma/Redis/Socket.IO adapters remain authoritative.
Scope: non-breaking preparation only. No production data, bindings, cloud resources, billing, or deployment changes.

## Goals and invariants

1. Business/application services must depend on capability interfaces, not Prisma, ioredis, Socket.IO, Node HTTP, process handles, or filesystem APIs.
2. Existing Node adapters remain the default implementation until contract parity tests pass.
3. No Cloudflare adapter is introduced in this stage. D1, Durable Objects, Queues and R2 are future adapter candidates, not assumed-compatible replacements.
4. Preserve authorization boundaries, append-only audit behavior, optimistic concurrency, replay cursor semantics and session lifecycle behavior.
5. Real CLI agent execution remains unavailable on the Cloudflare-only target until a separately approved isolated runtime is proven.

## Proposed port map

| Port | Required application capability | Existing implementation | Cloudflare candidate (not implemented) |
|---|---|---|---|
| SessionRepository | create/upsert, get by session ID, list non-stopped sessions ordered by last activity, update status, conditional bulk status update | Prisma Session calls in SessionGateway | D1 adapter |
| AgentRepository | list status projection, idle update, startup reset, metadata upsert and lifecycle status upsert | Prisma Agent calls in SessionGateway, WebSocketServer and bootstrap | D1 adapter |
| OwnerIdentityRepository | bootstrap owner atomically, read primary owner, resolve/revoke session, create/consume one-time challenge, append auth audit | OwnerIdentityStore over Prisma | D1 adapter; atomic consume must be concurrency-tested |
| EvidenceRepository | append immutable evidence, list ordered by observedAt then ID, save/list gate results | PrismaEvidenceStore | D1 adapter; array fields need explicit normalized/JSON representation |
| LifecycleRepository | create work item, read ordered snapshot, append audit, compare-and-swap revision and append transition atomically | PrismaLifecycleStore | D1 adapter; transaction and uniqueness parity required |
| EventStore | append event to global and per-agent history; replay with exclusive cursor and bounded count | Redis Streams in EventBus | D1 or other durable store; not Queues alone |
| EventPublisher | publish live global/per-agent event and status notifications | Redis Pub/Sub in EventBus | Durable Object fan-out / service binding |
| SessionRuntime | create/resume, send, close, stop all; expose opaque session ID and lifecycle events | GatewayAdapter + SessionGateway | External isolated execution service; unresolved |
| RealtimeGateway | authenticate connection, accept typed commands, emit typed server messages, close | Socket.IO WebSocketServer | Durable Object native WebSocket; protocol migration required |
| RepositoryChangeSource | deliver verified repository change notifications / explicit sync requests | FileWatcher and filesystem consumers | Signed webhook or explicit upload; not implemented |
| Clock / IdGenerator | provide time and opaque IDs for deterministic tests | Date, randomUUID and stream IDs at call sites | Runtime-neutral implementations |

## Port contracts (logical signatures)

These are design-level signatures. They intentionally avoid leaking Prisma model objects or provider-specific SDK types.

- SessionRepository
  - `createOrActivate(input): Promise<SessionRecord>`
  - `get(sessionId): Promise<SessionRecord | null>`
  - `listActive(): Promise<SessionSummary[]>`
  - `setStatus(sessionId, status): Promise<void>`
  - `setStatusesIf(ids, expectedStatus, nextStatus): Promise<number>`
- AgentRepository
  - `listStatus(): Promise<AgentStatus[]>`
  - `updateState(configId, patch): Promise<void>`
  - `upsertState(configId, state): Promise<void>`
- OwnerIdentityRepository
  - `bootstrapVerifiedOwner(input): Promise<OwnerIdentityRecord>`
  - `getPrimaryOwner(): Promise<OwnerIdentityRecord | null>`
  - `createSession(input): Promise<void>`
  - `resolveSession(rawToken, now): Promise<OwnerPrincipal | null>`
  - `revokeSession(rawToken, now): Promise<boolean>`
  - `createChallenge(input): Promise<void>`
  - `consumeChallenge(challenge, purpose, now): Promise<boolean>`
  - `appendAuthAudit(record): Promise<void>`
- EvidenceRepository
  - `append(record): Promise<void>`
  - `list(): Promise<EvidenceRecord[]>`
  - `saveGateResult(result): Promise<void>`
  - `listGateResults(gateId, commitSha): Promise<QualityGateResult[]>`
- LifecycleRepository
  - `createWorkItem(item): Promise<void>`
  - `getSnapshot(workItemId): Promise<LifecycleSnapshot | null>`
  - `appendAudit(record): Promise<void>`
  - `appendTransition(workItemId, expectedRevision, next, transition): Promise<void>`
- EventStore
  - `append(event): Promise<EventCursor>`
  - `replay(query): Promise<StoredEvent[]>`
- EventPublisher
  - `publish(event): Promise<void>`
  - `publishStatus(agentId, status, occurredAt): Promise<void>`
  - `subscribe(scope, handler): Promise<Unsubscribe>`
- SessionRuntime
  - `create(input, onEvent): Promise<RuntimeSession>`
  - `resume(input, onEvent): Promise<RuntimeSession>`
  - RuntimeSession exposes `id`, `send(message, targetAgent?)`, and `close()`; it must not expose child-process or SDK handles.
- RealtimeGateway
  - `start(dependencies): Promise<void>`
  - `publish(connectionScope, message): Promise<void>`
  - `stop(): Promise<void>`
  - Authentication and authorization are explicit dependencies; transport middleware must not become the source of owner identity.
- RepositoryChangeSource
  - `start(handler): Promise<void>`
  - `stop(): Promise<void>`

## Event and delivery guarantees

The current Redis implementation appends to global and per-agent streams before publishing to Pub/Sub. The portable contract must preserve:

- Durable append happens before live notification.
- Global and per-agent histories remain independently queryable.
- Initial replay returns the latest bounded window in chronological order.
- Cursor replay is exclusive: events at the supplied cursor are not repeated.
- Replay count is clamped to 1..500 (current EventBus behavior).
- Live notifications may be duplicated or missed during disconnect; clients recover through durable replay.
- Event consumers must be idempotent. A transport acknowledgement is not proof of durable application processing.
- Retention policy must be explicit and observable. Existing Redis approximate MAXLEN values are 10,000 global and 2,000 per agent; a new adapter must not silently claim identical retention without tests.

Queues are for asynchronous delivery, not the durable replay store. At-least-once delivery requires idempotency keys and duplicate-safe consumers.

## Realtime command/message boundary

The current Socket.IO command names observed in the server are:

- Inbound: `chat:message`, `session:create`, `session:switch`, `session:stop`, `session:list`, `session:open-terminal`.
- Outbound: `event:history`, `agent:status-snapshot`, `session:list`, `chat:error`, `chat:user-message`, `session:created`, `session:switched`, `session:stopped`, `agent:event`.

The browser also listens for `collaboration:snapshot`, `baby-agent:spawn`, `baby-agent:remove`, `chat:stream`, and `chat:message`; these are unresolved legacy/alternate publisher dependencies. Do not implement a replacement transport until their ownership and payload schemas are resolved. Android currently has no live transport implementation in the inspected source.

The current inbound payload validation is in WebSocketServer. M1 must extract these into transport-independent command validators/handlers without changing event names or payload behavior. Exact schemas and auth matrix remain an explicit M0 closure item.

## Security boundary

- Owner principal is created only from a resolved, unexpired, unrevoked owner session.
- Legacy shared access token may authorize ordinary socket access only; it never creates an owner principal.
- Owner-only lifecycle actions require owner principal authorization at the application-service boundary, not merely successful transport authentication.
- Hook secrets remain independently authenticated and validated.
- Origin allowlists, CSRF policy, token hashing, constant-time comparisons, expiry and one-time challenge consumption must be covered by tests.
- Never log raw session tokens, CSRF tokens, OAuth codes, passkey challenges or provider secrets.
- Repository credentials must be scoped, revocable and never exposed to the client runtime.

## Extraction sequence

1. Add runtime-neutral domain records and port interfaces beside the existing service code.
2. Make existing Prisma/Redis/Socket.IO implementations implement those interfaces without changing runtime behavior.
3. Inject ports into application services; remove direct provider imports from application-service modules.
4. Add contract tests that run against the existing adapters and deterministic fakes.
5. Extract command validation/dispatch from Socket.IO callbacks; keep Socket.IO as a thin transport adapter.
6. Add Cloudflare adapters only in later approved slices after each port's semantics are testable.

## Acceptance gates

- [ ] No application service imports PrismaClient, ioredis, Socket.IO, Node HTTP, child_process or filesystem APIs.
- [ ] Existing Node adapters implement the relevant ports.
- [ ] Session, owner-auth, evidence and lifecycle contract tests pass.
- [ ] Event append/replay ordering, exclusive cursors, retention bounds and duplicate handling are tested.
- [ ] Realtime payload schemas and auth matrix are complete; browser legacy event dependencies are resolved.
- [ ] Existing Node runtime behavior is unchanged under the extraction.
- [ ] Monorepo typecheck/build and relevant tests pass on the exact commit.
- [ ] No Cloudflare resources, bindings, billing or production deployment are changed in M1.

## Implementation slice 1 — event capability ports

- [x] Added `src/ports/events.ts` with transport-neutral `AgentEventPublisher` and `AgentEventHistoryReader` contracts.
- [x] Made the existing Redis `EventBus` implement both contracts; Redis stream keys, retention limits, append-before-publish ordering, replay behavior and channel names remain unchanged.
- [x] Changed `SessionGateway` to depend only on the event publish/status capabilities it consumes, rather than importing the concrete `EventBus` class.
- [x] Add focused unit tests for the Prisma session repository using deterministic fakes.
- [x] Add Redis EventBus tests for append-before-publish ordering, bounded/exclusive replay, chronological initial replay, malformed-entry handling and channel filtering.
- [ ] Add deterministic fake-based application-service contract tests.
- [x] Added `SessionRepository` and the `PrismaSessionRepository` adapter; `SessionGateway` now uses the port for all session persistence.
- [x] Add the initial AgentRepository slice for idle-state updates and realtime status snapshots; Prisma adapter unit tests cover both operations.
- [ ] Extract remaining Agent bootstrap/state operations plus owner-auth/evidence/lifecycle repositories and services.
- [ ] Extract Socket.IO command handlers and complete payload/auth matrix.

## Implementation slice 2 — session and agent persistence ports

- [x] Added `SessionRepository` and `PrismaSessionRepository`; SessionGateway routes Session persistence through the port.
- [x] Routed startup recovery of sessions left ACTIVE after unclean shutdown through SessionRepository.
- [x] Added the initial `AgentRepository` and `PrismaAgentRepository` for agent idle-state updates and realtime status snapshots.
- [x] Injected the agent repository into SessionGateway and WebSocketServer; those application services no longer issue direct Prisma Agent queries.
- [x] Added OwnerSessionResolver port; WebSocketServer now depends on the resolver capability rather than the concrete Prisma-backed owner store.
- [x] Routed startup agent reset and metadata seeding through the same repository port.
- [x] Routed hook-driven agent lifecycle status upserts through AgentRepository; HookReceiver no longer imports Prisma or accepts a PrismaClient.
- [x] Changed WebSocketServer and HookReceiver to consume event capabilities rather than the concrete Redis EventBus class.
- [x] Added focused unit tests for the Prisma agent and session adapters using deterministic fakes, including agent startup operations.
- [ ] Add session repository tests, Redis event adapter tests, and deterministic application-service contract tests.
- [ ] Extract Agent bootstrap/state operations plus owner-auth/evidence/lifecycle repositories and services.

Current result: initial event, session, and partial agent persistence ports are committed. This is not full M1 completion. Typecheck/build and test results on the latest commit must be confirmed by CI before acceptance.

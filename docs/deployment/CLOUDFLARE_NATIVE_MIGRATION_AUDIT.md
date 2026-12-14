# Cloudflare-native migration audit

Date: 2026-12-14
Repository: denzumaru9/encep
Branch: chore/cloudflare-free-hosting
Audit baseline: 73771b1fe3d6d8678a4872742987be59b13eeacd
Status: architecture audit documented; migration is not implemented or deployed.

## Roadmap alignment

- ROADMAP.txt identifies Phase 1 — SmartMock Engine v1 as active. Phase 0 is recorded as accepted by the project owner.
- This hosting audit does not create a new phase or change official phase order or acceptance gates.
- Hosting work must not displace Phase 1. Only work that is a demonstrated prerequisite to an existing acceptance gate should be prioritized.
- subroadmap.txt records ECEP-S0 and ECEP-S1 as accepted. This audit does not change those statuses.

## Source audit

| Component | Evidence | Finding |
|---|---|---|
| Orchestrator bootstrap | apps/orchestrator/src/index.ts | Starts Node HTTP server using createServer/listen; initializes Prisma, Redis, Socket.IO, adapter, FileWatcher and process signal handlers. Not a Workers fetch-handler entrypoint. |
| Configuration | apps/orchestrator/src/config.ts | Imports fs/path/url, reads root .env, requires PostgreSQL DATABASE_URL and defaults Redis to localhost. |
| Database | apps/orchestrator/prisma/schema.prisma; src/services/db-service.ts | Prisma datasource is PostgreSQL. Schema uses arrays, JSON, Bytes, BigInt, enums, relations and indexes. |
| Redis | src/services/redis-service.ts; src/services/event-bus.ts | ioredis uses Pub/Sub and Redis Streams including XADD, XRANGE and XREVRANGE. Queues alone do not provide equivalent semantics. |
| Realtime | src/services/websocket-server.ts | Socket.IO is attached to Node HTTP server and handles auth, chat, session, status and event-history messages. |
| Sessions | src/services/session-gateway.ts | Active adapter handles and idle timers are in process memory; durable execution needs restart and retry semantics. |
| Agent runtime | apps/orchestrator/package.json; adapter inventory | Claude Agent SDK is a dependency. Its CLI/process/filesystem/network assumptions need separate feasibility review. |
| Existing dashboard Worker | apps/web/wrangler.jsonc | OpenNext Worker exists with nodejs_compat, workers.dev and static assets. Inspected config has no D1, Durable Object, Queue or R2 bindings. |

## Compatibility matrix

| Existing responsibility | Cloudflare target | Status and required work |
|---|---|---|
| Dashboard | Existing OpenNext Worker | Preserve; test before changes. |
| HTTP API | Workers module fetch handler / service bindings | Not implemented. Extract transport-independent application services and define request/response contracts. |
| PostgreSQL | D1 (SQLite) for compatible relational workloads | Migration required. Convert schema and queries; normalize PostgreSQL arrays or represent selected values as JSON text; define enum, BLOB, BigInt and JSON mappings; review constraints, indexes and transactions. Add migrations and parity tests. |
| Redis Pub/Sub | Durable Objects coordination and/or Workers RPC | Design required. Define room/agent ownership, fan-out, reconnect and backpressure. |
| Redis Streams | D1 event history plus Queues for asynchronous delivery; Durable Objects for live state | Design required. Preserve replay cursors, retention, partitioning, ordering and idempotency. Do not treat Queues as a drop-in event log. |
| Socket.IO | Native WebSockets coordinated by Durable Objects | Not implemented. This is a protocol change; clients need an explicit compatible contract and tests for auth, reconnect, fan-out and concurrency. |
| In-memory session handles | Durable Objects for coordination; Queues or Workflows for suitable background steps | Design required. Persist job state and make retries safe; do not rely on isolate memory. |
| Claude Agent SDK / CLI | No approved Workers-native execution mapping | Blocker for real agent execution. Audit process, binary, filesystem, credential and network needs. Do not claim arbitrary shell/container execution is available in Workers. |
| FileWatcher | Webhook/event-driven repository sync or explicit upload flow | Not mapped. Define scoped credentials, webhook validation and deduplication. |
| Artifacts | R2, optionally | Candidate for blobs only; D1 should retain metadata/references. Define access, size and retention controls. |
| Background tasks | Queues; Workflows only if long-running multi-step durability fits plan and limits | Design required. Add idempotency, bounded retries, dead-letter handling and job observability. |
| Secrets | Worker secrets and provider bindings | Not configured for Orchestrator. Remove .env file walking from Worker path; never commit secrets. |

## Key conclusions

1. nodejs_compat supplies a documented subset of Node APIs; it does not turn a Worker into a persistent Node server or container. The current Orchestrator must be reshaped around Workers fetch handlers and Cloudflare bindings.
2. This is not a wrangler.jsonc-only change. Bootstrap, database, Redis event bus, realtime transport, session lifecycle, file watching and agent execution all require explicit adapters or redesign.
3. D1 is SQLite-based, not PostgreSQL. Do not point the current PostgreSQL Prisma client at D1.
4. Recommended separation: D1 for durable relational records; Durable Objects for per-session/per-room coordination and WebSockets; Queues for asynchronous work; R2 for optional blobs.
5. Workers is not a general-purpose shell/container host. Real agent execution remains unresolved until a secure, compatible cloud runtime is identified and tested.
6. This audit changed no production resource, database, binding, billing setting or deployment.

## Target topology

Android / Browser
  -> Cloudflare OpenNext dashboard Worker
  -> Workers API / service bindings
       -> D1: relational records
       -> Durable Objects: session/room coordination and WebSockets
       -> Queues: asynchronous jobs/events
       -> R2: optional artifact blobs
  -> Agent execution adapter: unresolved; secure isolated cloud runtime required

## Migration sequence

### M0 — Complete contract inventory
- Inventory every Prisma model and every query/write call site.
- Inventory Redis commands, channels, stream IDs, retention and replay consumers.
- Inventory Socket.IO events, payload schemas, auth paths and web/Android clients.
- Inventory adapter process, filesystem and network assumptions.
- Produce a parity matrix. Do not change production data.

### M1 — Portable application core
- Separate transport from business services.
- Define repository interfaces for sessions, agents, tasks, messages, owner identity, passkeys, audit/evidence and project records.
- Define event-store and realtime interfaces with explicit delivery guarantees.
- Keep existing Node adapters working while adding testable interfaces.

### M2 — D1 vertical slice
- Select one low-risk domain only after inspecting its actual query surface.
- Create D1 schema/migrations and a D1 repository adapter.
- Add parity tests for constraints, ordering, timestamps and JSON.
- Prove export/import validation and rollback before any production cutover.

### M3 — Durable Object realtime slice
- Prototype one session room using native WebSockets.
- Test auth, origin checks, reconnect, duplicate messages, fan-out, hibernation, concurrent clients and persisted replay cursor.
- Change clients only after the protocol contract and integration tests are accepted.

### M4 — Queues and background execution
- Add durable job records, idempotency, retry policy, dead-letter path and observable job state.
- Separate event delivery from durable event history.
- Test duplicate and delayed delivery.

### M5 — Agent runtime feasibility
- Audit Claude Agent SDK and alternatives for process, filesystem, credentials, CPU/memory, network and isolation needs.
- Do not select a runtime until compatibility, security and cost are demonstrated.
- If no suitable free runtime exists, keep real agent execution marked unavailable; never mislabel mock behavior.

### M6 — Staging integration
- Run monorepo checks and integration tests on exact commit SHA.
- Deploy only to explicitly approved staging.
- Test Android and web against staging.
- Prepare rollback/data migration plan. Production deployment and data cutover require separate explicit approval.

## Free-tier constraints

Cloudflare quotas change and must be rechecked before provisioning. The official Workers limits documentation currently lists Free-plan limits including 100,000 requests/day, 10 ms CPU per invocation and 128 MB memory. Queue and Durable Object limits also vary by plan. These are constraints, not a guarantee that ENCEP's full workload fits the free tier. Long-running agent execution and heavy CPU work must not be designed around ordinary Worker request CPU budgets.

Official references checked 2026-12-14:
- https://developers.cloudflare.com/workers/runtime-apis/nodejs/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/configuration/compatibility-flags/
- https://developers.cloudflare.com/queues/platform/limits/
- https://developers.cloudflare.com/durable-objects/platform/limits/

## Audit-stage checklist

- [x] Checked active official phase and ECEP subroadmap.
- [x] Inspected existing Node.js, PostgreSQL, Redis and Socket.IO constraints.
- [x] Documented Cloudflare target roles and major incompatibilities.
- [x] Target architecture does not require a personal computer.
- [x] No billing, provisioning, production migration or deployment performed.
- [x] Full Orchestrator Prisma model/query inventory (cross-package/generated usage still to be confirmed).
- [x] Orchestrator Redis command/channel and server Socket.IO event inventory (cross-client payload parity still open).
- [x] Agent runtime blocker identified; execution service selection remains deferred pending cost/security proof.
- [ ] D1 schema and repository adapter implemented and tested.
- [ ] Durable Object WebSocket slice implemented and tested.
- [ ] CI passes on exact migration commit.
- [ ] Owner separately approves staging/production actions.

Current result: architecture audit baseline documented; migration implementation and production readiness remain unverified.

## M0 — completed source-contract inventory (read-only)

Inventory scope: current branch `chore/cloudflare-free-hosting`, Orchestrator TypeScript source, Prisma schema, shared event constants, and web Socket.IO hook. This is a source-level inventory, not runtime traffic capture. No data was migrated and no service was provisioned.

### Prisma schema inventory

All 18 models and 18 enums were enumerated from `apps/orchestrator/prisma/schema.prisma`.

| Model | Main data shape | D1 compatibility assessment |
|---|---|---|
| Session | IDs, strings, status enum, timestamps, optional JSON | High after enum-to-text and timestamp mapping; unique sessionId and status indexes must be preserved. |
| Agent | Strings, status enum, optional JSON, self-relation and relations | Medium; self-relations and foreign-key behavior need explicit SQLite tests. |
| Task | Strings, status/priority enums, optional JSON, self-relation and relations, timestamps | Medium; preserve nullable FKs, cascade/restrict semantics and indexes. |
| Message | Conversation/Agent relations, enums, text, optional JSON, timestamp | High/medium; FK integrity and chronological ordering required. |
| Conversation | String array participants, enum, Message relation | Medium; String[] must become JSON text or a normalized child table. |
| ActivityLog | Agent FK, text, required JSON, timestamp | High after JSON encoding and index review. |
| Project | Strings, enum, Task relation, String[] agentsAssigned | Medium; String[] requires JSON text or normalized relation. |
| AgentOverride | Unique composite key, JSON value, timestamp | High after composite-unique and JSON parity tests. |
| EvidenceRecord | String ID, enums, SHA/source/summary, optional artifact ref, timestamp | High; preserve deterministic ID uniqueness and commit/time indexes. |
| QualityGateResult | Enum, timestamps, five String[]/enum[] collections | Medium; arrays need JSON text or normalized rows; query and uniqueness behavior must be defined. |
| EngineeringWorkItem | String ID, enum, Int revision, optional SHA, timestamp and audit relations | High/medium; optimistic concurrency and update semantics are critical. |
| EngineeringLifecycleTransition | FK, Int revision, enums, String[] evidence IDs, optional JSON approval | Medium; array conversion and unique(workItemId, revision) must remain atomic. |
| EngineeringLifecycleAudit | FK, revision, enums, text, timestamp | High/medium; preserve append-only audit semantics and FK restrictions. |
| OwnerIdentity | Unique singleton/provider IDs, enum, timestamps, relations | High/medium; uniqueness and bootstrap transaction must be atomic. |
| OwnerPasskey | FK, unique credential ID, Bytes, BigInt signCount, String[] transports, Boolean and timestamps | Medium/low; BLOB, safe counter representation and transport array conversion need explicit compatibility tests. |
| OwnerSession | FK, unique token hash, CSRF hash, timestamps and nullable revocation/step-up times | High/medium; session lookup, expiry and revocation must remain atomic and indexed. |
| OwnerAuthChallenge | Optional FK, unique challenge hash, enum, expiry/consumption timestamps | High/medium; one-time consume must remain atomic under concurrency. |
| OwnerAuthAudit | Optional FK, optional identifiers, text, enum, timestamp | High; append-only behavior and audit indexes must be preserved. |

PostgreSQL-specific constructs requiring redesign or proof: `String[]`, enum arrays, PostgreSQL enums, `Bytes`, `BigInt`, JSON, relational constraints, transaction isolation, and all generated Prisma query semantics. D1 must use a separately generated SQLite-compatible schema/client or a deliberate D1 SQL adapter; the existing PostgreSQL Prisma client must not be pointed at D1.

### Observed Prisma query surface

| Source | Observed model operations |
|---|---|
| `services/session-gateway.ts` | Session upsert/update/findUnique/findMany/updateMany; Agent update |
| `services/websocket-server.ts` | Agent findMany |
| `index.ts` | Session updateMany; Agent updateMany/upsert |
| `auth/owner-identity-store.ts` | OwnerAuthAudit create; OwnerIdentity findUnique/create; OwnerSession create/findUnique/update/updateMany; OwnerAuthChallenge create/updateMany |
| `auth/owner-lifecycle-authorizer.ts` | OwnerIdentity findFirst |
| `ecep/prisma-evidence-store.ts` | EvidenceRecord create/findMany; QualityGateResult create/findMany |
| `ecep/prisma-lifecycle-store.ts` | EngineeringWorkItem create/findUnique/updateMany; EngineeringLifecycleAudit create; EngineeringLifecycleTransition create |

No query adapter was observed for every schema model. In particular, AgentOverride, Task, Message, Conversation, ActivityLog, Project and OwnerPasskey have schema presence but no direct query call site in the inspected Orchestrator source set. This is not proof that the broader application never uses them; client and other package usage must be checked before removal or migration.

### Redis contract inventory

Commands observed in the Redis service/event bus:
- `XADD`: append global and per-agent event streams, approximate MAXLEN 10,000 and 2,000.
- `XRANGE`: replay after an exclusive stream cursor.
- `XREVRANGE`: initial replay of most recent events.
- `PUBLISH`: global/per-agent event notifications and per-agent status.
- `SUBSCRIBE`: live event fan-out.

Channels and keys declared in shared constants:
- `encep:events`
- `encep:agent:{configId}:events`
- `encep:agent:{configId}:status`
- `encep:tasks:updates`
- `encep:chat:messages`
- `encep:collaborations`
- `encep:collaboration:{collabId}:messages`

Stream keys declared:
- `encep:events:stream`
- `encep:agent:{configId}:stream`
- `encep:collaborations:stream`

Observed implementation currently publishes global/per-agent event streams and status; some declared task/chat/collaboration channels are not exercised by the inspected EventBus implementation. Required semantics include append-before-publish ordering, bounded approximate retention, replay cursor exclusivity, initial reverse replay followed by chronological ordering, per-agent partitioning, and duplicate-safe consumers. Cloudflare Queues are at-least-once background delivery, not a replacement for the replayable event store; keep durable event history and live fan-out as distinct responsibilities.

### Realtime and hook contract inventory

Socket.IO server inbound events:
- `chat:message`
- `session:create`
- `session:switch`
- `session:stop`
- `session:list`
- `session:open-terminal`
- transport lifecycle `connection` / `disconnect`

Server outbound events:
- `event:history`
- `agent:status-snapshot`
- `session:list`
- `chat:error`
- `chat:user-message`
- `session:created`
- `session:switched`
- `session:stopped`
- `agent:event`

The browser Socket.IO hook also references collaboration snapshots, baby-agent events, and streaming/message events. Those are additional client-side contract dependencies and must be reconciled against the active server and any legacy handlers before a transport cutover. The Android client must be separately searched and tested; this source inventory does not assert protocol parity for Android.

Hook receiver event types observed:
- `SessionStart`, `SessionEnd`
- `SubagentStart`, `SubagentStop`
- `PreToolUse`, `PostToolUse`
- `Stop`, `UserPromptSubmit`, `Notification`

Authentication and authorization requirements include owner-session cookie resolution, legacy shared-token handling for ordinary sockets, origin/CORS policy, constant-time token comparison, owner-only lifecycle authorization, and authenticated hook secret validation. A native WebSocket replacement must explicitly preserve or intentionally revise these boundaries; never silently downgrade authentication.

### Agent runtime and filesystem contract

Observed runtime dependencies:
- Claude adapter launches the `claude` executable with `child_process.spawn`, streams JSON over stdin/stdout/stderr, and kills processes on close.
- Teammate completion polling imports `child_process.execSync` and invokes OS process inspection commands.
- Adapter uses `process.env`, `process.cwd()`, filesystem-backed project working directories and session resume IDs.
- SessionGateway holds live process handles and active-agent state in an in-memory Map and uses idle timers to hibernate/reopen sessions.
- FileWatcher uses filesystem watch APIs.
- Configuration reads a root `.env` file.
- Repository intelligence reads files; repository inventory CI writes generated inventory files.

This runtime cannot be ported by swapping Node compatibility flags. It requires an isolated execution service with explicit filesystem/workspace lifecycle, process supervision, network egress policy, secret injection, resource limits, cancellation, durable session state and cost controls. Until a suitable runtime is proven, real CLI agent execution remains unavailable on the Cloudflare-only target; mock mode must remain clearly labelled as mock.

### Client-side contract verification (follow-up)

- Android README and manifest describe an offline-first Room/SQLite application. The manifest does not request Internet permission, and the inspected MainActivity has no Socket.IO/WebSocket/HTTP client integration. Therefore Android currently has no live backend event contract to preserve; backend connectivity remains a separate not-yet-implemented capability.
- The browser client uses `socket.io-client` and defaults `NEXT_PUBLIC_ORCHESTRATOR_URL` to `http://localhost:4000`. It emits chat/session commands that match the server's inbound names.
- The browser hook listens for `collaboration:snapshot`, `baby-agent:spawn`, `baby-agent:remove`, and `chat:stream`, but these were not found among the current server's outbound events in `websocket-server.ts`. They appear to be stale/legacy or depend on an uninspected publisher path. Do not assume they work; resolve them before replacing Socket.IO.
- The browser listens for `chat:message`, while the server currently emits `chat:user-message` for immediate broadcast and relays `agent:event`; this is a naming/contract mismatch to validate against the store update path.
- Full payload schemas, origin/auth matrix and all alternate publishers still need dedicated verification. This inventory does not establish that every browser event is currently functional.

### M0 acceptance and next gate

- [x] Enumerated all 18 Prisma models and 18 enums.
- [x] Recorded observed Prisma query call sites and identified schema-only models in inspected Orchestrator files.
- [x] Recorded Redis commands, declared channels/stream keys and replay/retention semantics.
- [x] Recorded Socket.IO server inbound/outbound events and hook receiver event types.
- [x] Recorded browser-client extra event dependencies and noted Android protocol parity is not yet verified.
- [x] Recorded Claude CLI process, filesystem, timer, session and environment dependencies.
- [x] No paid resources, billing settings, database, binding, migration or deployment touched.
- [x] Inspected Android and browser transport usage; Android is offline-only and browser/server event-name gaps are documented (functional parity remains open).
- [ ] Add exact payload schemas and authentication matrix for every event/hook.
- [ ] Confirm no Prisma usage in additional packages or generated/runtime paths outside inspected source scope.

M0 source inventory is substantially complete for the Orchestrator source set, but the three remaining client-wide/payload checks above are prerequisites before claiming full cross-client contract closure. Proceed to M1 only as interface design or non-breaking extraction work; do not begin D1/DO migration or agent runtime provisioning until the relevant parity tests, cost review and approval gates are satisfied.


## M1 progress — portable core interface design

- [x] Recorded proposed ports for sessions, agents, owner identity, evidence, lifecycle, event history, live event publication, runtime sessions, realtime transport, repository change notifications, clock and ID generation.
- [x] Documented existing Node adapter mappings and Cloudflare candidate adapters without claiming those candidates are implemented.
- [x] Specified event append-before-publish, replay cursor, retention, ordering and duplicate-delivery guarantees.
- [x] Recorded realtime event names and explicitly kept unresolved browser legacy event dependencies open.
- [x] Recorded owner-authentication and authorization invariants for transport-independent application services.
- [x] Add initial runtime-neutral event TypeScript interfaces.
- [x] Adapt Redis EventBus to the event publisher/history ports without changing its Redis behavior.
- [x] Inject the event capability into SessionGateway without changing its Prisma session persistence or lifecycle behavior.
- [x] Added the SessionRepository port and PrismaSessionRepository adapter; SessionGateway no longer performs direct Prisma Session queries.
- [ ] Adapt remaining Agent/owner-auth/evidence/lifecycle repositories and services.
- [ ] Add adapter contract tests and extract transport-independent command handlers.
- [ ] Run monorepo validation on the exact extraction commit.

Design document: `docs/deployment/M1_PORTABLE_CORE_INTERFACES.md`.

Current M1 result: first non-breaking event-port slice committed; M1 remains incomplete pending repository/auth/lifecycle extraction, contract tests, realtime handler extraction and CI validation. No Cloudflare binding/resource provisioning, database migration, billing change, or deployment was performed. The existing Node runtime remains the only implemented Orchestrator runtime.

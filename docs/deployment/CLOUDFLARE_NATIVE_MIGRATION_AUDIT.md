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
- [ ] Full Prisma model/query inventory.
- [ ] Full Redis command and Socket.IO event/client inventory.
- [ ] Agent runtime feasibility decision.
- [ ] D1 schema and repository adapter implemented and tested.
- [ ] Durable Object WebSocket slice implemented and tested.
- [ ] CI passes on exact migration commit.
- [ ] Owner separately approves staging/production actions.

Current result: architecture audit baseline documented; migration implementation and production readiness remain unverified.

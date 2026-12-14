# ENCEP deployment architecture — superseded hybrid proposal

> **Superseded:** This document's former proposal to run the Orchestrator on an owner-controlled computer and use Neon/Upstash is no longer the project decision. The owner has explicitly stated that no personal computer is available and selected a Cloudflare-native target. Do not use the former hybrid proposal as an implementation instruction.

## Current target

- **Dashboard / edge API:** retain the existing Cloudflare Worker while compatible.
- **Relational persistence:** Cloudflare D1, after a deliberate SQLite-compatible schema and repository migration. The current PostgreSQL Prisma client must not be pointed at D1.
- **Realtime coordination:** Durable Objects and native WebSockets, after protocol, authentication, reconnect and concurrency parity tests.
- **Asynchronous jobs:** Cloudflare Queues for duplicate-safe background delivery; Queues are not the durable event-history store.
- **Object/artifact storage:** R2 only where required.
- **Agent execution:** unresolved blocker. The existing Claude CLI adapter requires OS processes, filesystem access and process supervision. Do not claim that it runs inside Workers. A secure compatible cloud runtime must be separately identified and validated before real agent execution is enabled.

## Cost and safety rules

- Prefer free/no-cost services, but verify current quotas, limits, retention and whether payment details are required.
- Do not enable billing, provision paid resources, or accept recurring charges without explicit approval.
- Do not promise 24/7 availability or production capacity from free tiers without evidence.
- Keep all credentials in provider-managed secrets; never commit them or paste them into chat.
- No database migration, production data cutover, paid resource provisioning or deployment is authorized by this architecture document.

## Implementation sequence

1. Audit and extract runtime-neutral application ports while preserving the current Node adapter as the behavior reference.
2. Add contract tests for session, authentication, evidence, lifecycle and event semantics.
3. Implement and test D1-compatible schema/repositories with explicit handling for PostgreSQL-only types and transaction behavior.
4. Implement Durable Object realtime gateway and validate auth, origin, reconnect, replay and client event parity.
5. Integrate Queues for asynchronous work with idempotency and duplicate handling.
6. Resolve the isolated agent runtime blocker; keep mock mode clearly labelled until real execution is proven.
7. Run full monorepo validation before any separately approved production migration or deployment.

## Current implementation status

The repository contains the Cloudflare-native architecture decision and migration audit. M1 has begun: Redis event capabilities and the Prisma-backed session repository have initial runtime-neutral ports/adapters. D1, Durable Objects, Queues, R2 integration and cloud agent execution are not implemented by this document.

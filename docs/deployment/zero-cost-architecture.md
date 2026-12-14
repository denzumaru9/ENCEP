# ENCEP zero-cost deployment architecture

## Decision

Do not deploy ENCEP services to Render. Keep the existing Cloudflare Worker dashboard deployment and use a hybrid architecture that can be operated without provisioning paid compute:

- **Dashboard and edge API:** existing Cloudflare Worker `encep`.
- **Node.js Orchestrator:** run on an owner-controlled computer or always-on device, exposed only through an outbound Cloudflare Tunnel. The machine must remain online for remote sessions.
- **PostgreSQL:** Neon free tier (external managed PostgreSQL). Keep the current Prisma PostgreSQL schema; configure the connection string as a server-side secret only.
- **Redis:** Upstash Redis free tier using TLS. Keep ioredis only in the Node.js Orchestrator; never connect to Redis from browser code.
- **Sandbox and agent execution:** keep execution in the Node.js runtime / isolated local environment. Do not run arbitrary agent shell commands inside the dashboard Worker.
- **WebSocket:** initially retain Socket.IO on the Node.js Orchestrator behind the Tunnel. Evaluate a Durable Objects/WebSocket gateway migration separately; it is not a drop-in Socket.IO replacement.

## Why this is the lowest-friction path

The current Orchestrator is a Node.js HTTP server and depends on Prisma Client for PostgreSQL, ioredis, Socket.IO, filesystem access, process signals, and a dynamically loaded Claude Agent SDK adapter. Moving the entire process into a Worker is not a configuration-only change. The current code also expects PostgreSQL semantics and Redis pub/sub/streams, so replacing these with D1/KV would require a deliberate data and event-bus migration.

A self-hosted Node process behind Cloudflare Tunnel avoids a paid always-on application host. It is not highly available: the host computer and its internet connection must stay online. If the owner needs 24/7 availability without maintaining a machine, a free-tier host may sleep, impose quotas, or request billing details; that must be checked before selecting it.

## Required configuration (do not commit secrets)

Set these only in the relevant provider dashboard or local secret store:

- `DATABASE_URL`: Neon PostgreSQL connection string.
- `REDIS_URL`: Upstash TLS Redis URL.
- `ENCEP_HOOK_SECRET`: stable random secret of at least 32 characters.
- `ENCEP_ACCESS_TOKEN`: strong random access token of at least 16 characters.
- `ENCEP_ADAPTER`: keep `mock` until the agent runtime and its credentials are deliberately configured.

Do not place credentials in Git, client-side `NEXT_PUBLIC_*` variables, issue comments, or chat messages. The existing warning about unauthenticated WebSocket access must be treated as a deployment blocker: configure `ENCEP_ACCESS_TOKEN` before exposing the tunnel.

## Rollout sequence

1. Provision Neon and Upstash accounts on their free tiers, reviewing their current quotas and any billing prompts.
2. Set secrets locally; generate Prisma Client and apply migrations against the Neon database.
3. Start the Orchestrator on the owner-controlled host and verify `GET /health`, PostgreSQL connectivity, Redis connectivity, and authenticated Socket.IO access locally.
4. Create a Cloudflare Tunnel route to the local Orchestrator. Do not expose the origin port publicly.
5. Configure the dashboard to use the HTTPS/WSS tunnel hostname, then test browser and Android connectivity.
6. Add monitoring and a documented shutdown/recovery procedure.
7. Only after the hybrid deployment is stable, evaluate replacing Socket.IO with Durable Objects and moving selected stateless API endpoints to Workers.

## Important limitations

- This plan does not make the Orchestrator available when the owner-controlled host is offline.
- Neon and Upstash free tiers have usage, storage, connection, and/or inactivity limits that can change. Verify current terms before production use.
- Cloudflare Tunnel provides connectivity, not compute capacity.
- No cloud database, Redis instance, or tunnel route is created by this document.
- No paid resource is provisioned or authorized by this change.

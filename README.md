# AIComp — AI Company Operating System

AIComp is an AI Company Operating System and virtual office dashboard for coordinating 21 specialist agent roles. **Encep** is the identity of the main AI assistant. The current V1 development target uses a **local Smart Mock Engine** as a temporary substitute for paid AI APIs. It simulates planning, specialist assignment, collaboration events, and reports. It does not call an AI service or actually execute code, edit files, browse the web, or verify software deliverables.

## Current V1 scope

- 21 defined agent roles, including CEA and 20 specialists.
- CEA-style task intake and deterministic specialist selection.
- Mock task lifecycle, collaboration, tool, and assistant events.
- PostgreSQL session metadata and Redis event history/pub-sub.
- Next.js dashboard with real-time Socket.IO updates.
- Adapter boundary retained for a future Claude integration.

## Requirements

- Node.js 22 or newer
- pnpm 9.15 or newer
- Docker with Compose

PostgreSQL 16 and Redis 7 are provided by Docker Compose. Claude Code CLI and paid API credentials are **not required** when `AICOMP_ADAPTER=mock`.

## Setup

Run the startup controller from the repository root:

```bash
bash start.sh
```

On the first run, the script creates the missing local environment files and stops so you can configure `AICOMP_AUTH_SECRET` in the root `.env`. Use a unique random value of at least 32 characters; do not commit it. Then run `bash start.sh` again.

The startup controller checks the required Node.js/pnpm versions, installs the frozen workspace dependencies, starts PostgreSQL and Redis, validates Prisma and applies migrations, starts the Orchestrator/dashboard and the configured worker mode, then waits for service health and worker readiness. It reports failure instead of claiming success when a required component is not ready.

Use `bash stop.sh` to stop the application processes and Docker Compose services. Database volumes are preserved.

Open the web app at `http://localhost:3000`. The default Orchestrator port is `4000`; its health endpoint is `http://localhost:4000/health`. In GitHub Codespaces, set `NEXT_PUBLIC_ORCHESTRATOR_URL` in `apps/web/.env.local` to the forwarded Orchestrator URL. Keep forwarded ports private unless access control has been configured.

## Rebranding note

This project now uses the AIComp identity and the `AICOMP_*` environment-variable namespace. If you are upgrading an existing Codespace, update the root `.env`, `apps/orchestrator/.env`, and `apps/web/.env.local` to use the variable names shown in `.env.example` and `apps/web/.env.example`. Keep the access-token value identical between the orchestrator and web app. The local PostgreSQL example credentials remain unchanged for compatibility with an existing Docker volume.

## Adapter mode

```env
AICOMP_ADAPTER=mock
```

Mock is the default and recommended mode during V1 development. The `claude` adapter is retained for a later phase and requires a working Claude Code CLI login. Do not enable it until its permission model and execution environment have been reviewed.

## Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection URL |
| `REDIS_URL` | Redis connection URL |
| `AICOMP_ADAPTER` | `mock` (default) or `claude` |
| `AICOMP_ORCHESTRATOR_PORT` | Orchestrator port, default `4000` |
| `AICOMP_HOOK_SECRET` | Optional hook bearer secret; generated per process if omitted |
| `AICOMP_ACCESS_TOKEN` | Socket.IO bearer token; the web client must send the same token |
| `NEXT_PUBLIC_AICOMP_ACCESS_TOKEN` | Matching browser-side token in `apps/web/.env.local` |
| `DEEPGRAM_API_KEY` | Server-side STT key; optional voice feature |
| `ELEVENLABS_API_KEY` | Server-side TTS key; optional voice feature |
| `ELEVENLABS_VOICE_ID` | Server-side default TTS voice ID |
| `NEXT_PUBLIC_ELEVENLABS_VOICE_ID` | Public voice ID used by the browser client |
| `NEXT_PUBLIC_VOICE_ENABLED` | Enable voice input UI (`true`/`false`) |
| `NEXT_PUBLIC_VOICE_TTS_ENABLED` | Enable TTS UI (`true`/`false`) |

Replace the example `AICOMP_HOOK_SECRET` and `AICOMP_ACCESS_TOKEN` with unique random values. Copy the exact access-token value to `NEXT_PUBLIC_AICOMP_ACCESS_TOKEN` in `apps/web/.env.local`. This is a lightweight single-user development gate, not a replacement for production authentication. Never expose a public Codespaces port without appropriate access controls.

## Commands

| Command | Purpose |
|---|---|
| `bash start.sh` | Start PostgreSQL, Redis, and the web/orchestrator development processes |
| `bash stop.sh` | Stop the development processes and all services in the default Docker Compose project |
| `pnpm dev` | Start the web app and orchestrator directly (without managing Docker services) |
| `pnpm build` | Build workspace packages and applications |
| `pnpm typecheck` | Run TypeScript checks |
| `pnpm lint` | Run the configured TypeScript validation pass |
| `pnpm --filter @aicomp/orchestrator test` | Run orchestrator tests |
| `pnpm db:generate` | Generate Prisma client |
| `pnpm db:migrate` | Apply Prisma development migrations |

## Project layout

```text
apps/orchestrator/  Backend, adapters, Smart Mock Engine, Prisma
apps/web/           Next.js dashboard and voice API routes
packages/shared/    Shared agent roles, types, events, and utilities
docs/               Product, architecture, and implementation notes
```

## Important limitation

A successful Mock run proves that the orchestration simulation and UI event flow work. It does **not** prove that agents can perform real work. Real file operations, shell execution, web access, artifact verification, and autonomous recovery are separate capabilities that must be implemented and tested before the later AI-powered phase.

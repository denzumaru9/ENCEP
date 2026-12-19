# ENCEP — Offline-first AI Assistant

ENCEP is an AI Company Operating System and virtual office dashboard for coordinating 21 specialist agent roles. The current V1 supports a **multi-provider AI adapter** (Inferway first by default, with Gemini and other configured providers as fallbacks) and a deterministic local Smart Mock Engine for tests/offline mode. The AI adapter generates assistant responses; it does not by itself execute code, edit files, browse the web, or verify software deliverables.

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

PostgreSQL 16 and Redis 7 are provided by Docker Compose. Claude Code CLI is not required for `ENCEP_ADAPTER=ai`. Inferway uses `INFERWAY_API_KEY` as a server-side secret.

## Setup

```bash
# Install dependencies
pnpm install

# Create environment file
cp .env.example .env
# Prisma CLI also checks the orchestrator package directory for .env
cp .env apps/orchestrator/.env
cp apps/web/.env.example apps/web/.env.local

# Start PostgreSQL and Redis
docker compose up -d

# Generate Prisma client and apply migrations
pnpm db:generate
pnpm db:migrate

# Start the web app and orchestrator
pnpm dev
```

Open the web app at `http://localhost:3000`. The orchestrator listens on port `4000`; its health endpoint is `http://localhost:4000/health`. In GitHub Codespaces, update `NEXT_PUBLIC_ORCHESTRATOR_URL` in `apps/web/.env.local` to the forwarded port 4000 URL, and make sure both forwarded ports are available to the browser. Keep forwarded ports private unless access control has been configured.

## Rebranding note

This project uses the ENCEP identity and the `ENCEP_*` environment-variable namespace. Legacy `RIGELHQ_*` and `AICOMP_*` environment-variable names are not mapped automatically by the current configuration. If you are upgrading an existing Codespace, rename the old variables in the root `.env`, `apps/orchestrator/.env`, and `apps/web/.env.local` to the exact names shown in `.env.example` and `apps/web/.env.example`. Keep the access-token value identical between the orchestrator and web app. The local PostgreSQL example credentials remain unchanged for compatibility with an existing Docker volume.

## Adapter mode

```env
ENCEP_ADAPTER=ai
```

The `ai` adapter is the default provider gateway. It tries providers in `ENCEP_PROVIDER_ORDER`; Inferway is first by default, followed by Gemini and other configured providers. `mock` is for offline/test simulation. The `claude` adapter requires a working Claude Code CLI login and a separate permission review.

## Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection URL |
| `REDIS_URL` | Redis connection URL |
| `ENCEP_ADAPTER` | `ai` (default), `mock`, or `claude` |\n| `INFERWAY_API_KEY` | Server-side Inferway API key (secret) |\n| `INFERWAY_BASE_URL` | Inferway OpenAI-compatible base URL, default `https://api.inferway.ai/v1` |\n| `INFERWAY_MODEL` | Inferway model ID; defaults to `inferway/qwen3.8-27b-uncensored` |\n| `ENCEP_PROVIDER_ORDER` | Provider fallback order; default starts with `inferway,gemini` |\n| `ENCEP_MAX_OUTPUT_TOKENS` | Maximum output tokens requested from compatible providers |\n| `ENCEP_PROVIDER_TIMEOUT_MS` | Provider request timeout in milliseconds |
| `ENCEP_ORCHESTRATOR_PORT` | Orchestrator port, default `4000` |
| `ENCEP_HOOK_SECRET` | Optional hook bearer secret; generated per process if omitted |
| `ENCEP_ACCESS_TOKEN` | Socket.IO bearer token; the web client must send the same token |
| `NEXT_PUBLIC_ENCEP_ACCESS_TOKEN` | Matching browser-side token in `apps/web/.env.local` |
| `DEEPGRAM_API_KEY` | Server-side STT key; optional voice feature |
| `ELEVENLABS_API_KEY` | Server-side TTS key; optional voice feature |
| `ELEVENLABS_VOICE_ID` | Server-side default TTS voice ID |
| `NEXT_PUBLIC_ELEVENLABS_VOICE_ID` | Public voice ID used by the browser client |
| `NEXT_PUBLIC_VOICE_ENABLED` | Enable voice input UI (`true`/`false`) |
| `NEXT_PUBLIC_VOICE_TTS_ENABLED` | Enable TTS UI (`true`/`false`) |

Replace the example `ENCEP_HOOK_SECRET` and `ENCEP_ACCESS_TOKEN` with unique random values. Copy the exact access-token value to `NEXT_PUBLIC_ENCEP_ACCESS_TOKEN` in `apps/web/.env.local`. This is a lightweight single-user development gate, not a replacement for production authentication. Never expose a public Codespaces port without appropriate access controls.

## Commands

| Command | Purpose |
|---|---|
| `pnpm dev` | Start all development services |
| `pnpm build` | Build workspace packages and applications |
| `pnpm typecheck` | Run TypeScript checks |
| `pnpm lint` | Run the configured TypeScript validation pass |
| `pnpm --filter @encep/orchestrator test` | Run orchestrator tests |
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

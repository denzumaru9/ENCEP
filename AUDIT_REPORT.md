# ENCEP ZIP Audit, Repair & Rebrand Report

Audit basis: the legacy source snapshot supplied for the initial audit. This report describes that snapshot and the edits made to its repaired copy; it does not claim that the user's live Codespace was modified at that time.

## Project target used for this audit

V1 must run with `ENCEP_ADAPTER=mock`, without paid AI API calls or a Claude Code login. The Mock implementation must clearly label simulated activity and must not pretend it created files or executed real tools. The Claude adapter remains a later, optional integration.

## Repairs made

### Mock engine and agent flow

- Added `apps/orchestrator/src/engine/smart-mock-engine.ts`.
- Added deterministic specialist selection using agent configuration plus Indonesian/English keyword hints.
- Added simulated CEA planning, specialist lifecycle events, collaboration events, mock tool events, specialist summaries, and a final CEA report.
- Every Mock report explicitly says it is a simulation and that no AI provider, external tools, or file operations were used.
- Added tests for specialist selection, direct routing, and Mock adapter lifecycle.
- Made the Claude adapter load dynamically, so Mock mode does not load or initialize the Claude SDK adapter at runtime.

### Session and event handling

- Fixed Claude process registry keys so multiple sessions using the same CEA config do not overwrite one another.
- Scoped Claude tool-use-to-agent mappings to each CLI process.
- Added session resume support after hibernation and recovery of sessions left ACTIVE after an unclean server restart.
- Added database cleanup if session persistence fails after adapter creation.
- Added validation for chat and session inputs.
- Corrected Redis event history to replay the latest events in chronological order and to support incremental reads after a stream ID.
- Added approximate Redis Stream trimming to limit unbounded event growth.
- Wired the existing SessionSwitcher into the ChatBar and added create/switch actions.

### Security and runtime

- Removed `--dangerously-skip-permissions` from the optional Claude CLI launch.
- Added a random hook secret when one is not supplied, bearer-token validation, JSON content-type validation, and a 1 MB hook payload limit.
- Added optional Socket.IO bearer-token validation and a 1 MB Socket.IO message limit.
- Removed the macOS-only AppleScript terminal launch and replaced it with a clear Codespaces instruction.
- Added an Orchestrator `/health` endpoint.
- Corrected HTTP request routing so Socket.IO owns `/socket.io/` requests.
- Improved startup listen error handling and graceful shutdown ordering.
- Added voice request size limits and provider error handling. Voice API keys remain server-side; public configuration contains only non-secret settings.

### Workspace and project hygiene

- Added a real build output for `@encep/shared` and changed package exports to `dist` artifacts.
- Made the Turbo dev pipeline build shared packages before starting the apps.
- Replaced the unconfigured `next lint` command with the repository's configured TypeScript validation command.
- Removed the stray editor swap file and the npm lockfile from the pnpm workspace.
- Updated the README for the actual ports, Mock-first mode, setup steps, and limitations.
- Added `apps/web/.env.example` for browser-side Codespaces configuration.

## Checks performed

| Check | Result |
|---|---|
| ZIP extraction and file inventory | Passed |
| TypeScript/TSX syntax transpilation | 64 files, 0 syntax diagnostics |
| JSON parsing | 10 files, 0 errors |
| YAML parsing | Passed for workspace and Docker Compose files |
| Shell syntax (`bash -n`) | Passed |
| Relative and `@/` import existence scan | 0 missing imports |
| Agent role/config IDs | 21 roles, 21 configs, all unique and matching |
| Shared package TypeScript build | Passed with installed global TypeScript |
| Orchestrator source type-check using temporary dependency stubs | Passed; not a substitute for real dependency type-checking |
| SmartMockEngine specialist-selection smoke tests | Passed for website, security, load testing, and E2E prompts |
| MockAdapter create/send/close smoke test | Passed |
| SessionGateway create/send/target routing/hibernate/resume/stop smoke test | Passed with an in-memory Prisma test double |
| EventBus latest and incremental history smoke test | Passed with a Redis test double |

## Remaining blockers and known limitations

These items were not honestly verifiable or are still incomplete in this ZIP:

1. Full `pnpm install`, monorepo typecheck, Next production build, Prisma validation/migrations, and Vitest were not run here because pnpm and the project dependency tree were not available in this audit runtime; the real dependency installation/build was therefore not attempted. Run them in Codespaces after installing dependencies.
2. The lockfile records `@anthropic-ai/claude-agent-sdk@0.2.76` with a Zod 4 peer requirement while the orchestrator currently declares Zod 3. Mock mode avoids loading the Claude adapter, but this must be resolved and the pnpm lockfile regenerated before enabling Claude mode.
3. The Claude CLI adapter was not tested against a real Claude CLI process. Keep `ENCEP_ADAPTER=mock` for V1.
4. The Smart Mock Engine simulates orchestration and reports; it does not create or edit project files, execute shell commands, browse the web, or perform real QA.
5. Session metadata is persisted in PostgreSQL, but full chat transcript persistence/restoration is not yet implemented. The browser store keeps messages per session only during the client lifetime; Redis event replay is limited to recent events.
6. `HookReceiver` collaboration/reporting state is global rather than isolated per Claude session. That needs a session-scoped state model before concurrent real Claude sessions are considered reliable.
7. `FileWatcher` currently logs observed team/task JSON changes; it does not publish structured task/team updates to the EventBus.
8. `AgentDefinitionBuilder` is present but is not connected to the active Claude CLI execution path. The Claude adapter migration needs a deliberate specialist-definition integration.
9. Voice routes have request-size limits, but no per-user rate limiting. Keep the web port private until proper user authentication and rate limiting exist.
10. The Socket.IO token is a lightweight single-user development gate. Because the browser must possess it, it is not production-grade authentication. Replace example secrets and keep Codespaces forwarded ports private.
11. Remote terminal launch is intentionally unsupported from the browser; use the Codespaces Terminal panel.
12. Some older design/implementation documents describe earlier ports, APIs, or adapter behavior. They are historical planning documents and were not rewritten as if they described the current implementation.

## Required verification in GitHub Codespaces

After replacing the project with this repaired copy:

```bash
pnpm install
cp .env.example .env
cp .env apps/orchestrator/.env
cp apps/web/.env.example apps/web/.env.local
# Set the same random access token in .env and apps/web/.env.local.
# Set NEXT_PUBLIC_ORCHESTRATOR_URL to the forwarded port 4000 URL in Codespaces.
docker compose up -d
pnpm db:generate
pnpm db:migrate
pnpm typecheck
pnpm build
pnpm --filter @encep/orchestrator test
pnpm dev
```

Check `http://localhost:4000/health` (or the forwarded port URL) and confirm the response reports `adapter: "mock"`.


## ENCEP Rebrand

- Product name: **ENCEP**
- Tagline: **AI Company Operating System**
- Renamed root workspace and npm package scope to `@encep/*`.
- Renamed environment variable namespace from `RIGELHQ_*` to `ENCEP_*` and browser token to `NEXT_PUBLIC_ENCEP_ACCESS_TOKEN`.
- Updated UI metadata, header label, logs, prompts, Redis key prefixes, hook script/configuration, README, plans, and specifications.
- Renamed the Claude hook forwarding script to `.claude/hooks/send-to-aicomp.sh`.
- Retained the existing visual theme palette values; their internal CSS token namespace was renamed to `encep-*` without changing colors.
- No live Codespace, Git remote, or external deployment settings were changed by editing this ZIP.

- Kept the existing local PostgreSQL role/database identifiers as a compatibility detail for existing Docker volumes; this is not user-facing product branding.

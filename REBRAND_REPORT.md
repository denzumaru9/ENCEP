# ENCEP Identity Migration Report

**Product:** ENCEP  
**Tagline:** AI Company Operating System

## Scope

The source snapshot was rebranded from the previous RigelHQ/Claude Office naming to ENCEP. The Mock-first V1 architecture and its behavior were intentionally retained.

## Updated

- Root workspace name: `aicomp`
- Workspace packages: `@aicomp/shared`, `@aicomp/web`, `@aicomp/orchestrator`
- Environment namespace: `ENCEP_*` and `NEXT_PUBLIC_ENCEP_*`
- Web title, description, top bar, backend logs and agent prompts
- Redis channel/stream prefixes and Claude hook script path
- Documentation, historical plans/specs, lockfile and root folder
- CSS theme variable/class namespace: `aicomp-*` (colors unchanged)

## Compatibility notes

1. Existing Codespaces `.env` files must be updated from `RIGELHQ_*` to `AICOMP_*`. The supplied `.env.example` contains the new names.
2. Update any GitHub Codespaces secrets, repository secrets, deployment variables, or scripts that still use the old environment variable names.
3. The archive does not change Git remotes, repository names, Codespaces secrets, or an already-running database volume.
4. Existing browser theme preference is read from the new `aicomp-theme` key; users may need to choose their theme again.
5. The existing local PostgreSQL role/database identifiers (`rigelhq`) are intentionally retained only as an internal compatibility detail so an existing Docker volume is not silently broken. They are not the product name and must not be used as production credentials.

## Verification

This report records static rebrand checks. Full install/build/typecheck/integration verification requires installing dependencies and running the project in its target Codespaces environment.

## Static verification results

- 65 TypeScript/TSX source files scanned with the installed TypeScript transpiler: **0 syntax diagnostics**.
- 10 JSON files parsed successfully.
- 4 YAML files parsed successfully (`pnpm-lock.yaml`, both Docker Compose files, and `turbo.json`).
- All workspace package names and `@aicomp/shared` workspace dependencies checked for consistency.
- Relative TypeScript imports checked: **no missing relative imports** (including `.js` specifiers that resolve to TypeScript source under NodeNext conventions).
- Claude hook shell script passed `bash -n`.
- Legacy product identifiers are absent from executable source and runtime configuration. The old PostgreSQL role/database labels are deliberately retained only to preserve compatibility with an existing local Docker volume.

A full dependency-backed typecheck, production build, Prisma migration, and live integration test were not run because pnpm could not be bootstrapped in this environment (the package registry was unreachable). Run those checks in GitHub Codespaces after installing dependencies.

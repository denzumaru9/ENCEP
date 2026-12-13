# ENCEP Identity Migration Report

**Product:** ENCEP  
**Tagline:** AI Company Operating System

## Scope

The source snapshot was rebranded from the previous RigelHQ/Claude Office naming to ENCEP. The Mock-first V1 architecture and its behavior were intentionally retained.

## Updated

- Root workspace name: `encep`
- Workspace packages: `@encep/shared`, `@encep/web`, `@encep/orchestrator`
- Environment namespace: `ENCEP_*` and `NEXT_PUBLIC_ENCEP_*`
- Web title, description, top bar, backend logs and agent prompts
- Redis channel/stream prefixes and Claude hook script path
- Documentation, historical plans/specs, lockfile and root folder
- CSS theme variable/class namespace: `encep-*` (colors unchanged)

## Compatibility notes

1. Existing Codespaces `.env` files must be updated from `RIGELHQ_*` to `ENCEP_*`. The supplied `.env.example` contains the new names.
2. Update any GitHub Codespaces secrets, repository secrets, deployment variables, or scripts that still use the old environment variable names.
3. The archive does not change Git remotes, repository names, Codespaces secrets, or an already-running database volume.
4. Existing browser theme preference is read from the new `encep-theme` key; users may need to choose their theme again.
5. The existing local PostgreSQL role/database identifiers (`rigelhq`) are intentionally retained only as an internal compatibility detail so an existing Docker volume is not silently broken. They are not the product name and must not be used as production credentials.

## Compatibility impact

- Android namespace and application ID are now `com.encep.app`. Android treats this as a separate application from older `com.aicomp.app` installs; it cannot update that app or inherit its private data automatically.
- Runtime environment variables use only the `ENCEP_*` and `NEXT_PUBLIC_ENCEP_*` namespaces. Existing local environment files and deployment secrets must be renamed.
- Workspace package scope is now `@encep/*`; run `pnpm install` after pulling these changes.

## Verification status

The rebrand was applied to the development branch and targeted source/manifests were inspected. The current commit has **not** yet passed a dependency-backed typecheck, test suite, Android build, APK signing check, or device installation test. GitHub Actions has not returned a workflow run for the current head. Do not treat any earlier APK or CI result as validation of this rebrand commit.

The previous static audit notes below describe an earlier source snapshot and are not evidence that this current branch has passed the same checks.

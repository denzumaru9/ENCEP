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

The rebrand and Android offline-core code at commit `1583edd295ada7a8416e5924361c702db6c99bb6` passed the following GitHub Actions pull-request workflows:

- ENCEP Workspace Validation, run `49150119353`: dependency install with frozen lockfile, Prisma generation, TypeScript validation, backend unit tests, workspace build, Android unit tests, and debug APK build — **success**.
- Android Offline Core, run `49150119295`: Android unit tests, debug APK build, persistent release signing setup, signed release build, package/version/fingerprint verification, and signed artifact upload — **success**.
- Signed release artifact ID: `16691582123`; package `com.encep.app`; version `0.5.0` / versionCode `5`; certificate SHA-256 matches the pinned ENCEP fingerprint.

These checks validate the code at the stated SHA, not device installation or data migration. The Android package identity change from `com.aicomp.app` to `com.encep.app` means the new app cannot update the old package in place. A physical-device install/update test and review of local data migration remain outstanding. Documentation-only commits after the tested code SHA must not be misrepresented as a new application-code validation.

The previous static audit notes below describe an earlier source snapshot and are not evidence for the current branch.

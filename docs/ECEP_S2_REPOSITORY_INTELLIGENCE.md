# ECEP-S2 — Repository Intelligence Baseline

**Status:** Implementasi awal dan inventaris nyata sedang divalidasi; belum diterima.  
**Repository:** `denzumaru9/encep`  
**Branch baseline:** `main`  
**Exact baseline commit:** `e56ea466935ec53f0e0ae4a4b870dd1764c46c86`  
**Git tree SHA:** `2baeac44e991b9e3126feb6ed0f24d5f8b98547e`  
**Recursive tree response:** 192 entries, not truncated.  
**Tracked blobs:** 134.  
**Inventory paths retained:** 134.  
**Sensitive-path entries excluded:** 0. Two `.env.example` templates are retained as path metadata; no environment-file contents are read.

## 1. Scope

S2 establishes a reproducible, provenance-bound inventory of repository
structure. It does not execute repository code, install dependencies, read
secret files, write into the inspected repository, or grant Git permissions.

The inventory is tied to repository identity, branch, full commit SHA, and
Git tree SHA. A changed repository, branch, commit, or tree invalidates the
snapshot and marks it stale.

## 2. Observed repository structure

The recursive Git tree API was queried against the exact baseline commit.
The response was complete (`truncated=false`).

| Area | Retained tracked files |
|---|---:|
| Android client | 20 |
| TypeScript orchestrator / ECEP | 28 |
| Web application | 35 |
| Shared package | 19 |
| Documentation | 12 |
| GitHub workflows | 3 |
| Root and workspace configuration | 7 |
| Other | 10 |
| **Total retained** | **134** |

The complete tracked tree contained 134 blob entries, all retained as path
metadata. The two `.env.example` files are sample templates, not secret
files. No environment-file contents are read: only allowlisted package
manifests are eligible for content reads.

## 3. Workspace and technology map

- Root workspace: pnpm 9.15.0, Node.js >=22, Turbo.
- Workspace globs: `apps/*` and `packages/*`.
- `apps/android/`: native Android Java client, Gradle, Room persistence,
  Android unit tests and debug APK workflow.
- `apps/orchestrator/`: TypeScript ESM backend, Node.js, Vitest, Prisma,
  PostgreSQL/Redis integrations, Socket.IO, adapter/service/engine layers.
- `apps/web/`: Next.js/React/TypeScript interface, API routes, components,
  hooks and state.
- `packages/shared/`: shared TypeScript types, constants and utilities.
- `.github/workflows/`: workspace validation, Android offline-core checks,
  and ECEP inventory workflow.
- `docs/`: architecture decisions, product documentation and ECEP records.

The repository contains four npm package manifests: root, orchestrator, web,
and shared. Android is a Gradle project and is inventoried as its own area,
not an npm package.

## 4. Implemented inventory contract

Source: `apps/orchestrator/src/ecep/repository-intelligence.ts`.

- Accepts a read-only tree provider and explicit repository identity.
- Requires repository, branch, full commit SHA, and tree SHA.
- Normalizes and validates relative paths; rejects traversal paths.
- Records file path, blob SHA, size, area, kind, language, and entry-point hint.
- Identifies tests, API routes, workflows, configuration and documentation.
- Reads only allowlisted `package.json` manifests; records package names,
  versions, scripts, and dependency names, not secret values.
- Excludes actual `.env` variants (while retaining `.env.example`, `.env.sample`,
  and `.env.template`), credential, private-key and keystore paths before any
  file-content read.
- Produces deterministic sorted records and a SHA-256 fingerprint.
- Exposes stale detection for repository, branch, commit, or tree changes.

The GitHub provider is implemented in
`apps/orchestrator/src/ecep/github-repository-tree-source.ts`. It records the event branch and pins the immutable expected commit SHA,
remains stable if that branch advances during CI, rejects truncated trees,
and reads only package.json manifests through read-only GitHub API requests.
The CI runner reproduces the inventory on the exact PR head using the
workflow's contents:read token; it emits provenance and aggregate counts,
not file contents. No shell execution or repository write access is granted.

## 5. Tests added

Source: `apps/orchestrator/src/ecep/repository-intelligence.test.ts`.

Tests cover:
- Deterministic inventory and provenance fields.
- GitHub adapter exact-commit pinning, truncated-tree rejection, and manifest-only reads.
- Package/dependency and workspace-boundary discovery.
- Test, API and workflow classification.
- Secret-path exclusion and proof that excluded paths are never read.
- Stale detection when repository, branch, commit, or tree changes.
- Invalid identity and unsafe path rejection.
- Malformed package manifest failure.

## 6. Acceptance status and remaining verification

S2 acceptance requires all of the following:
1. Reproduce the inventory against the real repository and retain exact
   repository, branch, commit SHA, tree SHA and non-truncated result.
2. Run the implementation and its tests in CI on the exact PR head.
3. Verify the snapshot becomes stale after a branch/commit/tree change.
4. Verify sensitive paths are excluded before content reads and no secret
   content appears in output.
5. Review the inventory schema and classification for false positives and
   missing workspace areas.

The historical `ECEP-S0 Inventory Reproduction` workflow verifies a separate
older S0 audit commit and is not counted as S2 evidence. A dedicated
workspace-validation step now invokes the S2 GitHub provider against the
exact pull-request head SHA, pins the immutable event commit even if the branch later advances, and rejects a truncated tree, and
writes a provenance-bound `ecep-inventory.json` artifact containing file
metadata and aggregate data (never file contents), and uploads it for 14 days.
This exact-head step and artifact must be verified on the final PR head before
S2 can be accepted. S2 remains unaccepted. No shell execution, code execution,
merge, release or deployment capability is implied by S2.

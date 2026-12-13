# ECEP-S0 — Repository & Architecture Baseline

**Status:** Baseline audit documented; acceptance review remains open.  
**Repository:** `denzumaru9/encep`  
**Branch:** `mobile/offline-first-android-core`  
**Audit commit:** `1837fb6deabac6458a1ff01acf59086aef54ca2f`  
**Git tree SHA:** `1837fb6deabac6458a1ff01acf59086aef54ca2f`  
**Audit date:** 2026-12-14  
**Parent roadmap:** `ROADMAP.txt` — Fase 0, Repository Stabilization & Audit  
**ECEP substage:** ECEP-S0 — Scope, Architecture, and Contract Baseline

## 1. Scope and governance

This baseline is a supporting engineering artifact for Fase 0. It does not
create a new product phase, change the 31-phase sequence, or authorize merge,
release, deployment, production changes, or autonomous code execution.

The active branch is a Draft/open PR #1 against `main`. The PR head at audit
time is the commit above. No merge or deployment is part of this work.

ECEP Core should be a lightweight engineering foundation, not a second
assistant and not an autonomous privileged process. It must consume explicit
project context, produce inspectable plans/evidence, and remain separate from
the ENCEP user-facing conversation and Android UI.

## 2. Reproducible repository inventory

The inventory was obtained from Git's recursive tree API for the exact audit
commit. It contains **126 tracked files** (not counting directories).

| Area | Tracked files | Observed responsibility |
|---|---:|---|
| `apps/` | 78 | Android client, web UI, TypeScript orchestrator |
| `packages/` | 19 | Shared TypeScript types, constants, utilities |
| `docs/` | 10 | Architecture decisions, ECEP baseline, PRD, plans/specs |
| `.github/` | 2 | Workspace validation and Android release workflows |
| Root policy/config/docs | 17 | Roadmap, command, subroadmap, manifests, lockfile, Docker and reports |

Reproduce the tracked-file inventory from a local clone:

```bash
git checkout 1837fb6deabac6458a1ff01acf59086aef54ca2f
git ls-tree -r --name-only HEAD
git ls-tree -r --name-only HEAD | wc -l
```

The recorded tree SHA is the provenance anchor. Re-run the inventory against
the intended branch/commit before relying on it after any repository change.

### Main repository boundaries

- `apps/orchestrator/`: Node.js 22+, TypeScript 5.7, ESM, pnpm workspace,
  Turbo, Vitest, Prisma, PostgreSQL, Redis, Socket.IO and adapters.
- `apps/web/`: Next.js/React/TypeScript user interface and voice routes.
- `apps/android/`: native Android Java client, Room persistence and local
  conversation/task logic. It is a client, not the right home for repository
  engineering policy or code-analysis workloads.
- `packages/shared/`: TypeScript shared contracts, agent/event types,
  constants and utilities. It is currently a small shared domain package.
- `.github/workflows/`: workspace validation and Android build/signing gates.
- `ROADMAP.txt`, `command.txt`, `subroadmap.txt`: project direction,
  operator procedure and ECEP technical subroadmap respectively.

### Toolchain facts observed

- Root package manager: pnpm 9.15.0; Node engine >=22.
- Workspace globs: `apps/*` and `packages/*`.
- TypeScript base config is strict and targets ES2022.
- Orchestrator tests use Vitest with Node environment and
  `src/**/*.test.ts`.
- Workspace CI installs with frozen lockfile, generates Prisma client,
  runs typecheck, orchestrator tests and workspace build.
- Android CI separately runs Android unit tests and debug build; the Android
  offline-core workflow separately validates release signing.
- Existing package-level patterns use `src/`, package-local `tsconfig.json`,
  `package.json` scripts and Vitest tests.

## 3. Existing components and reuse boundaries

| Existing component | Responsibility already present | ECEP treatment |
|---|---|---|
| `apps/orchestrator/src/config.ts` | Runtime environment validation with Zod | Reuse validation conventions; do not reuse runtime secrets/config as engineering policy |
| `apps/orchestrator/src/adapters/` | Adapter contract and Claude/mock adapters | Separate from ECEP; ECEP must not assume an adapter is a safe code executor |
| `apps/orchestrator/src/services/event-bus.ts` | Runtime event transport | Optional future reporting integration; not a policy/evidence source |
| `apps/orchestrator/src/services/session-gateway.ts` | User session and agent orchestration | Keep ECEP policy decisions outside session execution |
| `apps/orchestrator/src/engine/smart-mock-engine.ts` | Explicitly deterministic workflow simulation | Never treat mock events as implementation/test evidence |
| `packages/shared/src/types/` | Shared product/runtime contracts | Reuse only stable, domain-neutral types where appropriate |
| `apps/android/app/src/main/java/com/encep/app/` | Lightweight mobile client and local data | Keep ECEP Core out of Android process; no added mobile load |
| `.github/workflows/` | Actual CI/build/test/signing evidence | Evidence source, tied to exact commit and workflow run |

No existing component has been verified as a complete ECEP Kernel,
Roadmap Reader, Evidence Registry, Quality Gate or authorized engineering
controller. Do not claim these capabilities already exist.

## 4. ECEP Core target boundary

**Recommended initial placement:** a new isolated workspace package
`packages/ecep-core/`, subject to the ECEP-S0 acceptance review before
implementation begins.

Reasoning:
- It is a pure TypeScript workspace package and fits the existing pnpm,
  strict TypeScript and package-test conventions.
- It can be tested without starting PostgreSQL, Redis, the web UI or Android.
- It avoids coupling engineering policy to the long-running orchestrator
  bootstrap, which currently initializes database and Redis services.
- It keeps the Android client small and offline-first.
- It can later be consumed by an authorized orchestrator service without
  granting the package direct repository write permissions.

No package, dependency or source-code changes are made by this baseline.

## 5. Module contracts and permission boundaries

These are proposed contracts for later implementation, not claims of existing
code. All interfaces should be immutable at module boundaries where practical.

| Module | Input | Output | Dependency | Permission boundary | Minimum tests |
|---|---|---|---|---|---|
| ECEP Kernel | Explicit project context and registered module descriptors | Validated lifecycle/context result | TypeScript types only | No filesystem/network/process write by default | Invalid descriptor, duplicate module, lifecycle failure |
| Roadmap Reader | Caller-supplied repository root and policy-file paths | Parsed roadmap snapshot with source path and content hash | Node read-only filesystem adapter | Read only the three policy documents; no writes | Missing file, unreadable file, malformed/ambiguous phase, stale snapshot |
| Command Policy Reader | `command.txt` text/path and command identifier | Operator-rule snapshot | Roadmap Reader contracts | Read-only; does not turn operator command into runtime authorization | Missing rules, unknown command, command/roadmap conflict |
| Repository Intelligence | Explicit root and commit/tree identity | File/package inventory and provenance | Read-only Git/tree adapter | No secret-file contents; no network by default | Stable inventory, ignored/generated paths, stale commit |
| Engineering Planner | Approved requirement, roadmap snapshot, repository inventory | Work item with scope, risks, dependencies and checks | Kernel + policy + inventory contracts | Plan only; no patch/write/execute | Out-of-phase request, missing dependency, incomplete acceptance |
| Evidence Registry | Test/build/CI/review evidence and exact commit SHA | Append-only evidence records and freshness decision | Shared evidence types | No credential storage; references only to logs/artifacts | SHA mismatch, stale evidence, missing provenance |
| Quality Gate | Explicit test/check plan and runner result | Gate result with findings | Planner + Evidence Registry | Initially consume externally run checks; no arbitrary command execution | Pass/fail/timeout/unknown result handling |
| Execution Controller | Approved work item and explicit approval record | State transition and audit event | Kernel + Planner + Gate | No merge/release/deploy; later execution requires isolated runner and scoped approval | Missing approval, scope mismatch, cancellation, duplicate request |
| Engineering Knowledge | Reviewed decision and evidence references | Versioned decision/lesson record | Evidence Registry | No policy mutation or automatic self-training | Provenance, versioning, invalidation, review required |

### Initial data contracts

The first code milestone should define small, versioned, dependency-light
interfaces for:

- `ProjectContext`: repository identity, branch, exact commit SHA and
  policy-document provenance.
- `PolicySnapshot`: source path, content hash, parse status, active phase,
  and policy conflicts.
- `WorkItem`: objective, roadmap basis, allowed scope, dependencies,
  risk level, acceptance checks and approval requirement.
- `EvidenceRecord`: evidence type, exact commit SHA, source reference,
  result, timestamp and freshness status.
- `ApprovalRecord`: action, scope, approver reference and decision; never
  credentials or secrets.

Final schemas must be driven by repository findings and tests. Avoid adding
database tables, Redis channels, external services or dependencies until a
specific acceptance requirement demonstrates the need.

## 6. Dependency order

```text
Kernel contracts
  └── Policy readers (ROADMAP + subroadmap + command)
        └── Repository inventory
              └── Engineering planner
                    └── Evidence registry
                          └── Quality gate
                                └── Authorized execution controller
                                      └── Engineering knowledge/evolution
```

This is a technical dependency proposal only. It does not change the
official ENCEP phase order. No execution controller implementation is
permitted before its security and approval boundaries are tested.

## 7. Fase 0 relevance and non-goals

The ECEP work in this baseline supports Fase 0 by making policy context,
repository structure, dependencies and validation evidence explicit.
It does not replace any Fase 0 acceptance gate.

Not in scope now:
- Autonomous code editing or command execution.
- Multi-agent engineering execution.
- AI-provider/model integration.
- Android UI or APK changes.
- Database/Redis schema changes.
- New external dependency or paid service.
- Merge, release, deployment or production changes.

## 8. Validation evidence at audit time

- Branch head: `1837fb6deabac6458a1ff01acf59086aef54ca2f`.
- PR #1: open, Draft, base `main`; no merge/deploy.
- Workspace Validation push run `49151449079`: success.
- Workspace Validation PR run `49151455632`: success.
- Android Offline Core PR run `49151455651`: in progress at audit time.
- CI results above apply to the recorded head only. A documentation commit
  made after this audit requires fresh CI on its resulting exact SHA.
- Existing earlier application validation and signing evidence remains
  tied to its own previously recorded code SHA; it is not transferred to a
  future ECEP code commit.

## 9. ECEP-S0 acceptance checklist

| Criterion | Evidence | Status |
|---|---|---|
| Repository map is reproducible | Exact Git tree SHA and local reproduction commands above | Documented; independent reproduction pending |
| Module responsibility/input/output/dependency/permission/test contracts defined | Section 5 | Documented |
| No unjustified duplication | Existing component reuse map in section 3; no ECEP implementation duplicated | Documented; review pending |
| Baseline tied to exact commit | Branch head and tree SHA above | Recorded |
| Current CI evidence inspected | Exact-head workflow runs in section 8 | Workspace passed; Android run pending |

**ECEP-S0 is not yet accepted.** Acceptance requires independent review of
this baseline, confirmation that the inventory reproduces, and a final check
of the relevant CI on the commit containing this document. Until then,
ECEP-S1 implementation remains blocked by the subroadmap dependency rule.

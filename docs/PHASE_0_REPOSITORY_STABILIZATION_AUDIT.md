# Phase 0 — Repository Stabilization & Audit

**Roadmap position:** Phase 0 of 31 (Phase 0–30).  
**Status:** Repository and CI foundation is present; the historical Phase 0 acceptance record is now explicit. This document does not certify production readiness.

## Goal

Establish a reproducible, inspectable repository baseline before feature phases: a defined workspace, pinned toolchain, repeatable dependency installation, database and cache services for tests, schema/migration validation, automated quality checks, and a health smoke test.

## Evidence in the current repository

- pnpm workspace covers `apps/*` and `packages/*`.
- Root package pins pnpm 9.15.0 and requires Node.js 22 or newer.
- GitHub Actions CI provisions PostgreSQL 16 and Redis 7.
- CI installs from the lockfile, generates Prisma client, validates Prisma schema, applies migrations, runs orchestrator tests, typechecks, builds, and smoke-tests the Orchestrator health endpoint in Mock mode.
- README documents setup, environment variables, local services, commands, and the Mock-first adapter boundary.

## Acceptance checklist

- [x] Monorepo workspace and package manager are declared.
- [x] Node.js and pnpm toolchain requirements are declared.
- [x] Reproducible dependency installation uses the lockfile in CI.
- [x] CI provisions PostgreSQL and Redis test services.
- [x] Prisma generation, schema validation, and migrations are part of CI.
- [x] Typecheck, orchestrator tests, workspace build, and health smoke test are part of CI.
- [x] CI health smoke test verifies the Orchestrator is running in Mock mode.
- [x] README describes the local development setup and warns against public exposure without access controls.
- [ ] Independent review of the complete repository security baseline.
- [ ] Production deployment configuration and operational runbook are approved.

## Exit boundary

Phase 0 repository stabilization is sufficiently established to support the later development phases, but security review and production configuration remain open release gates. A green CI run validates the automated checks only; it does not certify production security, data recovery, or operational readiness.

## Verification

Use the current exact branch/PR head and its GitHub Actions result as the verification record. Do not copy a previous CI result forward to a newer commit without checking the SHA.

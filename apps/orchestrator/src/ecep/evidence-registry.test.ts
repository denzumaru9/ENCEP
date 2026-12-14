import { describe, expect, it } from 'vitest';
import {
  evaluateQualityGate,
  EvidenceRegistry,
  InMemoryEvidenceStore,
  isEvidenceFresh,
  validateEvidenceRecord,
  type EvidenceRecord,
} from './evidence-registry.js';

const sha = 'a'.repeat(40);
const otherSha = 'b'.repeat(40);
const now = '2026-12-14T12:00:00.000Z';

function evidence(overrides: Partial<EvidenceRecord> = {}): EvidenceRecord {
  return {
    id: 'unit-tests',
    kind: 'test',
    outcome: 'passed',
    commitSha: sha,
    source: 'vitest',
    observedAt: '2026-12-14T11:00:00.000Z',
    summary: 'Backend unit tests passed',
    ...overrides,
  };
}

describe('ECEP evidence registry and quality gates', () => {
  it('validates and records evidence with exact commit provenance', async () => {
    const registry = new EvidenceRegistry(new InMemoryEvidenceStore());
    await registry.record(evidence());
    expect(await registry.listForCommit(sha)).toEqual([evidence()]);
    expect(await registry.listForCommit(otherSha)).toEqual([]);
  });

  it('rejects duplicate IDs, malformed SHAs, invalid timestamps, and empty provenance', async () => {
    expect(() => validateEvidenceRecord(evidence({ commitSha: 'main' }))).toThrow(/full commit SHA/);
    expect(() => validateEvidenceRecord(evidence({ observedAt: 'yesterday-ish' }))).toThrow(/valid ISO date-time/);
    expect(() => validateEvidenceRecord(evidence({ source: ' ' }))).toThrow(/source must not be empty/);
    const registry = new EvidenceRegistry(new InMemoryEvidenceStore());
    await registry.record(evidence());
    await expect(registry.record(evidence())).rejects.toThrow(/Duplicate evidence id/);
  });

  it('marks evidence stale when commit differs, timestamp is in the future, or age expires', () => {
    expect(isEvidenceFresh(evidence(), sha, now)).toBe(true);
    expect(isEvidenceFresh(evidence(), otherSha, now)).toBe(false);
    expect(isEvidenceFresh(evidence({ observedAt: '2026-12-14T12:01:00.000Z' }), sha, now)).toBe(false);
    expect(isEvidenceFresh(evidence(), sha, now, 30 * 60 * 1000)).toBe(false);
  });

  it('passes only when every required evidence kind is fresh and successful', async () => {
    const registry = new EvidenceRegistry(new InMemoryEvidenceStore());
    await registry.record(evidence());
    await registry.record(evidence({ id: 'debug-build', kind: 'build', summary: 'Build passed' }));
    await registry.record(evidence({ id: 'github-ci', kind: 'ci', summary: 'CI passed' }));
    const result = await registry.evaluate(
      { id: 'workspace-ci', name: 'Workspace CI', requiredKinds: ['test', 'build', 'ci'] },
      sha,
      now,
    );
    expect(result.status).toBe('passed');
    expect(result.missingKinds).toEqual([]);
    expect(result.evidenceIds).toHaveLength(3);
    expect(await registry.listGateResults('workspace-ci', sha)).toEqual([result]);
  });

  it('blocks when required evidence is missing or stale on the target SHA', async () => {
    const registry = new EvidenceRegistry(new InMemoryEvidenceStore());
    await registry.record(evidence({ commitSha: otherSha }));
    const result = await registry.evaluate(
      { id: 'release-readiness', name: 'Release readiness', requiredKinds: ['test', 'review'] },
      sha,
      now,
    );
    expect(result.status).toBe('blocked');
    expect(result.missingKinds).toEqual(['review', 'test']);
    expect(result.staleEvidenceIds).toEqual(['unit-tests']);
  });

  it('fails when fresh evidence reports a failed check and blocks on warnings', async () => {
    const failedRegistry = new EvidenceRegistry(new InMemoryEvidenceStore());
    await failedRegistry.record(evidence({ outcome: 'failed' }));
    const failed = await failedRegistry.evaluate(
      { id: 'tests', name: 'Tests', requiredKinds: ['test'] },
      sha,
      now,
    );
    expect(failed.status).toBe('failed');
    expect(failed.failedEvidenceIds).toEqual(['unit-tests']);

    const warningRegistry = new EvidenceRegistry(new InMemoryEvidenceStore());
    await warningRegistry.record(evidence({ outcome: 'warning' }));
    const warning = await warningRegistry.evaluate(
      { id: 'tests', name: 'Tests', requiredKinds: ['test'] },
      sha,
      now,
    );
    expect(warning.status).toBe('blocked');
    expect(warning.warningEvidenceIds).toEqual(['unit-tests']);
  });

  it('keeps engineering lifecycle statuses distinct from evidence outcomes', () => {
    const statuses = ['planned', 'implemented', 'tested', 'validated', 'accepted'];
    expect(new Set(statuses).size).toBe(5);
    expect(evidence().outcome).toBe('passed');
  });

  it('does not let informational evidence satisfy a required gate kind', () => {
    const result = evaluateQualityGate(
      { id: 'tests', name: 'Tests', requiredKinds: ['test'] },
      [evidence({ outcome: 'informational' })],
      sha,
      now,
    );
    expect(result.status).toBe('blocked');
    expect(result.missingKinds).toEqual(['test']);
  });

  it('rejects duplicate evidence IDs in a gate evaluation and invalid gate definitions', () => {
    expect(() => evaluateQualityGate(
      { id: 'gate', name: 'Gate', requiredKinds: ['test'] },
      [evidence(), evidence({ kind: 'build' })],
      sha,
      now,
    )).toThrow(/Duplicate evidence id/);
    expect(() => evaluateQualityGate(
      { id: 'gate', name: 'Gate', requiredKinds: [] },
      [evidence()],
      sha,
      now,
    )).toThrow(/at least one evidence kind/);
  });
});

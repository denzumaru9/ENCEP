import { describe, expect, it } from 'vitest';
import { MultidisciplinaryReasoner } from '../engine/multidisciplinary-reasoner.js';
import { KnowledgeResearchAssembler, type ResearchEvidenceCandidate } from './knowledge-research-assembler.js';

const assessment = () => new MultidisciplinaryReasoner().analyze('Build a product API with security tests');

function evidence(overrides: Partial<ResearchEvidenceCandidate> = {}): ResearchEvidenceCandidate {
  return {
    title: 'API security notes',
    sourceId: 'source-a',
    version: 1,
    freshnessState: 'CURRENT',
    retrievedAt: new Date('2026-12-11T00:00:00.000Z'),
    excerpt: 'Evidence excerpt with a bounded amount of source text.',
    locator: 'text:0',
    trustClass: 'USER_SUPPLIED',
    rank: 0.8,
    evidenceReference: {
      id: 'evidence-a',
      recordId: 'record-a',
      contentHash: 'hash-a',
      locator: 'text:0',
    },
    ...overrides,
  };
}

describe('KnowledgeResearchAssembler', () => {
  it('assembles bounded evidence alongside a validated Phase 5 assessment', () => {
    const result = new KnowledgeResearchAssembler().assemble(assessment(), [evidence()]);

    expect(result.mode).toBe('DETERMINISTIC_EVIDENCE_ASSEMBLY');
    expect(result.status).toBe('EVIDENCE_AVAILABLE');
    expect(result.conflictAssessment).toBe('NOT_ASSESSED');
    expect(result.evidenceRefs).toEqual(['evidence-a']);
    expect(result.evidence[0]).toMatchObject({
      sourceId: 'source-a',
      version: 1,
      freshnessState: 'CURRENT',
    });
    expect(result.limitations).toContain(
      'Evidence assembly is deterministic and does not generate conclusions or prove that sources agree.',
    );
  });

  it('returns an explicit no-evidence result and preserves unknowns', () => {
    const result = new KnowledgeResearchAssembler().assemble(assessment(), []);

    expect(result.status).toBe('NO_EVIDENCE');
    expect(result.evidence).toEqual([]);
    expect(result.evidenceRefs).toEqual([]);
    expect(result.gaps).toContain('No matching knowledge evidence was found for this request.');
    expect(result.unknowns.length).toBeGreaterThan(0);
  });

  it('flags stale, unverified, and multiple-version evidence without claiming corroboration', () => {
    const first = evidence({ freshnessState: 'SUPERSEDED', trustClass: 'EXTERNAL_UNVERIFIED' });
    const second = evidence({
      sourceId: 'source-a',
      version: 2,
      freshnessState: 'CURRENT',
      evidenceReference: { id: 'evidence-b', recordId: 'record-b', contentHash: 'hash-b', locator: 'text:0' },
    });
    const result = new KnowledgeResearchAssembler().assemble(assessment(), [first, second]);

    expect(result.gaps).toContain(
      'Some evidence is stale, superseded, or has unknown freshness; verify it before relying on it.',
    );
    expect(result.gaps).toContain('Some evidence is externally supplied and unverified.');
    expect(result.gaps).toContain(
      'Multiple versions of the same source are present; they are not independent corroboration.',
    );
  });

  it('rejects malformed assessments, evidence, duplicate references, and unsafe limits', () => {
    const assembler = new KnowledgeResearchAssembler();
    const invalidAssessment = { ...assessment(), mode: 'GENERATIVE' } as unknown as ReturnType<typeof assessment>;

    expect(() => assembler.assemble(invalidAssessment, [])).toThrow('Invalid multidisciplinary assessment');
    expect(() => assembler.assemble(assessment(), [evidence({ excerpt: 'x'.repeat(501) })]))
      .toThrow('Evidence candidate is malformed');
    expect(() => assembler.assemble(assessment(), [evidence(), evidence()]))
      .toThrow('duplicate evidence reference');
    expect(() => assembler.assemble(assessment(), [], 11)).toThrow('Evidence limit');
  });
});

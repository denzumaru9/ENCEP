import { describe, expect, it } from 'vitest';
import { assembleProductServiceBlueprint } from './product-service-blueprint.js';

const base = {
  opportunityId: 'opp-1',
  kind: 'SERVICE' as const,
  title: 'Paket layanan perawatan',
  customerSegment: 'Pemilik hewan',
  problemStatement: 'Sulit menemukan layanan perawatan yang terjadwal.',
  desiredOutcome: 'Rancangan layanan dengan alur yang jelas.',
  evidence: [{
    id: 'evidence-1', excerpt: 'Catatan kebutuhan pelanggan.',
    freshness: 'CURRENT' as const, sourcePolicy: 'APPROVED' as const,
  }],
  creatorAssumptions: ['Pelanggan menginginkan jadwal yang fleksibel.'],
};

describe('product/service blueprint assembler', () => {
  it('produces a deterministic evidence-linked draft and separates assumptions', () => {
    const first = assembleProductServiceBlueprint(base);
    const second = assembleProductServiceBlueprint(base);
    expect(first).toEqual(second);
    expect(first.status).toBe('READY_FOR_REVIEW');
    expect(first.evidence).toEqual([{ id: 'evidence-1', excerpt: 'Catatan kebutuhan pelanggan.' }]);
    expect(first.creatorAssumptions).toEqual(['Pelanggan menginginkan jadwal yang fleksibel.']);
    expect(first.limitations.join(' ')).toContain('tidak menjalankan');
  });

  it('excludes stale and unapproved evidence and blocks without usable provenance', () => {
    const result = assembleProductServiceBlueprint({
      ...base,
      evidence: [
        { id: 'stale', excerpt: 'Old', freshness: 'STALE', sourcePolicy: 'APPROVED' },
        { id: 'revoked', excerpt: 'Revoked', freshness: 'CURRENT', sourcePolicy: 'REVOKED' },
      ],
    });
    expect(result.evidence).toEqual([]);
    expect(result.status).toBe('INCOMPLETE');
    expect(result.missingInformation).toContain('Tambahkan bukti yang berasal dari sumber berstatus APPROVED dan freshness CURRENT.');
  });

  it('rejects duplicate evidence IDs and malformed inputs', () => {
    expect(() => assembleProductServiceBlueprint({
      ...base, evidence: [base.evidence[0], base.evidence[0]],
    })).toThrow(/unique/);
    expect(() => assembleProductServiceBlueprint({ ...base, title: ' ' })).toThrow(/title/);
  });

  it('rejects too many evidence references', () => {
    expect(() => assembleProductServiceBlueprint({
      ...base, evidence: Array.from({ length: 51 }, (_, i) => ({
        id: `e-${i}`, excerpt: 'Evidence', freshness: 'CURRENT' as const, sourcePolicy: 'APPROVED' as const,
      })),
    })).toThrow(/at most 50/);
  });
});

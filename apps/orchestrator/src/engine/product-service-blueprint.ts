export type BlueprintKind = 'PRODUCT' | 'SERVICE';
export type BlueprintStatus = 'READY_FOR_REVIEW' | 'INCOMPLETE';

export interface BlueprintEvidence {
  id: string;
  excerpt: string;
  freshness: 'CURRENT' | 'STALE' | 'UNKNOWN' | 'SUPERSEDED';
  sourcePolicy: 'APPROVED' | 'PENDING' | 'PAUSED' | 'REVOKED';
}

export interface BlueprintInput {
  opportunityId: string;
  kind: BlueprintKind;
  title: string;
  customerSegment: string;
  problemStatement: string;
  desiredOutcome: string;
  evidence: BlueprintEvidence[];
  creatorAssumptions?: string[];
}

export interface ProductServiceBlueprint {
  opportunityId: string;
  kind: BlueprintKind;
  title: string;
  customerSegment: string;
  problemStatement: string;
  desiredOutcome: string;
  evidence: Array<{ id: string; excerpt: string }>;
  creatorAssumptions: string[];
  status: BlueprintStatus;
  missingInformation: string[];
  limitations: string[];
  assemblerVersion: '1';
}

/**
 * Deterministic blueprint draft assembler.
 * Only approved/current evidence is retained as provenance. Assumptions are
 * explicitly separated and no commercial, legal, cost, or revenue facts are inferred.
 */
export function assembleProductServiceBlueprint(input: BlueprintInput): ProductServiceBlueprint {
  if (!input || typeof input !== 'object') throw new TypeError('Blueprint input is required');
  const boundedText = (value: unknown, field: string, max: number): string => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
      throw new TypeError(`${field} must be a non-empty string up to ${max} characters`);
    }
    return value.trim();
  };
  const opportunityId = boundedText(input.opportunityId, 'opportunityId', 100);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/.test(opportunityId)) throw new TypeError('opportunityId is invalid');
  if (input.kind !== 'PRODUCT' && input.kind !== 'SERVICE') throw new TypeError('kind is invalid');
  const title = boundedText(input.title, 'title', 120);
  const customerSegment = boundedText(input.customerSegment, 'customerSegment', 300);
  const problemStatement = boundedText(input.problemStatement, 'problemStatement', 2000);
  const desiredOutcome = boundedText(input.desiredOutcome, 'desiredOutcome', 2000);
  if (!Array.isArray(input.evidence) || input.evidence.length > 50) throw new TypeError('evidence must contain at most 50 references');
  const seen = new Set<string>();
  const evidence = input.evidence.flatMap((item) => {
    if (!item || typeof item !== 'object') throw new TypeError('evidence item is invalid');
    const id = boundedText(item.id, 'evidence.id', 100);
    const excerpt = boundedText(item.excerpt, 'evidence.excerpt', 4000);
    if (seen.has(id)) throw new TypeError('evidence IDs must be unique');
    seen.add(id);
    if (!['CURRENT'].includes(item.freshness) || item.sourcePolicy !== 'APPROVED') return [];
    return [{ id, excerpt }];
  });
  const assumptions = input.creatorAssumptions ?? [];
  if (!Array.isArray(assumptions) || assumptions.length > 30) throw new TypeError('creatorAssumptions must contain at most 30 items');
  const creatorAssumptions = assumptions.map((value) => boundedText(value, 'creatorAssumption', 1000));
  const missingInformation: string[] = [];
  if (evidence.length === 0) missingInformation.push('Tambahkan bukti yang berasal dari sumber berstatus APPROVED dan freshness CURRENT.');
  if (!customerSegment.trim()) missingInformation.push('Tentukan segmen pelanggan.');
  if (!problemStatement.trim()) missingInformation.push('Perjelas masalah pelanggan.');
  if (!desiredOutcome.trim()) missingInformation.push('Tentukan hasil yang diharapkan.');
  if (creatorAssumptions.length === 0) missingInformation.push('Tinjau dan catat asumsi Creator yang belum dibuktikan.');
  return {
    opportunityId, kind: input.kind, title, customerSegment, problemStatement, desiredOutcome,
    evidence, creatorAssumptions,
    status: evidence.length > 0 ? 'READY_FOR_REVIEW' : 'INCOMPLETE',
    missingInformation,
    limitations: [
      'Blueprint adalah rancangan awal untuk ditinjau manusia, bukan bukti kelayakan komersial.',
      'Asumsi Creator dipisahkan dari bukti sumber dan tidak dianggap sebagai fakta terverifikasi.',
      'Tidak ada harga, biaya, pendapatan, permintaan pasar, atau kapasitas operasional yang disimpulkan.',
      'Persetujuan hanya untuk perencanaan; tidak menjalankan publikasi, penjualan, pembelian, atau kontak pelanggan.',
    ],
    assemblerVersion: '1',
  };
}

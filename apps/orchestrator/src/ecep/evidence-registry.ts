export type EvidenceKind = 'diff' | 'test' | 'build' | 'ci' | 'review' | 'benchmark' | 'artifact' | 'security';
export type EvidenceOutcome = 'passed' | 'failed' | 'warning' | 'informational';
export type EngineeringStatus = 'planned' | 'implemented' | 'tested' | 'validated' | 'accepted';
export type QualityGateStatus = 'passed' | 'failed' | 'blocked';

export interface EvidenceRecord {
  id: string;
  kind: EvidenceKind;
  outcome: EvidenceOutcome;
  commitSha: string;
  source: string;
  observedAt: string;
  summary: string;
  artifactRef?: string;
}

export interface QualityGateDefinition {
  id: string;
  name: string;
  requiredKinds: EvidenceKind[];
}

export interface QualityGateResult {
  gateId: string;
  commitSha: string;
  status: QualityGateStatus;
  evaluatedAt: string;
  evidenceIds: string[];
  missingKinds: EvidenceKind[];
  staleEvidenceIds: string[];
  failedEvidenceIds: string[];
  warningEvidenceIds: string[];
}

export interface EvidenceStore {
  append(record: EvidenceRecord): Promise<void>;
  list(): Promise<EvidenceRecord[]>;
  saveGateResult(result: QualityGateResult): Promise<void>;
  listGateResults(gateId: string, commitSha: string): Promise<QualityGateResult[]>;
}

function cloneRecord(record: EvidenceRecord): EvidenceRecord {
  return { ...record };
}

function cloneGateResult(result: QualityGateResult): QualityGateResult {
  return {
    ...result,
    evidenceIds: [...result.evidenceIds],
    missingKinds: [...result.missingKinds],
    staleEvidenceIds: [...result.staleEvidenceIds],
    failedEvidenceIds: [...result.failedEvidenceIds],
    warningEvidenceIds: [...result.warningEvidenceIds],
  };
}

export class InMemoryEvidenceStore implements EvidenceStore {
  private readonly records = new Map<string, EvidenceRecord>();
  private readonly gateResults: QualityGateResult[] = [];

  async append(record: EvidenceRecord): Promise<void> {
    if (this.records.has(record.id)) throw new Error('Duplicate evidence id: ' + record.id);
    this.records.set(record.id, cloneRecord(record));
  }

  async list(): Promise<EvidenceRecord[]> {
    return [...this.records.values()].map(cloneRecord);
  }

  async saveGateResult(result: QualityGateResult): Promise<void> {
    this.gateResults.push(cloneGateResult(result));
  }

  async listGateResults(gateId: string, commitSha: string): Promise<QualityGateResult[]> {
    return this.gateResults
      .filter((result) => result.gateId === gateId && result.commitSha.toLowerCase() === commitSha.toLowerCase())
      .map(cloneGateResult);
  }
}

const SHA = /^[a-f0-9]{40}$/i;
const KINDS: EvidenceKind[] = ['diff', 'test', 'build', 'ci', 'review', 'benchmark', 'artifact', 'security'];
const OUTCOMES: EvidenceOutcome[] = ['passed', 'failed', 'warning', 'informational'];

function assertText(value: string, field: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) throw new Error(field + ' must not be empty');
}

function parseTime(value: string, field: string): number {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new Error(field + ' must be a valid ISO date-time');
  return time;
}

export function validateEvidenceRecord(record: EvidenceRecord): void {
  assertText(record.id, 'Evidence id');
  assertText(record.source, 'Evidence source');
  assertText(record.summary, 'Evidence summary');
  if (!SHA.test(record.commitSha)) throw new Error('Evidence must reference a full commit SHA');
  if (!KINDS.includes(record.kind)) throw new Error('Unknown evidence kind: ' + record.kind);
  if (!OUTCOMES.includes(record.outcome)) throw new Error('Unknown evidence outcome: ' + record.outcome);
  parseTime(record.observedAt, 'Evidence observedAt');
  if (record.artifactRef !== undefined) assertText(record.artifactRef, 'Artifact reference');
}

export function isEvidenceFresh(
  record: EvidenceRecord,
  targetCommitSha: string,
  evaluatedAt: string,
  maxAgeMs?: number,
): boolean {
  validateEvidenceRecord(record);
  if (!SHA.test(targetCommitSha)) throw new Error('Target must reference a full commit SHA');
  const observed = parseTime(record.observedAt, 'Evidence observedAt');
  const evaluated = parseTime(evaluatedAt, 'Evaluation time');
  if (maxAgeMs !== undefined && (!Number.isFinite(maxAgeMs) || maxAgeMs < 0)) {
    throw new Error('Maximum evidence age must be a non-negative number');
  }
  if (record.commitSha.toLowerCase() !== targetCommitSha.toLowerCase()) return false;
  if (observed > evaluated) return false;
  if (maxAgeMs !== undefined && evaluated - observed > maxAgeMs) return false;
  return true;
}

export function evaluateQualityGate(
  gate: QualityGateDefinition,
  records: EvidenceRecord[],
  targetCommitSha: string,
  evaluatedAt: string,
  maxAgeMs?: number,
): QualityGateResult {
  assertText(gate.id, 'Quality gate id');
  assertText(gate.name, 'Quality gate name');
  if (!SHA.test(targetCommitSha)) throw new Error('Target must reference a full commit SHA');
  parseTime(evaluatedAt, 'Evaluation time');
  if (gate.requiredKinds.length === 0) throw new Error('Quality gate must require at least one evidence kind');
  for (const kind of gate.requiredKinds) {
    if (!KINDS.includes(kind)) throw new Error('Unknown required evidence kind: ' + kind);
  }

  const ids = new Set<string>();
  for (const record of records) {
    validateEvidenceRecord(record);
    if (ids.has(record.id)) throw new Error('Duplicate evidence id: ' + record.id);
    ids.add(record.id);
  }

  const relevant = records.filter((record) => gate.requiredKinds.includes(record.kind));
  const fresh = relevant.filter((record) => isEvidenceFresh(record, targetCommitSha, evaluatedAt, maxAgeMs));
  const staleEvidenceIds = relevant.filter((record) => !isEvidenceFresh(record, targetCommitSha, evaluatedAt, maxAgeMs)).map((record) => record.id).sort();
  const passing = fresh.filter((record) => record.outcome === 'passed');
  const missingKinds = gate.requiredKinds.filter((kind) => !passing.some((record) => record.kind === kind));
  const failedEvidenceIds = fresh.filter((record) => record.outcome === 'failed').map((record) => record.id).sort();
  const warningEvidenceIds = fresh.filter((record) => record.outcome === 'warning').map((record) => record.id).sort();
  const status: QualityGateStatus = failedEvidenceIds.length > 0
    ? 'failed'
    : missingKinds.length > 0 || warningEvidenceIds.length > 0
      ? 'blocked'
      : 'passed';

  return {
    gateId: gate.id,
    commitSha: targetCommitSha,
    status,
    evaluatedAt,
    evidenceIds: fresh.map((record) => record.id).sort(),
    missingKinds: [...new Set(missingKinds)].sort(),
    staleEvidenceIds,
    failedEvidenceIds,
    warningEvidenceIds,
  };
}

export class EvidenceRegistry {
  constructor(private readonly store: EvidenceStore) {}

  async record(record: EvidenceRecord): Promise<void> {
    validateEvidenceRecord(record);
    await this.store.append(record);
  }

  async listForCommit(commitSha: string): Promise<EvidenceRecord[]> {
    if (!SHA.test(commitSha)) throw new Error('Query must reference a full commit SHA');
    return (await this.store.list())
      .filter((record) => record.commitSha.toLowerCase() === commitSha.toLowerCase())
      .sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.id.localeCompare(b.id));
  }

  async evaluate(
    gate: QualityGateDefinition,
    commitSha: string,
    evaluatedAt: string,
    maxAgeMs?: number,
  ): Promise<QualityGateResult> {
    const result = evaluateQualityGate(gate, await this.store.list(), commitSha, evaluatedAt, maxAgeMs);
    await this.store.saveGateResult(result);
    return result;
  }

  async listGateResults(gateId: string, commitSha: string): Promise<QualityGateResult[]> {
    if (!SHA.test(commitSha)) throw new Error('Query must reference a full commit SHA');
    return this.store.listGateResults(gateId, commitSha);
  }
}

import { KnowledgeRegistry } from '../engine/knowledge-registry.js';
import {
  validateMultidisciplinaryAssessment,
  type MultidisciplinaryAssessment,
} from '../engine/multidisciplinary-reasoner.js';

export interface ResearchEvidenceCandidate {
  title: string;
  sourceId: string;
  version: number;
  freshnessState: string;
  retrievedAt: Date | string;
  excerpt: string;
  locator: string;
  trustClass: string;
  rank: number;
  evidenceReference: {
    id: string;
    recordId: string;
    contentHash: string;
    locator: string;
  };
}

export interface ResearchAssembly {
  mode: 'DETERMINISTIC_EVIDENCE_ASSEMBLY';
  status: 'EVIDENCE_AVAILABLE' | 'NO_EVIDENCE';
  conflictAssessment: 'NOT_ASSESSED';
  assessment: MultidisciplinaryAssessment;
  evidence: ResearchEvidenceCandidate[];
  evidenceRefs: string[];
  unknowns: string[];
  gaps: string[];
  limitations: string[];
}

const TRUST_CLASSES = new Set(['USER_SUPPLIED', 'INTERNAL', 'EXTERNAL_UNVERIFIED']);
const FRESHNESS_STATES = new Set(['CURRENT', 'STALE', 'UNKNOWN', 'SUPERSEDED']);
const MAX_EVIDENCE = 10;

export class KnowledgeResearchAssembler {
  constructor(private readonly knowledge = new KnowledgeRegistry()) {}

  assemble(
    assessment: MultidisciplinaryAssessment,
    candidates: ResearchEvidenceCandidate[],
    rawLimit = MAX_EVIDENCE,
  ): ResearchAssembly {
    const assessmentIssues = validateMultidisciplinaryAssessment(assessment, this.knowledge.list());
    if (assessmentIssues.length > 0) {
      throw new Error(`Invalid multidisciplinary assessment: ${assessmentIssues.join('; ')}`);
    }
    if (!Array.isArray(candidates)) throw new Error('Evidence candidates must be an array.');
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > MAX_EVIDENCE) {
      throw new Error(`Evidence limit must be an integer between 1 and ${MAX_EVIDENCE}.`);
    }

    const seen = new Set<string>();
    const evidence = candidates.slice(0, rawLimit).map((candidate) => {
      if (!candidate || typeof candidate !== 'object' ||
          typeof candidate.title !== 'string' || !candidate.title.trim() ||
          typeof candidate.sourceId !== 'string' || !candidate.sourceId ||
          !Number.isInteger(candidate.version) || candidate.version < 1 ||
          !FRESHNESS_STATES.has(candidate.freshnessState) ||
          !(candidate.retrievedAt instanceof Date || typeof candidate.retrievedAt === 'string') ||
          typeof candidate.excerpt !== 'string' || candidate.excerpt.length > 500 ||
          typeof candidate.locator !== 'string' || !candidate.locator ||
          !TRUST_CLASSES.has(candidate.trustClass) ||
          typeof candidate.rank !== 'number' || !Number.isFinite(candidate.rank) ||
          !candidate.evidenceReference || typeof candidate.evidenceReference.id !== 'string' ||
          !candidate.evidenceReference.id ||
          typeof candidate.evidenceReference.recordId !== 'string' ||
          typeof candidate.evidenceReference.contentHash !== 'string' ||
          candidate.evidenceReference.locator !== candidate.locator) {
        throw new Error('Evidence candidate is malformed or exceeds the excerpt limit.');
      }
      if (seen.has(candidate.evidenceReference.id)) {
        throw new Error('Evidence candidates contain a duplicate evidence reference.');
      }
      seen.add(candidate.evidenceReference.id);
      return candidate;
    });

    const gaps: string[] = [];
    if (evidence.length === 0) gaps.push('No matching knowledge evidence was found for this request.');
    if (evidence.some((item) => item.freshnessState !== 'CURRENT')) {
      gaps.push('Some evidence is stale, superseded, or has unknown freshness; verify it before relying on it.');
    }
    if (evidence.some((item) => item.trustClass === 'EXTERNAL_UNVERIFIED')) {
      gaps.push('Some evidence is externally supplied and unverified.');
    }
    const sourceVersions = new Map<string, Set<number>>();
    for (const item of evidence) {
      const versions = sourceVersions.get(item.sourceId) ?? new Set<number>();
      versions.add(item.version);
      sourceVersions.set(item.sourceId, versions);
    }
    if ([...sourceVersions.values()].some((versions) => versions.size > 1)) {
      gaps.push('Multiple versions of the same source are present; they are not independent corroboration.');
    }

    return {
      mode: 'DETERMINISTIC_EVIDENCE_ASSEMBLY',
      status: evidence.length > 0 ? 'EVIDENCE_AVAILABLE' : 'NO_EVIDENCE',
      conflictAssessment: 'NOT_ASSESSED',
      assessment,
      evidence,
      evidenceRefs: evidence.map((item) => item.evidenceReference.id),
      unknowns: [...assessment.unknowns],
      gaps,
      limitations: [
        ...assessment.limitations,
        'Evidence assembly is deterministic and does not generate conclusions or prove that sources agree.',
        'Selected specialists are planning metadata only; no specialist task was executed by this assembler.',
      ],
    };
  }
}

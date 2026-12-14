import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export type PolicyDocumentName = 'ROADMAP.txt' | 'subroadmap.txt' | 'command.txt';

export interface PolicyDocument {
  name: PolicyDocumentName;
  version: string;
  sha256: string;
  content: string;
}

export interface PolicyContext {
  rootDirectory: string;
  loadedAt: string;
  documents: Record<PolicyDocumentName, PolicyDocument>;
  activeProductPhase: number;
  activeEcepStage: string;
}

export class PolicyContextError extends Error {
  constructor(
    message: string,
    public readonly code: 'MISSING_DOCUMENT' | 'INVALID_FORMAT' | 'UNSUPPORTED_VERSION' | 'CONFLICT',
    public readonly document?: PolicyDocumentName,
  ) {
    super(message);
    this.name = 'PolicyContextError';
  }
}

const REQUIRED_DOCUMENTS: PolicyDocumentName[] = [
  'ROADMAP.txt',
  'subroadmap.txt',
  'command.txt',
];

function parseVersion(name: PolicyDocumentName, content: string): string {
  const firstLine = content.split(/\r?\n/, 1)[0]?.trim();
  const version = content.match(/^Versi:\s*(\d+\.\d+(?:\.\d+)?)\s*$/m)?.[1];
  if (!firstLine || !version) {
    throw new PolicyContextError(
      `${name} must have a title and a Versi: X.Y metadata line`,
      'INVALID_FORMAT',
      name,
    );
  }
  const major = Number(version.split('.')[0]);
  if (major !== 1) {
    throw new PolicyContextError(`${name} major version ${major} is unsupported`, 'UNSUPPORTED_VERSION', name);
  }
  return version;
}

function document(name: PolicyDocumentName, content: string): PolicyDocument {
  return {
    name,
    version: parseVersion(name, content),
    sha256: createHash('sha256').update(content, 'utf8').digest('hex'),
    content,
  };
}

function parseActiveProductPhase(content: string): number {
  const match = content.match(/FASE AKTIF:\s*FASE\s*(\d+)/i)
    ?? content.match(/Fase aktif:\s*Fase\s*(\d+)/i)
    ?? content.match(/Fase\s*(\d+)\s*[—-]\s*[^\n]+\n[^\n]*Status:\s*AKTIF/i);
  if (!match) {
    throw new PolicyContextError('ROADMAP.txt does not declare a parseable active product phase', 'INVALID_FORMAT', 'ROADMAP.txt');
  }
  const phase = Number(match[1]);
  if (!Number.isInteger(phase) || phase < 0 || phase > 30) {
    throw new PolicyContextError(
      `ROADMAP.txt declares Fase ${phase}; supported official phases are 0–30`,
      'INVALID_FORMAT',
      'ROADMAP.txt',
    );
  }
  return phase;
}

function parseActiveEcepStage(content: string): string {
  const explicitStages = [...content.matchAll(/^\s*[-*]?\s*Tahap ECEP aktif:\s*(ECEP-S\d+)\b/gim)]
    .map((match) => match[1]);
  const inProgressStages = [...content.matchAll(/^ECEP-S(\d+)\s+—[^\n]*\nStatus:\s*SEDANG DIKERJAKAN\b/gim)]
    .map((match) => 'ECEP-S' + match[1]);

  if (explicitStages.length > 1 || inProgressStages.length !== 1) {
    throw new PolicyContextError(
      'subroadmap.txt must identify exactly one in-progress ECEP stage',
      explicitStages.length > 1 || inProgressStages.length > 1 ? 'CONFLICT' : 'INVALID_FORMAT',
      'subroadmap.txt',
    );
  }

  if (explicitStages.length === 1 && explicitStages[0] !== inProgressStages[0]) {
    throw new PolicyContextError(
      'ECEP stage conflict: active declaration is ' + explicitStages[0] + ', but in-progress section is ' + inProgressStages[0],
      'CONFLICT',
      'subroadmap.txt',
    );
  }

  return inProgressStages[0];
}

export async function loadPolicyContext(rootDirectory: string): Promise<PolicyContext> {
  const loaded = {} as Record<PolicyDocumentName, PolicyDocument>;
  for (const name of REQUIRED_DOCUMENTS) {
    let content: string;
    try {
      content = await readFile(join(rootDirectory, name), 'utf8');
    } catch {
      throw new PolicyContextError(`Required policy document is missing: ${name}`, 'MISSING_DOCUMENT', name);
    }
    if (!content.trim()) {
      throw new PolicyContextError(`Required policy document is empty: ${name}`, 'INVALID_FORMAT', name);
    }
    loaded[name] = document(name, content);
  }

  const activeProductPhase = parseActiveProductPhase(loaded['ROADMAP.txt'].content);
  const activeEcepStage = parseActiveEcepStage(loaded['subroadmap.txt'].content);
  const declaredProductPhase = loaded['subroadmap.txt'].content.match(/Roadmap produk resmi:\s*Fase\s*(\d+)/i)?.[1];
  if (declaredProductPhase && Number(declaredProductPhase) !== activeProductPhase) {
    throw new PolicyContextError(
      `Roadmap conflict: ROADMAP.txt declares Fase ${activeProductPhase}, subroadmap.txt declares Fase ${declaredProductPhase}`,
      'CONFLICT',
      'subroadmap.txt',
    );
  }
  if (!loaded['command.txt'].content.includes('ROADMAP.txt') ||
      !loaded['command.txt'].content.includes('sumber kebenaran')) {
    throw new PolicyContextError('command.txt does not preserve ROADMAP.txt authority', 'CONFLICT', 'command.txt');
  }

  return {
    rootDirectory,
    loadedAt: new Date().toISOString(),
    documents: loaded,
    activeProductPhase,
    activeEcepStage,
  };
}

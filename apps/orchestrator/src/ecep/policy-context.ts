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
  const section = content.match(/STATUS ROADMAP[\s\S]*?(?=\n[A-Z][^\n]*\n[-=]{5,}|$)/)?.[0] ?? content;
  const match = section.match(/FASE AKTIF:\s*FASE\s*(\d+)/i)
    ?? section.match(/Fase aktif:\s*Fase\s*(\d+)/i)
    ?? section.match(/Fase\s*(\d+)\s*[—-]\s*[^\n]+\n[^\n]*Status:\s*AKTIF/i);
  if (!match) {
    throw new PolicyContextError('ROADMAP.txt does not declare a parseable active product phase', 'INVALID_FORMAT', 'ROADMAP.txt');
  }
  return Number(match[1]);
}

function parseActiveEcepStage(content: string): string {
  const match = content.match(/Tahap ECEP aktif:\s*(ECEP-S\d+)/i)
    ?? content.match(/ECEP-S(\d+)\s+—[^\n]*\nStatus:\s*SEDANG DIKERJAKAN/i);
  if (!match) {
    throw new PolicyContextError('subroadmap.txt does not declare an active ECEP stage', 'INVALID_FORMAT', 'subroadmap.txt');
  }
  return match[1] ?? `ECEP-S${match[2]}`;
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

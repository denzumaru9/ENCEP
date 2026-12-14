import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const POLICY_FORMAT_VERSION = '1.0';

export type PolicyDocumentName = 'ROADMAP.txt' | 'subroadmap.txt' | 'command.txt';

export interface PolicyContext {
  readonly formatVersion: string;
  readonly activePhase: { readonly number: number; readonly title: string };
  readonly activeEcepStage: string;
  readonly ecepStageStatus: string;
  readonly documents: Readonly<Record<PolicyDocumentName, string>>;
}

export class PolicyContextError extends Error {
  constructor(
    message: string,
    readonly code: 'MISSING_DOCUMENT' | 'INVALID_FORMAT' | 'UNSUPPORTED_VERSION' | 'POLICY_CONFLICT',
  ) {
    super(message);
    this.name = 'PolicyContextError';
  }
}

function requireMatch(content: string, pattern: RegExp, label: string): RegExpMatchArray {
  const match = content.match(pattern);
  if (!match) {
    throw new PolicyContextError(`Invalid policy context: missing or malformed ${label}`, 'INVALID_FORMAT');
  }
  return match;
}

export function parsePolicyContext(
  documents: Readonly<Record<PolicyDocumentName, string>>,
): PolicyContext {
  const roadmap = documents['ROADMAP.txt'];
  const subroadmap = documents['subroadmap.txt'];
  const command = documents['command.txt'];

  if (!roadmap?.trim() || !subroadmap?.trim() || !command?.trim()) {
    throw new PolicyContextError('All three policy documents are required', 'MISSING_DOCUMENT');
  }

  if (!roadmap.includes('STATUS ROADMAP') || !roadmap.includes('FASE AKTIF:')) {
    throw new PolicyContextError('ROADMAP.txt does not match the supported structure', 'INVALID_FORMAT');
  }
  if (!command.includes('DAFTAR COMMAND RESMI ENCEP') || !command.includes('PERINTAH P / p')) {
    throw new PolicyContextError('command.txt does not match the supported structure', 'INVALID_FORMAT');
  }

  const version = requireMatch(subroadmap, /^Versi:\s*([0-9]+\.[0-9]+)\s*$/m, 'subroadmap version')[1];
  if (version !== POLICY_FORMAT_VERSION) {
    throw new PolicyContextError(`Unsupported subroadmap version: ${version}`, 'UNSUPPORTED_VERSION');
  }

  const phase = requireMatch(
    roadmap,
    /FASE AKTIF:\s*FASE\s+(\d+)\s+[—-]\s*([^\r\n]+)/,
    'active roadmap phase',
  );
  const declaredPhase = requireMatch(
    subroadmap,
    /^Fase aktif saat ini:\s*Fase\s+(\d+)\s*$/m,
    'active phase declaration in subroadmap',
  );
  if (Number(phase[1]) !== Number(declaredPhase[1])) {
    throw new PolicyContextError(
      `Policy conflict: ROADMAP declares phase ${phase[1]} but subroadmap declares phase ${declaredPhase[1]}`,
      'POLICY_CONFLICT',
    );
  }

  const stage = requireMatch(subroadmap, /^(ECEP-S\d+)\s+—\s+([^\r\n]+)\r?\nStatus:\s*([^\r\n]+)/m, 'active ECEP stage');
  return Object.freeze({
    formatVersion: version,
    activePhase: Object.freeze({ number: Number(phase[1]), title: phase[2].trim() }),
    activeEcepStage: stage[1],
    ecepStageStatus: stage[3].trim(),
    documents: Object.freeze({ ...documents }),
  });
}

export async function loadPolicyContext(rootDir: string): Promise<PolicyContext> {
  const names: PolicyDocumentName[] = ['ROADMAP.txt', 'subroadmap.txt', 'command.txt'];
  const entries = await Promise.all(names.map(async (name) => {
    try {
      return [name, await readFile(resolve(rootDir, name), 'utf8')] as const;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new PolicyContextError(`Required policy document is missing: ${name}`, 'MISSING_DOCUMENT');
      }
      throw error;
    }
  }));
  return parsePolicyContext(Object.fromEntries(entries) as Record<PolicyDocumentName, string>);
}

export type KernelModule<State = unknown> = {
  readonly id: string;
  initialize(context: PolicyContext): State | Promise<State>;
  dispose?(state: State): void | Promise<void>;
};

/** Minimal deterministic lifecycle registry; it grants no filesystem or process privileges. */
export class EcepKernel {
  private readonly modules = new Map<string, KernelModule>();
  private readonly states = new Map<string, unknown>();
  private initialized = false;

  register(module: KernelModule): void {
    if (this.initialized) throw new Error('Modules cannot be registered after kernel initialization');
    if (!module.id.trim() || this.modules.has(module.id)) {
      throw new Error(`Invalid or duplicate kernel module id: ${module.id}`);
    }
    this.modules.set(module.id, module);
  }

  async initialize(context: PolicyContext): Promise<ReadonlyMap<string, unknown>> {
    if (this.initialized) throw new Error('Kernel is already initialized');
    const pending = new Map<string, unknown>();
    try {
      for (const [id, module] of this.modules) pending.set(id, await module.initialize(context));
    } catch (error) {
      for (const [id, state] of [...pending].reverse()) {
        try { await this.modules.get(id)?.dispose?.(state); } catch { /* preserve original failure */ }
      }
      throw error;
    }
    for (const [id, state] of pending) this.states.set(id, state);
    this.initialized = true;
    return this.states;
  }

  async dispose(): Promise<void> {
    for (const [id, state] of [...this.states].reverse()) {
      await this.modules.get(id)?.dispose?.(state);
      this.states.delete(id);
    }
    this.initialized = false;
  }
}

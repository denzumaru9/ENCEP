import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EcepKernel,
  loadPolicyContext,
  parsePolicyContext,
  PolicyContextError,
  type PolicyDocumentName,
} from './policy-context.js';

const valid = (): Record<PolicyDocumentName, string> => ({
  'ROADMAP.txt': 'STATUS ROADMAP\nFASE AKTIF: FASE 1 — SMARTMOCK ENGINE V1\n',
  'subroadmap.txt': 'Versi: 1.0\nFase aktif saat ini: Fase 1\n\nECEP-S1 — Kernel and Policy Context\nStatus: SEDANG DIKERJAKAN\n',
  'command.txt': 'DAFTAR COMMAND RESMI ENCEP\nPERINTAH P / p\n',
});

describe('ECEP policy context', () => {
  let root = '';
  afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); root = ''; });

  it('loads the three required policy documents and extracts active context', async () => {
    root = await mkdtemp(join(tmpdir(), 'ecep-policy-'));
    for (const [name, content] of Object.entries(valid())) await writeFile(join(root, name), content);
    const context = await loadPolicyContext(root);
    expect(context.activePhase).toEqual({ number: 1, title: 'SMARTMOCK ENGINE V1' });
    expect(context.activeEcepStage).toBe('ECEP-S1');
    expect(context.ecepStageStatus).toBe('SEDANG DIKERJAKAN');
  });

  it('fails closed when a required document is missing', async () => {
    root = await mkdtemp(join(tmpdir(), 'ecep-policy-'));
    await expect(loadPolicyContext(root)).rejects.toMatchObject<Partial<PolicyContextError>>({ code: 'MISSING_DOCUMENT' });
  });

  it('rejects malformed policy structure', () => {
    const docs = valid();
    docs['command.txt'] = 'commands';
    expect(() => parsePolicyContext(docs)).toThrow(expect.objectContaining({ code: 'INVALID_FORMAT' }));
  });

  it('rejects conflicting active phase declarations', () => {
    const docs = valid();
    docs['subroadmap.txt'] = docs['subroadmap.txt'].replace('Fase 1', 'Fase 2');
    expect(() => parsePolicyContext(docs)).toThrow(expect.objectContaining({ code: 'POLICY_CONFLICT' }));
  });

  it('rejects unsupported subroadmap versions', () => {
    const docs = valid();
    docs['subroadmap.txt'] = docs['subroadmap.txt'].replace('Versi: 1.0', 'Versi: 2.0');
    expect(() => parsePolicyContext(docs)).toThrow(expect.objectContaining({ code: 'UNSUPPORTED_VERSION' }));
  });

  it('initializes modules in order and disposes initialized modules on failure', async () => {
    const context = parsePolicyContext(valid());
    const events: string[] = [];
    const kernel = new EcepKernel();
    kernel.register({ id: 'first', initialize: () => { events.push('init:first'); return 1; }, dispose: () => { events.push('dispose:first'); } });
    kernel.register({ id: 'second', initialize: () => { events.push('init:second'); throw new Error('init failed'); } });
    await expect(kernel.initialize(context)).rejects.toThrow('init failed');
    expect(events).toEqual(['init:first', 'init:second', 'dispose:first']);
  });
});

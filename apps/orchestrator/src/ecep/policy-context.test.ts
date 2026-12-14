import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPolicyContext } from './policy-context.js';
import { EcepKernel } from './kernel.js';
import { DependencyContainer, dependencyToken } from './dependency-container.js';

const roadmap = `ENCEP ROADMAP
Versi: 1.2

STATUS ROADMAP
Fase aktif: Fase 1 — SmartMock Engine v1
`;
const subroadmap = `ENCEP SUBROADMAP
Versi: 1.0

Roadmap produk resmi: Fase 1
ECEP-S1 — Kernel and Policy Context
Status: SEDANG DIKERJAKAN
`;
const command = `ENCEP COMMAND
Versi: 1.0

ROADMAP.txt adalah sumber kebenaran.
`;

describe('ECEP policy context and kernel', () => {
  let root = '';

  async function fixture(files: Record<string, string> = {
    'ROADMAP.txt': roadmap,
    'subroadmap.txt': subroadmap,
    'command.txt': command,
  }) {
    root = await mkdtemp(join(tmpdir(), 'encep-policy-'));
    await Promise.all(Object.entries(files).map(([name, content]) => writeFile(join(root, name), content)));
    return root;
  }

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = '';
  });

  it('resolves registered dependencies and rejects duplicates or missing tokens', () => {
    const container = new DependencyContainer();
    const logger = dependencyToken<{ info(message: string): void }>('logger');
    const instance = { info: (_message: string) => undefined };

    container.bind(logger, instance);
    expect(container.resolve(logger)).toBe(instance);
    expect(container.has(logger)).toBe(true);
    expect(() => container.bind(logger, instance)).toThrow(/already registered/);
    expect(() => container.resolve(dependencyToken('missing'))).toThrow(/not registered/);
    container.clear();
    expect(container.has(logger)).toBe(false);
  });

  it('loads versioned documents and records content provenance', async () => {
    const context = await loadPolicyContext(await fixture());
    expect(context.activeProductPhase).toBe(1);
    expect(context.activeEcepStage).toBe('ECEP-S1');
    expect(context.documents['ROADMAP.txt'].version).toBe('1.2');
    expect(context.documents['ROADMAP.txt'].sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('fails closed when a required document is missing', async () => {
    const dir = await fixture({ 'ROADMAP.txt': roadmap, 'subroadmap.txt': subroadmap });
    await expect(loadPolicyContext(dir)).rejects.toMatchObject({
      code: 'MISSING_DOCUMENT',
      document: 'command.txt',
    });
  });

  it('rejects invalid document format and unsupported major versions', async () => {
    const invalid = await fixture({ 'ROADMAP.txt': 'No version metadata', 'subroadmap.txt': subroadmap, 'command.txt': command });
    await expect(loadPolicyContext(invalid)).rejects.toMatchObject({ code: 'INVALID_FORMAT' });

    const unsupported = await fixture({ 'ROADMAP.txt': roadmap.replace('1.2', '2.0'), 'subroadmap.txt': subroadmap, 'command.txt': command });
    await expect(loadPolicyContext(unsupported)).rejects.toMatchObject({ code: 'UNSUPPORTED_VERSION' });
  });

  it('rejects product phases outside the official 0–30 roadmap range', async () => {
    const dir = await fixture({
      'ROADMAP.txt': roadmap.replace('Fase 1', 'Fase 31'),
      'subroadmap.txt': subroadmap.replace('Fase 1', 'Fase 31'),
      'command.txt': command,
    });
    await expect(loadPolicyContext(dir)).rejects.toMatchObject({
      code: 'INVALID_FORMAT',
      document: 'ROADMAP.txt',
    });
  });

  it('rejects conflicting product phase declarations', async () => {
    const dir = await fixture({ 'ROADMAP.txt': roadmap, 'subroadmap.txt': subroadmap.replace('Fase 1', 'Fase 2'), 'command.txt': command });
    await expect(loadPolicyContext(dir)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('rejects command policy that contradicts roadmap authority', async () => {
    const dir = await fixture({
      'ROADMAP.txt': roadmap,
      'subroadmap.txt': subroadmap,
      'command.txt': command.replace('ROADMAP.txt adalah sumber kebenaran.', 'command.txt overrides ROADMAP.txt.'),
    });
    await expect(loadPolicyContext(dir)).rejects.toMatchObject({
      code: 'CONFLICT',
      document: 'command.txt',
    });
  });

  it('rejects conflicting or multiple active ECEP stage declarations', async () => {
    const conflicting = await fixture({
      'ROADMAP.txt': roadmap,
      'subroadmap.txt': subroadmap.replace('ECEP-S1 — Kernel and Policy Context', 'ECEP-S2 — Kernel and Policy Context') + '\n- Tahap ECEP aktif: ECEP-S1 — Kernel and Policy Context.\n',
      'command.txt': command,
    });
    await expect(loadPolicyContext(conflicting)).rejects.toMatchObject({
      code: 'CONFLICT',
      document: 'subroadmap.txt',
    });

    const multiple = await fixture({
      'ROADMAP.txt': roadmap,
      'subroadmap.txt': subroadmap + '\nECEP-S2 — Repository Intelligence Baseline\nStatus: SEDANG DIKERJAKAN\n',
      'command.txt': command,
    });
    await expect(loadPolicyContext(multiple)).rejects.toMatchObject({
      code: 'CONFLICT',
      document: 'subroadmap.txt',
    });
  });

  it('rejects policy context without an active ECEP stage', async () => {
    const dir = await fixture({
      'ROADMAP.txt': roadmap,
      'subroadmap.txt': subroadmap.replace('Status: SEDANG DIKERJAKAN', 'Status: BELUM DIMULAI'),
      'command.txt': command,
    });
    await expect(loadPolicyContext(dir)).rejects.toMatchObject({
      code: 'INVALID_FORMAT',
      document: 'subroadmap.txt',
    });
  });

  it('does not start modules when required policy context is invalid', async () => {
    const dir = await fixture({ 'ROADMAP.txt': roadmap, 'subroadmap.txt': subroadmap, 'command.txt': 'missing authority marker' });
    const kernel = new EcepKernel(dir);
    let started = false;
    kernel.register({ id: 'probe', start: () => { started = true; } });

    await expect(kernel.initialize()).rejects.toMatchObject({ code: 'INVALID_FORMAT' });
    expect(started).toBe(false);
    expect(kernel.getState()).toBe('failed');
    expect(() => kernel.getContext()).toThrow(/unavailable/);
  });

  it('does not start modules when roadmap and subroadmap phases conflict', async () => {
    const dir = await fixture({
      'ROADMAP.txt': roadmap,
      'subroadmap.txt': subroadmap.replace('Fase 1', 'Fase 2'),
      'command.txt': command,
    });
    const kernel = new EcepKernel(dir);
    let started = false;
    kernel.register({ id: 'must-not-start', start: () => { started = true; } });

    await expect(kernel.initialize()).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(started).toBe(false);
    expect(kernel.getState()).toBe('failed');
  });

  it('shares dependency injection across modules in deterministic startup order', async () => {
    const dir = await fixture();
    const kernel = new EcepKernel(dir);
    const events: string[] = [];
    const service = dependencyToken<{ value: string }>('shared-service');

    kernel.register({
      id: 'provider',
      start: (_context, dependencies) => {
        events.push('provider');
        dependencies.bind(service, { value: 'ready' });
      },
    });
    kernel.register({
      id: 'consumer',
      start: (_context, dependencies) => {
        events.push('consumer:' + dependencies.resolve(service).value);
      },
    });

    await kernel.initialize();
    expect(events).toEqual(['provider', 'consumer:ready']);
    expect(kernel.getDependencies().resolve(service)).toEqual({ value: 'ready' });
    await kernel.shutdown();
  });

  it('rejects shutdown while initialization is in progress without racing module startup', async () => {
    const dir = await fixture();
    const kernel = new EcepKernel(dir);
    const events: string[] = [];
    let markStarted!: () => void;
    let releaseStart!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const startGate = new Promise<void>((resolve) => { releaseStart = resolve; });

    kernel.register({
      id: 'slow-start',
      start: async () => {
        events.push('start');
        markStarted();
        await startGate;
      },
      stop: () => { events.push('stop'); },
    });

    const initialization = kernel.initialize();
    await started;
    await expect(kernel.shutdown()).rejects.toThrow(
      'Cannot shut down ECEP kernel while initialization is in progress',
    );

    releaseStart();
    await initialization;
    expect(kernel.getState()).toBe('ready');
    await kernel.shutdown();
    expect(events).toEqual(['start', 'stop']);
    expect(kernel.getState()).toBe('stopped');
  });

  it('runs module cleanup only once when shutdown is called concurrently', async () => {
    const dir = await fixture();
    const kernel = new EcepKernel(dir);
    let markStopping!: () => void;
    let releaseStop!: () => void;
    const stopping = new Promise<void>((resolve) => { markStopping = resolve; });
    const stopGate = new Promise<void>((resolve) => { releaseStop = resolve; });
    let stopCalls = 0;

    kernel.register({
      id: 'slow-stop',
      start: () => undefined,
      stop: async () => {
        stopCalls += 1;
        markStopping();
        await stopGate;
      },
    });

    await kernel.initialize();
    const firstShutdown = kernel.shutdown();
    await stopping;
    expect(kernel.getState()).toBe('stopping');

    const secondShutdown = kernel.shutdown();
    expect(stopCalls).toBe(1);
    releaseStop();
    await Promise.all([firstShutdown, secondShutdown]);

    expect(stopCalls).toBe(1);
    expect(kernel.getState()).toBe('stopped');
  });

  it('rejects duplicate modules and shuts down started modules in reverse order', async () => {
    const dir = await fixture();
    const kernel = new EcepKernel(dir);
    const events: string[] = [];
    kernel.register({ id: 'first', start: () => { events.push('start:first'); }, stop: () => { events.push('stop:first'); } });
    kernel.register({ id: 'second', start: () => { events.push('start:second'); }, stop: () => { events.push('stop:second'); } });
    expect(() => kernel.register({ id: 'second', start: () => undefined })).toThrow(/Duplicate/);
    await kernel.initialize();
    expect(kernel.getState()).toBe('ready');
    await kernel.shutdown();
    expect(events).toEqual(['start:first', 'start:second', 'stop:second', 'stop:first']);
    expect(kernel.getState()).toBe('stopped');
  });
  it('rolls back previously started modules in reverse order when a later module fails', async () => {
    const dir = await fixture();
    const kernel = new EcepKernel(dir);
    const events: string[] = [];
    const startupError = new Error('second module failed to start');

    kernel.register({
      id: 'first',
      start: () => { events.push('start:first'); },
      stop: () => { events.push('stop:first'); },
    });
    kernel.register({
      id: 'second',
      start: () => {
        events.push('start:second');
        throw startupError;
      },
      stop: () => { events.push('stop:second'); },
    });

    await expect(kernel.initialize()).rejects.toBe(startupError);
    expect(events).toEqual(['start:first', 'start:second', 'stop:second', 'stop:first']);
    expect(kernel.getState()).toBe('failed');
    expect(() => kernel.getContext()).toThrow(/unavailable/);
    expect(() => kernel.getDependencies()).toThrow(/unavailable/);
  });

  it('attempts every module cleanup and reports aggregated shutdown failures', async () => {
    const dir = await fixture();
    const kernel = new EcepKernel(dir);
    const events: string[] = [];

    kernel.register({
      id: 'first',
      start: () => { events.push('start:first'); },
      stop: () => {
        events.push('stop:first');
        throw new Error('first cleanup failed');
      },
    });
    kernel.register({
      id: 'second',
      start: () => { events.push('start:second'); },
      stop: () => {
        events.push('stop:second');
        throw new Error('second cleanup failed');
      },
    });

    await kernel.initialize();
    await expect(kernel.shutdown()).rejects.toMatchObject({
      name: 'AggregateError',
      message: 'One or more ECEP modules failed to stop',
    });
    expect(events).toEqual(['start:first', 'start:second', 'stop:second', 'stop:first']);
    expect(kernel.getState()).toBe('stopped');
    await expect(kernel.shutdown()).resolves.toBeUndefined();
  });
  it('rejects concurrent shutdown while initialization rollback is in progress', async () => {
    const dir = await fixture();
    const kernel = new EcepKernel(dir);
    const startupError = new Error('module startup failed');
    let markStopping!: () => void;
    let releaseStop!: () => void;
    const stopping = new Promise<void>((resolve) => { markStopping = resolve; });
    const stopGate = new Promise<void>((resolve) => { releaseStop = resolve; });
    let stopCalls = 0;

    kernel.register({
      id: 'partially-started',
      start: () => { throw startupError; },
      stop: async () => {
        stopCalls += 1;
        markStopping();
        await stopGate;
      },
    });

    const initialization = kernel.initialize();
    await stopping;
    expect(kernel.getState()).toBe('initializing');
    await expect(kernel.shutdown()).rejects.toThrow(
      'Cannot shut down ECEP kernel while initialization is in progress',
    );
    expect(stopCalls).toBe(1);

    releaseStop();
    await expect(initialization).rejects.toBe(startupError);
    expect(kernel.getState()).toBe('failed');
    expect(stopCalls).toBe(1);
  });

  it('preserves startup and rollback failures when module cleanup also fails', async () => {
    const dir = await fixture();
    const kernel = new EcepKernel(dir);
    const startupError = new Error('module startup failed');
    const cleanupError = new Error('module cleanup failed');

    kernel.register({
      id: 'partially-started',
      start: () => { throw startupError; },
      stop: () => { throw cleanupError; },
    });

    let initializationError: unknown;
    try {
      await kernel.initialize();
    } catch (error) {
      initializationError = error;
    }

    expect(initializationError).toBeInstanceOf(AggregateError);
    const aggregate = initializationError as AggregateError;
    expect(aggregate.message).toBe('ECEP kernel initialization failed and rollback encountered errors');
    expect(aggregate.errors[0]).toBe(startupError);
    expect(aggregate.errors[1]).toBeInstanceOf(AggregateError);
    expect((aggregate.errors[1] as AggregateError).errors).toContain(cleanupError);
    expect(kernel.getState()).toBe('failed');
  });


});

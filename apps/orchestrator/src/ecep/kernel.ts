import type { PolicyContext } from './policy-context.js';
import { loadPolicyContext } from './policy-context.js';
import { DependencyContainer } from './dependency-container.js';

export interface EcepModule {
  id: string;
  start(context: PolicyContext, dependencies: DependencyContainer): Promise<void> | void;
  stop?(): Promise<void> | void;
}

export type KernelState = 'created' | 'initializing' | 'ready' | 'stopping' | 'failed' | 'stopped';

export class EcepKernel {
  private state: KernelState = 'created';
  private context?: PolicyContext;
  private shutdownPromise?: Promise<void>;
  private readonly modules = new Map<string, EcepModule>();
  private readonly dependencies = new DependencyContainer();
  private readonly started: EcepModule[] = [];

  constructor(private readonly repositoryRoot: string) {}

  getState(): KernelState {
    return this.state;
  }

  getDependencies(): DependencyContainer {
    if (this.state !== 'ready') {
      throw new Error('ECEP dependency container is unavailable until initialization succeeds');
    }
    return this.dependencies;
  }

  getContext(): PolicyContext {
    if (this.state !== 'ready' || !this.context) {
      throw new Error('ECEP kernel context is unavailable until initialization succeeds');
    }
    return this.context;
  }

  register(module: EcepModule): void {
    if (this.state !== 'created') throw new Error('Modules can only be registered before initialization');
    if (!module.id.trim()) throw new Error('Module id must not be empty');
    if (this.modules.has(module.id)) throw new Error('Duplicate ECEP module: ' + module.id);
    this.modules.set(module.id, module);
  }

  async initialize(): Promise<PolicyContext> {
    if (this.state !== 'created') throw new Error('Cannot initialize ECEP kernel from state ' + this.state);
    this.state = 'initializing';
    try {
      // Fail closed: no module starts until all mandatory policy documents validate.
      this.context = await loadPolicyContext(this.repositoryRoot);
      for (const module of this.modules.values()) {
        // Track the module before start so partial startup can be rolled back.
        this.started.push(module);
        await module.start(this.context, this.dependencies);
      }
      this.state = 'ready';
      return this.context;
    } catch (error) {
      // Keep the kernel in "initializing" during rollback so concurrent shutdown
      // calls are rejected instead of starting a second cleanup pass.
      let cleanupError: unknown;
      try {
        await this.stopStartedModules();
      } catch (rollbackError) {
        cleanupError = rollbackError;
      }
      this.context = undefined;
      this.dependencies.clear();
      this.state = 'failed';
      if (cleanupError) {
        throw new AggregateError(
          [error, cleanupError],
          'ECEP kernel initialization failed and rollback encountered errors',
          { cause: error },
        );
      }
      throw error;
    }
  }

  async shutdown(): Promise<void> {
    if (this.state === 'initializing') {
      throw new Error('Cannot shut down ECEP kernel while initialization is in progress');
    }
    if (this.state === 'stopped') return;
    if (this.shutdownPromise) return this.shutdownPromise;

    this.state = 'stopping';
    this.shutdownPromise = (async () => {
      let cleanupError: unknown;
      try {
        await this.stopStartedModules();
      } catch (error) {
        cleanupError = error;
      }
      this.context = undefined;
      this.dependencies.clear();
      this.state = 'stopped';
      if (cleanupError) throw cleanupError;
    })();

    return this.shutdownPromise;
  }

  private async stopStartedModules(): Promise<void> {
    const errors: unknown[] = [];
    for (const module of [...this.started].reverse()) {
      try {
        await module.stop?.();
      } catch (error) {
        errors.push(error);
      } finally {
        this.started.pop();
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, 'One or more ECEP modules failed to stop');
    }
  }
}

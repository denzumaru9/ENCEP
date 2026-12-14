import type { PolicyContext } from './policy-context.js';
import { loadPolicyContext } from './policy-context.js';
import { DependencyContainer } from './dependency-container.js';

export interface EcepModule {
  id: string;
  start(context: PolicyContext, dependencies: DependencyContainer): Promise<void> | void;
  stop?(): Promise<void> | void;
}

export type KernelState = 'created' | 'initializing' | 'ready' | 'failed' | 'stopped';

export class EcepKernel {
  private state: KernelState = 'created';
  private context?: PolicyContext;
  private readonly modules = new Map<string, EcepModule>();
  private readonly dependencies = new DependencyContainer();
  private readonly started: EcepModule[] = [];

  constructor(private readonly repositoryRoot: string) {}

  getState(): KernelState {
    return this.state;
  }

  getDependencies(): DependencyContainer {\n    if (this.state !== 'ready') throw new Error('ECEP dependency container is unavailable until initialization succeeds');\n    return this.dependencies;\n  }\n\n  getContext(): PolicyContext {
    if (this.state !== 'ready' || !this.context) {
      throw new Error('ECEP kernel context is unavailable until initialization succeeds');
    }
    return this.context;
  }

  register(module: EcepModule): void {
    if (this.state !== 'created') throw new Error('Modules can only be registered before initialization');
    if (!module.id.trim()) throw new Error('Module id must not be empty');
    if (this.modules.has(module.id)) throw new Error(`Duplicate ECEP module: ${module.id}`);
    this.modules.set(module.id, module);
  }

  async initialize(): Promise<PolicyContext> {
    if (this.state !== 'created') throw new Error(`Cannot initialize ECEP kernel from state ${this.state}`);
    this.state = 'initializing';
    try {
      // Fail closed: no module starts until all mandatory policy documents validate.
      this.context = await loadPolicyContext(this.repositoryRoot);
      for (const module of this.modules.values()) {
        await module.start(this.context, this.dependencies);
        this.started.push(module);
      }
      this.state = 'ready';
      return this.context;
    } catch (error) {
      this.state = 'failed';
      await this.stopStartedModules();
      this.context = undefined;
      throw error;
    }
  }

  async shutdown(): Promise<void> {
    if (this.state === 'stopped') return;
    await this.stopStartedModules();
    this.context = undefined;
    this.state = 'stopped';
  }

  private async stopStartedModules(): Promise<void> {
    for (const module of [...this.started].reverse()) {
      try {
        await module.stop?.();
      } finally {
        this.started.pop();
      }
    }
  }
}

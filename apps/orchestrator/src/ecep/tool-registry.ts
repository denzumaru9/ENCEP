import { z } from 'zod';

export type ToolRuntime = 'local_android' | 'cloud';
export type ToolRisk = 'read' | 'write' | 'execute' | 'external';

export interface ToolDefinition<TInput extends z.ZodType = z.ZodType> {
  id: string;
  version: number;
  description: string;
  runtimes: readonly ToolRuntime[];
  requiredCapabilities: readonly string[];
  risk: ToolRisk;
  approvalRequired: boolean;
  timeoutCeilingMs: number;
  inputSchema: TInput;
}

export interface AuthenticatedToolPrincipal {
  /** Must be derived by the server from a verified session, never request JSON. */
  subjectId: string;
  workspaceIds: readonly string[];
  capabilities: readonly string[];
}

export interface ToolApproval {
  id: string;
  scope: string;
  expiresAt: Date;
}

export interface ToolInvocation {
  invocationId: string;
  workspaceId: string;
  toolId: string;
  runtime: ToolRuntime;
  input: unknown;
  timeoutMs: number;
  approval?: ToolApproval;
  /** Optional caller cancellation signal; never deserialize this from request JSON. */
  signal?: AbortSignal;
}

export interface ToolExecutionResult {
  invocationId: string;
  runtime: ToolRuntime;
  workingDirectory: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  startedAt: Date;
  finishedAt: Date;
  status: 'succeeded' | 'failed' | 'timed_out' | 'cancelled';
  artifactRefs: readonly string[];
}

export interface ToolRuntimeAdapter {
  readonly runtime: ToolRuntime;
  execute(
    definition: ToolDefinition,
    invocation: ToolInvocation,
    validatedInput: unknown,
    principal: AuthenticatedToolPrincipal,
    signal: AbortSignal,
  ): Promise<ToolExecutionResult>;
}

export interface ToolApprovalVerifier {
  verify(approval: ToolApproval, expectedScope: string, subjectId: string): Promise<boolean>;
}

export class ToolRegistry {
  private readonly definitions = new Map<string, ToolDefinition>();

  register<TInput extends z.ZodType>(definition: ToolDefinition<TInput>): void {
    if (!/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/.test(definition.id)) {
      throw new Error('Invalid tool id');
    }
    if (this.definitions.has(definition.id)) {
      throw new Error(`Tool already registered: ${definition.id}`);
    }
    if (!Number.isSafeInteger(definition.version) || definition.version < 1) {
      throw new Error('Tool version must be a positive safe integer');
    }
    if (definition.runtimes.length === 0 ||
        definition.runtimes.some(runtime => runtime !== 'local_android' && runtime !== 'cloud')) {
      throw new Error('Tool must declare supported runtimes');
    }
    if (!['read', 'write', 'execute', 'external'].includes(definition.risk)) {
      throw new Error('Invalid tool risk');
    }
    if (typeof definition.approvalRequired !== 'boolean') {
      throw new Error('Tool approval policy must be explicit');
    }
    if (!definition.description.trim()) throw new Error('Tool description must not be empty');
    if (definition.timeoutCeilingMs < 1 || !Number.isSafeInteger(definition.timeoutCeilingMs)) {
      throw new Error('Tool timeout ceiling must be a positive safe integer');
    }
    if (definition.requiredCapabilities.some(capability => !capability.trim())) {
      throw new Error('Tool capabilities must not be empty');
    }
    this.definitions.set(definition.id, Object.freeze({
      ...definition,
      runtimes: Object.freeze([...new Set(definition.runtimes)]),
      requiredCapabilities: Object.freeze([...new Set(definition.requiredCapabilities)]),
    }));
  }

  get(toolId: string): ToolDefinition {
    const definition = this.definitions.get(toolId);
    if (!definition) throw new Error(`Unknown tool: ${toolId}`);
    return definition;
  }

  list(): readonly ToolDefinition[] {
    return [...this.definitions.values()];
  }
}

export class ToolExecutionDenied extends Error {
  constructor(readonly reason: string) {
    super(`Tool execution denied: ${reason}`);
    this.name = 'ToolExecutionDenied';
  }
}

/**
 * Policy-enforcing dispatcher. Runtime adapters are injected and own the
 * actual sandbox/process lifecycle. No shell or filesystem executor is
 * provided by this foundation module.
 */
export class ExecutionBroker {
  private readonly adapters: ReadonlyMap<ToolRuntime, ToolRuntimeAdapter>;

  constructor(
    private readonly registry: ToolRegistry,
    adapters: readonly ToolRuntimeAdapter[],
    private readonly approvalVerifier: ToolApprovalVerifier,
  ) {
    const map = new Map<ToolRuntime, ToolRuntimeAdapter>();
    for (const adapter of adapters) {
      if (map.has(adapter.runtime)) throw new Error(`Duplicate runtime adapter: ${adapter.runtime}`);
      map.set(adapter.runtime, adapter);
    }
    this.adapters = map;
  }

  async invoke(
    invocation: ToolInvocation,
    principal: AuthenticatedToolPrincipal,
  ): Promise<ToolExecutionResult> {
    if (!invocation.invocationId.trim()) throw new ToolExecutionDenied('invocation id is required');
    if (invocation.signal?.aborted) throw new ToolExecutionDenied('invocation was cancelled before dispatch');
    if (!principal.subjectId.trim()) throw new ToolExecutionDenied('verified principal is required');
    if (!principal.workspaceIds.includes(invocation.workspaceId)) {
      throw new ToolExecutionDenied('workspace is outside principal scope');
    }

    const definition = this.registry.get(invocation.toolId);
    if (!definition.runtimes.includes(invocation.runtime)) {
      throw new ToolExecutionDenied('tool is not available on requested runtime');
    }
    if (!definition.requiredCapabilities.every(capability => principal.capabilities.includes(capability))) {
      throw new ToolExecutionDenied('missing required capability');
    }
    if (!Number.isSafeInteger(invocation.timeoutMs) ||
        invocation.timeoutMs < 1 ||
        invocation.timeoutMs > definition.timeoutCeilingMs) {
      throw new ToolExecutionDenied('timeout exceeds tool policy');
    }

    // Validate adapter availability and input before consuming a one-time
    // approval. Invalid requests must not burn an otherwise valid approval.
    const adapter = this.adapters.get(invocation.runtime);
    if (!adapter) throw new ToolExecutionDenied('requested runtime is unavailable');

    const parsed = definition.inputSchema.safeParse(invocation.input);
    if (!parsed.success) throw new ToolExecutionDenied('tool input failed schema validation');

    const approvalScope = `tool:${definition.id}:workspace:${invocation.workspaceId}`;
    const sensitive = definition.approvalRequired || definition.risk === 'execute' || definition.risk === 'external';
    if (sensitive) {
      if (!invocation.approval || !invocation.approval.id.trim() ||
          invocation.approval.scope !== approvalScope ||
          !Number.isFinite(invocation.approval.expiresAt.getTime()) ||
          invocation.approval.expiresAt.getTime() <= Date.now()) {
        throw new ToolExecutionDenied('valid scoped approval is required');
      }
      const approved = await this.approvalVerifier.verify(
        invocation.approval,
        approvalScope,
        principal.subjectId,
      );
      if (!approved) throw new ToolExecutionDenied('approval could not be verified');
    }

    // Never forward the caller's unvalidated input to a runtime adapter.
    const validatedInvocation: ToolInvocation = { ...invocation, input: parsed.data };
    const timeoutSignal = AbortSignal.timeout(invocation.timeoutMs);
    const signal = invocation.signal
      ? AbortSignal.any([invocation.signal, timeoutSignal])
      : timeoutSignal;
    if (signal.aborted) throw new ToolExecutionDenied('invocation was cancelled before dispatch');
    const result = await adapter.execute(definition, validatedInvocation, parsed.data, principal, signal);
    if (result.invocationId !== invocation.invocationId || result.runtime !== invocation.runtime) {
      throw new Error('Runtime adapter returned mismatched invocation provenance');
    }
    return result;
  }
}

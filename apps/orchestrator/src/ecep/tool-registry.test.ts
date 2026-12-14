import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  ExecutionBroker,
  ToolExecutionDenied,
  ToolRegistry,
  type AuthenticatedToolPrincipal,
  type ToolDefinition,
  type ToolExecutionResult,
  type ToolInvocation,
  type ToolRuntimeAdapter,
} from './tool-registry.js';

const principal = {
  subjectId: 'owner-session-1',
  workspaceIds: ['workspace-a'],
  capabilities: ['filesystem.read', 'process.execute'],
};

const definition = {
  id: 'workspace.inspect',
  version: 1,
  description: 'Inspect workspace metadata',
  runtimes: ['cloud'] as const,
  requiredCapabilities: ['filesystem.read'],
  risk: 'read' as const,
  approvalRequired: false,
  timeoutCeilingMs: 5_000,
  inputSchema: z.object({ path: z.string().min(1) }).strict(),
};

function result(invocationId: string): ToolExecutionResult {
  const now = new Date();
  return {
    invocationId, runtime: 'cloud', workingDirectory: '/workspace',
    stdout: '{}', stderr: '', exitCode: 0, startedAt: now, finishedAt: now,
    status: 'succeeded', artifactRefs: [],
  };
}

function setup(overrides: Partial<Omit<typeof definition, 'risk'>> & { risk?: ToolDefinition['risk'] } = {}) {
  const registry = new ToolRegistry();
  registry.register({ ...definition, ...overrides });
  const execute = vi.fn(async (_tool: ToolDefinition, invocation: ToolInvocation, _validatedInput: unknown, _principal: AuthenticatedToolPrincipal) => result(invocation.invocationId));
  const adapter: ToolRuntimeAdapter = { runtime: 'cloud', execute };
  const verifier = { verify: vi.fn(async () => true) };
  return { broker: new ExecutionBroker(registry, [adapter], verifier), execute, verifier };
}

const invocation = (overrides: Record<string, unknown> = {}) => ({
  invocationId: 'inv-1', workspaceId: 'workspace-a', toolId: 'workspace.inspect',
  runtime: 'cloud' as const, input: { path: 'src' }, timeoutMs: 1_000, ...overrides,
});

describe('ToolRegistry', () => {
  it('rejects duplicate and malformed registrations', () => {
    const registry = new ToolRegistry();
    registry.register(definition);
    expect(() => registry.register(definition)).toThrow(/already registered/);
    expect(() => registry.register({ ...definition, id: 'Bad ID' })).toThrow(/Invalid tool id/);
  });

  it('returns immutable runtime and capability lists', () => {
    const registry = new ToolRegistry();
    registry.register(definition);
    expect(Object.isFrozen(registry.get(definition.id).runtimes)).toBe(true);
    expect(Object.isFrozen(registry.get(definition.id).requiredCapabilities)).toBe(true);
  });
});

describe('ExecutionBroker policy boundary', () => {
  it('dispatches validated input to the selected runtime', async () => {
    const { broker, execute } = setup();
    const response = await broker.invoke(invocation(), principal);
    expect(response.status).toBe('succeeded');
    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0]?.[1].input).toEqual({ path: 'src' });
    expect(execute.mock.calls[0]?.[2]).toEqual({ path: 'src' });
  });

  it('denies workspace escape before adapter execution', async () => {
    const { broker, execute } = setup();
    await expect(broker.invoke(invocation(), { ...principal, workspaceIds: [] }))
      .rejects.toBeInstanceOf(ToolExecutionDenied);
    expect(execute).not.toHaveBeenCalled();
  });

  it('denies missing capability and runtime mismatch', async () => {
    const { broker, execute } = setup();
    await expect(broker.invoke(invocation(), { ...principal, capabilities: [] }))
      .rejects.toThrow(/missing required capability/);
    await expect(broker.invoke(invocation({ runtime: 'local_android' }), principal))
      .rejects.toThrow(/not available/);
    expect(execute).not.toHaveBeenCalled();
  });

  it('denies invalid schema and excessive timeout', async () => {
    const { broker, execute } = setup();
    await expect(broker.invoke(invocation({ input: { path: '' } }), principal))
      .rejects.toThrow(/schema validation/);
    await expect(broker.invoke(invocation({ timeoutMs: 5_001 }), principal))
      .rejects.toThrow(/timeout/);
    expect(execute).not.toHaveBeenCalled();
  });

  it('does not consume approval when input validation fails', async () => {
    const { broker, verifier, execute } = setup({ risk: 'execute' });
    const approval = {
      id: 'approval-valid',
      scope: 'tool:workspace.inspect:workspace:workspace-a',
      expiresAt: new Date(Date.now() + 60_000),
    };
    await expect(broker.invoke(invocation({ input: { path: '' }, approval }), principal))
      .rejects.toThrow(/schema validation/);
    expect(verifier.verify).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('requires independently verified scoped approval for execution tools', async () => {
    const { broker, execute, verifier } = setup({ risk: 'execute' });
    await expect(broker.invoke(invocation(), principal)).rejects.toThrow(/approval/);
    const approval = {
      id: 'approval-1',
      scope: 'tool:workspace.inspect:workspace:workspace-a',
      expiresAt: new Date(Date.now() + 60_000),
    };
    await expect(broker.invoke(invocation({ approval: { ...approval, expiresAt: new Date(Number.NaN) } }), principal))
      .rejects.toThrow(/approval/);
    await broker.invoke(invocation({ approval }), principal);
    expect(verifier.verify).toHaveBeenCalledWith(approval, approval.scope, principal.subjectId);
    expect(execute).toHaveBeenCalledOnce();
  });

  it('rejects adapter provenance mismatch', async () => {
    const registry = new ToolRegistry();
    registry.register(definition);
    const adapter: ToolRuntimeAdapter = {
      runtime: 'cloud',
      execute: async () => result('different-invocation'),
    };
    const broker = new ExecutionBroker(registry, [adapter], { verify: async () => true });
    await expect(broker.invoke(invocation(), principal)).rejects.toThrow(/provenance/);
  });
});


describe('ExecutionBroker fail-closed behavior', () => {
  it('denies unknown tools and unavailable runtime adapters', async () => {
    const { broker, execute } = setup();
    await expect(broker.invoke(invocation({ toolId: 'workspace.unknown' }), principal))
      .rejects.toThrow(/Unknown tool/);
    const registry = new ToolRegistry();
    registry.register(definition);
    const withoutAdapter = new ExecutionBroker(registry, [], { verify: async () => true });
    await expect(withoutAdapter.invoke(invocation(), principal))
      .rejects.toThrow(/runtime is unavailable/);
    expect(execute).not.toHaveBeenCalled();
  });

  it('rejects duplicate runtime adapters at construction', () => {
    const registry = new ToolRegistry();
    registry.register(definition);
    const adapter: ToolRuntimeAdapter = { runtime: 'cloud', execute: async (_tool, call) => result(call.invocationId) };
    expect(() => new ExecutionBroker(registry, [adapter, adapter], { verify: async () => true }))
      .toThrow(/Duplicate runtime adapter/);
  });

  it('fails closed when the approval verifier rejects an otherwise valid approval', async () => {
    const registry = new ToolRegistry();
    registry.register({ ...definition, risk: 'external' });
    const execute = vi.fn(async (_tool: ToolDefinition, call: ToolInvocation) => result(call.invocationId));
    const adapter: ToolRuntimeAdapter = { runtime: 'cloud', execute };
    const verifier = { verify: vi.fn(async () => false) };
    const broker = new ExecutionBroker(registry, [adapter], verifier);
    const approval = {
      id: 'approval-rejected',
      scope: 'tool:workspace.inspect:workspace:workspace-a',
      expiresAt: new Date(Date.now() + 60_000),
    };
    await expect(broker.invoke(invocation({ approval }), principal))
      .rejects.toThrow(/could not be verified/);
    expect(verifier.verify).toHaveBeenCalledOnce();
    expect(execute).not.toHaveBeenCalled();
  });

  it('rejects blank invocation and principal identities before dispatch', async () => {
    const { broker, execute } = setup();
    await expect(broker.invoke(invocation({ invocationId: '  ' }), principal))
      .rejects.toThrow(/invocation id/);
    await expect(broker.invoke(invocation(), { ...principal, subjectId: ' ' }))
      .rejects.toThrow(/verified principal/);
    expect(execute).not.toHaveBeenCalled();
  });
});



describe('ExecutionBroker cancellation contract', () => {
  it('forwards caller cancellation to the active runtime adapter', async () => {
    const registry = new ToolRegistry();
    registry.register(definition);
    let receivedSignal: AbortSignal | undefined;
    const adapter: ToolRuntimeAdapter = {
      runtime: 'cloud',
      execute: async (_tool, call, _input, _principal, signal) => {
        receivedSignal = signal;
        return new Promise<ToolExecutionResult>((resolve) => {
          signal.addEventListener('abort', () => {
            resolve({ ...result(call.invocationId), status: 'cancelled', exitCode: null });
          }, { once: true });
        });
      },
    };
    const broker = new ExecutionBroker(registry, [adapter], { verify: async () => true });
    const caller = new AbortController();
    const pending = broker.invoke(invocation({ signal: caller.signal }), principal);
    await Promise.resolve();
    expect(receivedSignal).toBeInstanceOf(AbortSignal);
    expect(receivedSignal?.aborted).toBe(false);
    caller.abort();
    await expect(pending).resolves.toMatchObject({ status: 'cancelled', invocationId: 'inv-1' });
    expect(receivedSignal?.aborted).toBe(true);
  });

  it('does not dispatch an invocation cancelled before broker entry', async () => {
    const { broker, execute } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(broker.invoke(invocation({ signal: controller.signal }), principal))
      .rejects.toThrow(/cancelled before dispatch/);
    expect(execute).not.toHaveBeenCalled();
  });

  it('aborts the adapter signal when the invocation timeout elapses', async () => {
    const registry = new ToolRegistry();
    registry.register({ ...definition, timeoutCeilingMs: 20 });
    const adapter: ToolRuntimeAdapter = {
      runtime: 'cloud',
      execute: async (_tool, call, _input, _principal, signal) => new Promise((resolve) => {
        signal.addEventListener('abort', () => {
          resolve({ ...result(call.invocationId), status: 'timed_out', exitCode: null });
        }, { once: true });
      }),
    };
    const broker = new ExecutionBroker(registry, [adapter], { verify: async () => true });
    await expect(broker.invoke(invocation({ timeoutMs: 5 }), principal))
      .resolves.toMatchObject({ status: 'timed_out', invocationId: 'inv-1' });
  });
});

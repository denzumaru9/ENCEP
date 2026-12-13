import { describe, expect, it } from 'vitest';
import { ProviderCapabilityRegistry, createDefaultProviderRegistry, type ProviderDefinition } from './provider-capability-registry.js';
import { ProviderInvocationGateway } from './provider-invocation-gateway.js';
import type { ProviderConnectionPolicyContext } from './provider-connection-policy.js';

const context: ProviderConnectionPolicyContext = {
  creatorId: 'creator-a',
  connectionCreatorId: 'creator-a',
  connectionStatus: 'connected',
  grantedScopes: ['repositories:read'],
  creatorPermission: 'allowed',
  emergencyStopped: false,
  confirmationGranted: false,
};

function gateway(enabled = true) {
  const base = createDefaultProviderRegistry().getProvider('github')!;
  const definition: ProviderDefinition = {
    ...base,
    status: enabled ? 'enabled' : 'proposed',
    capabilities: base.capabilities.map((item) => ({ ...item, enabled })),
  };
  return new ProviderInvocationGateway(new ProviderCapabilityRegistry([definition]));
}

const request = {
  providerId: 'github',
  capabilityId: 'github.repository-metadata.read',
  input: { owner: 'octocat', repository: 'hello-world' },
  context,
};

describe('ProviderInvocationGateway', () => {
  it('prepares bounded validated input without starting execution', () => {
    const result = gateway().prepare(request);
    expect(result).toMatchObject({
      allowed: true,
      providerId: 'github',
      capabilityId: 'github.repository-metadata.read',
      execution: 'not_started',
      maxRetries: 0,
      requiresHumanConfirmation: false,
    });
    if (result.allowed) expect(result.input).toEqual(request.input);
  });

  it('denies unknown providers and cross-provider capability IDs', () => {
    expect(gateway().prepare({ ...request, providerId: 'unknown' }))
      .toEqual({ allowed: false, reason: 'unknown_provider' });
    expect(gateway().prepare({ ...request, capabilityId: 'other.read' }))
      .toEqual({ allowed: false, reason: 'capability_not_enabled' });
  });

  it('fails closed for capabilities that are not explicitly enabled', () => {
    expect(gateway(false).prepare(request))
      .toEqual({ allowed: false, reason: 'capability_not_enabled' });
  });

  it('rejects malformed and oversized input before authorization', () => {
    expect(gateway().prepare({ ...request, input: { owner: 'bad/name', repository: 'repo' } }))
      .toMatchObject({ allowed: false, reason: 'invalid_input' });
    expect(gateway().prepare({ ...request, input: { owner: 'a'.repeat(39), repository: 'x'.repeat(100), extra: true } }))
      .toMatchObject({ allowed: false, reason: 'invalid_input' });
  });

  it('does not prepare when any policy gate denies', () => {
    expect(gateway().prepare({ ...request, context: { ...context, emergencyStopped: true } }))
      .toEqual({ allowed: false, reason: 'emergency_stop_active' });
    expect(gateway().prepare({ ...request, context: { ...context, creatorId: 'creator-b' } }))
      .toEqual({ allowed: false, reason: 'invalid_creator_context' });
  });
});

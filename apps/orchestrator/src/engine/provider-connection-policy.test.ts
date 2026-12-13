import { describe, expect, it } from 'vitest';
import { createDefaultProviderRegistry, type ProviderDefinition, type CapabilityDefinition } from './provider-capability-registry.js';
import { evaluateProviderInvocation, type ProviderConnectionPolicyContext } from './provider-connection-policy.js';

const baseContext: ProviderConnectionPolicyContext = {
  creatorId: 'creator-a',
  connectionCreatorId: 'creator-a',
  connectionStatus: 'connected',
  grantedScopes: ['repositories:read'],
  creatorPermission: 'allowed',
  emergencyStopped: false,
  confirmationGranted: false,
};

function enabledDefinitions() {
  const base = createDefaultProviderRegistry().getProvider('github')!;
  const provider: ProviderDefinition = { ...base, status: 'enabled' };
  const capability: CapabilityDefinition = { ...base.capabilities[0]!, enabled: true };
  return { provider, capability };
}

describe('evaluateProviderInvocation', () => {
  it('allows a read capability only when all authorization gates pass', () => {
    const { provider, capability } = enabledDefinitions();
    expect(evaluateProviderInvocation({ provider, capability, context: baseContext }))
      .toEqual({ allowed: true, reason: 'authorized', requiresHumanConfirmation: false });
  });

  it('rejects missing or mismatched verified Creator identity', () => {
    const { provider, capability } = enabledDefinitions();
    expect(evaluateProviderInvocation({ provider, capability, context: { ...baseContext, creatorId: '' } }))
      .toEqual({ allowed: false, reason: 'invalid_creator_context' });
    expect(evaluateProviderInvocation({ provider, capability, context: { ...baseContext, connectionCreatorId: 'creator-b' } }))
      .toEqual({ allowed: false, reason: 'invalid_creator_context' });
  });

  it('denies proposed, paused, and retired providers', () => {
    const { provider, capability } = enabledDefinitions();
    for (const status of ['proposed', 'paused', 'retired'] as const) {
      expect(evaluateProviderInvocation({ provider: { ...provider, status }, capability, context: baseContext }))
        .toEqual({ allowed: false, reason: 'provider_not_enabled' });
    }
  });

  it('denies disabled or foreign-provider capabilities', () => {
    const { provider, capability } = enabledDefinitions();
    expect(evaluateProviderInvocation({ provider, capability: { ...capability, enabled: false }, context: baseContext }))
      .toEqual({ allowed: false, reason: 'capability_not_enabled' });
    expect(evaluateProviderInvocation({ provider, capability: { ...capability, providerId: 'other' }, context: baseContext }))
      .toEqual({ allowed: false, reason: 'capability_not_enabled' });
  });

  it('requires an active connection', () => {
    const { provider, capability } = enabledDefinitions();
    for (const status of ['pending', 'paused', 'revoked', 'expired'] as const) {
      expect(evaluateProviderInvocation({ provider, capability, context: { ...baseContext, connectionStatus: status } }))
        .toEqual({ allowed: false, reason: 'connection_not_active' });
    }
  });

  it('fails closed when Creator permission is denied or unknown', () => {
    const { provider, capability } = enabledDefinitions();
    expect(evaluateProviderInvocation({ provider, capability, context: { ...baseContext, creatorPermission: 'denied' } }))
      .toEqual({ allowed: false, reason: 'creator_permission_denied' });
    expect(evaluateProviderInvocation({ provider, capability, context: { ...baseContext, creatorPermission: 'unknown' } }))
      .toEqual({ allowed: false, reason: 'creator_permission_unknown' });
  });

  it('blocks invocation while Emergency Stop is active', () => {
    const { provider, capability } = enabledDefinitions();
    expect(evaluateProviderInvocation({ provider, capability, context: { ...baseContext, emergencyStopped: true } }))
      .toEqual({ allowed: false, reason: 'emergency_stop_active' });
  });

  it('requires every declared scope to be granted', () => {
    const { provider, capability } = enabledDefinitions();
    expect(evaluateProviderInvocation({
      provider,
      capability: { ...capability, requiredScopes: ['repositories:read', 'issues:read'] },
      context: baseContext,
    })).toEqual({ allowed: false, reason: 'missing_scopes' });
  });

  it('rejects write capabilities whose metadata omits human confirmation', () => {
    const { provider, capability } = enabledDefinitions();
    expect(evaluateProviderInvocation({
      provider,
      capability: { ...capability, access: 'write', requiresHumanConfirmation: false },
      context: baseContext,
    })).toEqual({ allowed: false, reason: 'unsafe_capability_definition' });
  });

  it('rejects critical capabilities even if incorrectly marked enabled', () => {
    const { provider, capability } = enabledDefinitions();
    expect(evaluateProviderInvocation({
      provider,
      capability: { ...capability, risk: 'critical' },
      context: baseContext,
    })).toEqual({ allowed: false, reason: 'unsafe_capability_definition' });
  });

  it('requires explicit human confirmation for write capabilities', () => {
    const { provider, capability } = enabledDefinitions();
    const writeCapability = { ...capability, access: 'write' as const, requiresHumanConfirmation: true };
    expect(evaluateProviderInvocation({ provider, capability: writeCapability, context: baseContext }))
      .toEqual({ allowed: false, reason: 'human_confirmation_required' });
    expect(evaluateProviderInvocation({
      provider,
      capability: writeCapability,
      context: { ...baseContext, confirmationGranted: true },
    })).toEqual({ allowed: true, reason: 'authorized', requiresHumanConfirmation: true });
  });

  it('does not treat a confirmation as a substitute for permission or scopes', () => {
    const { provider, capability } = enabledDefinitions();
    const writeCapability = { ...capability, access: 'write' as const, requiresHumanConfirmation: true };
    expect(evaluateProviderInvocation({
      provider,
      capability: writeCapability,
      context: { ...baseContext, confirmationGranted: true, creatorPermission: 'denied' },
    })).toEqual({ allowed: false, reason: 'creator_permission_denied' });
  });
});

import type { CapabilityDefinition, ProviderDefinition } from './provider-capability-registry.js';

export type ProviderConnectionStatus = 'pending' | 'connected' | 'paused' | 'revoked' | 'expired';
export type CreatorPermissionState = 'allowed' | 'denied' | 'unknown';

export interface ProviderConnectionPolicyContext {
  creatorId: string;
  connectionCreatorId: string;
  connectionStatus: ProviderConnectionStatus;
  grantedScopes: readonly string[];
  creatorPermission: CreatorPermissionState;
  emergencyStopped: boolean;
  confirmationGranted: boolean;
}

export type ProviderInvocationDecision =
  | { allowed: true; reason: 'authorized'; requiresHumanConfirmation: boolean }
  | { allowed: false; reason:
      | 'invalid_creator_context'
      | 'provider_not_enabled'
      | 'capability_not_enabled'
      | 'unsafe_capability_definition'
      | 'connection_not_active'
      | 'creator_permission_denied'
      | 'creator_permission_unknown'
      | 'emergency_stop_active'
      | 'missing_scopes'
      | 'human_confirmation_required' };

export interface ProviderInvocationRequest {
  provider: ProviderDefinition;
  capability: CapabilityDefinition;
  context: ProviderConnectionPolicyContext;
}

/**
 * Pure authorization decision for a future provider gateway.
 * This module does not execute provider code, access secrets, or make network calls.
 * The caller must supply Creator identity from a verified authenticated session.
 */
export function evaluateProviderInvocation(
  request: ProviderInvocationRequest,
): ProviderInvocationDecision {
  const { provider, capability, context } = request;

  if (!context.creatorId || context.creatorId !== context.connectionCreatorId) {
    return { allowed: false, reason: 'invalid_creator_context' };
  }
  if (provider.status !== 'enabled') {
    return { allowed: false, reason: 'provider_not_enabled' };
  }
  if (capability.providerId !== provider.id || !capability.id.startsWith(`${provider.id}.`)) {
    return { allowed: false, reason: 'capability_not_enabled' };
  }
  if (!capability.enabled) {
    return { allowed: false, reason: 'capability_not_enabled' };
  }
  if (capability.risk === 'critical' || (capability.access === 'write' && !capability.requiresHumanConfirmation)) {
    return { allowed: false, reason: 'unsafe_capability_definition' };
  }
  if (context.connectionStatus !== 'connected') {
    return { allowed: false, reason: 'connection_not_active' };
  }
  if (context.creatorPermission === 'denied') {
    return { allowed: false, reason: 'creator_permission_denied' };
  }
  if (context.creatorPermission !== 'allowed') {
    return { allowed: false, reason: 'creator_permission_unknown' };
  }
  if (context.emergencyStopped) {
    return { allowed: false, reason: 'emergency_stop_active' };
  }

  const granted = new Set(context.grantedScopes);
  const missingScopes = capability.requiredScopes.filter((scope) => !granted.has(scope));
  if (missingScopes.length > 0) {
    return { allowed: false, reason: 'missing_scopes' };
  }

  if (capability.requiresHumanConfirmation && !context.confirmationGranted) {
    return { allowed: false, reason: 'human_confirmation_required' };
  }

  return {
    allowed: true,
    reason: 'authorized',
    requiresHumanConfirmation: capability.requiresHumanConfirmation,
  };
}

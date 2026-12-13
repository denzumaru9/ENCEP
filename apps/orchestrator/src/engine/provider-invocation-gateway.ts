import { ProviderCapabilityRegistry } from './provider-capability-registry.js';
import {
  evaluateProviderInvocation,
  type ProviderConnectionPolicyContext,
} from './provider-connection-policy.js';

export type ProviderInvocationPreparation =
  | { allowed: false; reason: string; issues?: string[] }
  | {
      allowed: true;
      providerId: string;
      capabilityId: string;
      input: unknown;
      timeoutMs: number;
      maxRetries: number;
      maxConcurrent: number;
      requestsPerMinute: number;
      requiresHumanConfirmation: boolean;
      execution: 'not_started';
    };

/**
 * Fail-closed preparation boundary for future provider adapters.
 *
 * Resolves capability metadata from the server-owned registry, validates and
 * bounds input, then evaluates authorization. It deliberately has no adapter,
 * credential, network, persistence, or side-effect dependency.
 */
export class ProviderInvocationGateway {
  constructor(private readonly registry: ProviderCapabilityRegistry) {}

  prepare(request: {
    providerId: string;
    capabilityId: string;
    input: unknown;
    context: ProviderConnectionPolicyContext;
  }): ProviderInvocationPreparation {
    const provider = this.registry.getProvider(request.providerId);
    if (!provider) return { allowed: false, reason: 'unknown_provider' };
    if (!request.capabilityId.startsWith(`${provider.id}.`)) {
      return { allowed: false, reason: 'capability_not_enabled' };
    }

    const capability = this.registry.getInvocableCapability(request.capabilityId);
    if (!capability || capability.providerId !== provider.id) {
      return { allowed: false, reason: 'capability_not_enabled' };
    }

    const validated = this.registry.validateInput(capability.id, request.input);
    if (!validated.success) {
      return { allowed: false, reason: 'invalid_input', issues: validated.issues };
    }

    const decision = evaluateProviderInvocation({
      provider,
      capability,
      context: request.context,
    });
    if (!decision.allowed) return decision;

    return {
      allowed: true,
      providerId: provider.id,
      capabilityId: capability.id,
      input: validated.data,
      timeoutMs: capability.timeoutMs,
      maxRetries: capability.maxRetries,
      maxConcurrent: capability.maxConcurrent,
      requestsPerMinute: capability.requestsPerMinute,
      requiresHumanConfirmation: decision.requiresHumanConfirmation,
      execution: 'not_started',
    };
  }
}

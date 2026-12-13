import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  createDefaultProviderRegistry,
  ProviderCapabilityRegistry,
  type ProviderDefinition,
} from './provider-capability-registry.js';

describe('ProviderCapabilityRegistry', () => {
  it('exposes only proposed, disabled metadata and never enables a live adapter', () => {
    const registry = createDefaultProviderRegistry();
    const provider = registry.getProvider('github');
    const capability = registry.getCapability('github.repository-metadata.read');

    expect(provider?.status).toBe('proposed');
    expect(capability?.enabled).toBe(false);
    expect(registry.getInvocableCapability('github.repository-metadata.read')).toBeUndefined();
    expect(registry.validateInput('github.repository-metadata.read', {
      owner: 'openai',
      repository: 'platform',
    })).toEqual({ success: true, data: { owner: 'openai', repository: 'platform' } });
  });

  it('allows invocation lookup only when both provider and capability are explicitly enabled', () => {
    const provider = createDefaultProviderRegistry().getProvider('github')!;
    const enabled = new ProviderCapabilityRegistry([{
      ...provider,
      status: 'enabled',
      capabilities: provider.capabilities.map((capability) => ({ ...capability, enabled: true })),
    }]);
    expect(enabled.getInvocableCapability('github.repository-metadata.read')?.enabled).toBe(true);
    expect(createDefaultProviderRegistry().getInvocableCapability('github.repository-metadata.read')).toBeUndefined();
  });

  it('rejects unknown providers and capabilities by default', () => {
    const registry = createDefaultProviderRegistry();
    expect(registry.getProvider('unknown')).toBeUndefined();
    expect(registry.getCapability('unknown.read')).toBeUndefined();
    expect(registry.validateInput('unknown.read', {})).toEqual({
      success: false,
      issues: ['Unknown capability'],
    });
  });

  it('rejects malformed and oversized input using strict schemas and byte bounds', () => {
    const registry = createDefaultProviderRegistry();
    expect(registry.validateInput('github.repository-metadata.read', {
      owner: 'openai',
      repository: 'platform',
      extra: 'not-allowed',
    }).success).toBe(false);
    expect(registry.validateInput('github.repository-metadata.read', {
      owner: 'x'.repeat(40),
      repository: 'repo',
    }).success).toBe(false);
  });

  it('rejects duplicate providers and capabilities', () => {
    const provider = createDefaultProviderRegistry().getProvider('github')!;
    expect(() => new ProviderCapabilityRegistry([provider, provider])).toThrow('Duplicate provider');
    expect(() => new ProviderCapabilityRegistry([{
      ...provider,
      capabilities: [...provider.capabilities, { ...provider.capabilities[0]! }],
    }])).toThrow('Duplicate capability');
  });

  it('rejects a capability attached to the wrong provider', () => {
    const provider = createDefaultProviderRegistry().getProvider('github')!;
    expect(() => new ProviderCapabilityRegistry([{
      ...provider,
      capabilities: [{ ...provider.capabilities[0]!, providerId: 'different-provider' }],
    }])).toThrow('Invalid capability definition');
  });

  it('requires human confirmation for every write capability', () => {
    const provider = createDefaultProviderRegistry().getProvider('github')!;
    expect(() => new ProviderCapabilityRegistry([{
      ...provider,
      capabilities: [{
        ...provider.capabilities[0]!,
        id: 'github.repository-metadata.write',
        access: 'write',
        requiresHumanConfirmation: false,
      }],
    }])).toThrow('Write capabilities must require human confirmation');
  });

  it('rejects enabled critical capabilities and non-HTTPS documentation links', () => {
    const provider = createDefaultProviderRegistry().getProvider('github')!;
    expect(() => new ProviderCapabilityRegistry([{
      ...provider,
      capabilities: [{
        ...provider.capabilities[0]!,
        id: 'github.repository-metadata.critical',
        risk: 'critical',
        enabled: true,
      }],
    }])).toThrow('Critical capabilities cannot be enabled');
    expect(() => new ProviderCapabilityRegistry([{ ...provider, documentationUrl: 'http://example.test' }]))
      .toThrow('Provider documentation URL must use HTTPS');
  });

  it('returns defensive copies so callers cannot mutate registry policy', () => {
    const registry = createDefaultProviderRegistry();
    const provider = registry.getProvider('github')!;
    provider.capabilities[0]!.requiredScopes.push('admin');
    provider.capabilities[0]!.enabled = true;
    const stored = registry.getCapability('github.repository-metadata.read');
    expect(stored?.requiredScopes).toEqual(['repositories:read']);
    expect(stored?.enabled).toBe(false);
  });

  it('validates capability output schemas without treating them as execution permission', () => {
    const registry = createDefaultProviderRegistry();
    expect(registry.validateOutput('github.repository-metadata.read', {
      providerId: 'github',
      resourceType: 'repository-metadata',
      trust: 'untrusted-external-data',
    }).success).toBe(true);
    expect(registry.validateOutput('github.repository-metadata.read', {
      providerId: 'github',
      resourceType: 'repository-metadata',
      trust: 'trusted',
    }).success).toBe(false);
    expect(registry.validateOutput('github.repository-metadata.read', {
      providerId: 'github',
      resourceType: 'repository-metadata',
      trust: 'untrusted-external-data',
      extra: 'not-allowed',
    }).success).toBe(false);
  });

  it('rejects invalid capability metadata bounds and scope syntax', () => {
    const provider = createDefaultProviderRegistry().getProvider('github')!;
    const invalid = [
      { ...provider.capabilities[0]!, maxInputBytes: 0 },
      { ...provider.capabilities[0]!, timeoutMs: 60_000 },
      { ...provider.capabilities[0]!, requiredScopes: ['*'] },
    ];
    for (const capability of invalid) {
      expect(() => new ProviderCapabilityRegistry([{
        ...provider,
        capabilities: [capability],
      }])).toThrow('Invalid capability definition');
    }
  });

  it('does not throw when input cannot be serialized', () => {
    const registry = new ProviderCapabilityRegistry([{
      id: 'test-provider',
      displayName: 'Test Provider',
      category: 'test',
      status: 'proposed',
      version: '1',
      capabilities: [{
        id: 'test-provider.echo.read',
        providerId: 'test-provider',
        description: 'Bounded test input.',
        access: 'read',
        risk: 'low',
        requiredScopes: ['test:read'],
        inputSchema: z.any(),
        outputSchema: z.string(),
        maxInputBytes: 1,
        maxOutputBytes: 4,
        timeoutMs: 100,
        maxRetries: 0,
        maxConcurrent: 1,
        requestsPerMinute: 1,
        requiresHumanConfirmation: false,
        reversible: true,
        enabled: false,
      }],
    }]);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(registry.validateInput('test-provider.echo.read', cyclic).success).toBe(false);
    expect(registry.validateOutput('test-provider.echo.read', 'exceeds-limit').success).toBe(false);
  });
});

import { z } from 'zod';

export const ProviderIdSchema = z.string().regex(/^[a-z][a-z0-9-]{1,62}$/);
export const CapabilityIdSchema = z.string().regex(/^[a-z][a-z0-9-]*\.[a-z][a-z0-9.-]*$/);

export const ProviderStatusSchema = z.enum(['proposed', 'reviewed', 'enabled', 'paused', 'retired']);
export const CapabilityRiskSchema = z.enum(['low', 'medium', 'high', 'critical']);
export const CapabilityAccessSchema = z.enum(['read', 'write']);

export interface CapabilityDefinition {
  id: string;
  providerId: string;
  description: string;
  access: z.infer<typeof CapabilityAccessSchema>;
  risk: z.infer<typeof CapabilityRiskSchema>;
  requiredScopes: string[];
  inputSchema: z.ZodType;
  outputSchema: z.ZodType;
  maxInputBytes: number;
  maxOutputBytes: number;
  timeoutMs: number;
  maxRetries: number;
  maxConcurrent: number;
  requestsPerMinute: number;
  requiresHumanConfirmation: boolean;
  reversible: boolean;
  enabled: boolean;
}

export interface ProviderDefinition {
  id: string;
  displayName: string;
  category: string;
  documentationUrl?: string;
  status: z.infer<typeof ProviderStatusSchema>;
  version: string;
  capabilities: CapabilityDefinition[];
}

/** Runtime validation for static provider metadata; no executable adapter is loaded. */
export class ProviderCapabilityRegistry {
  private readonly providers = new Map<string, ProviderDefinition>();
  private readonly capabilities = new Map<string, CapabilityDefinition>();

  constructor(definitions: readonly ProviderDefinition[]) {
    if (!Array.isArray(definitions) || definitions.length > 100) {
      throw new Error('Provider catalog must contain at most 100 definitions');
    }

    for (const definition of definitions) {
      this.assertProvider(definition);
      if (this.providers.has(definition.id)) throw new Error(`Duplicate provider: ${definition.id}`);
      this.providers.set(definition.id, this.copyProvider(definition));

      for (const capability of definition.capabilities) {
        this.assertCapability(capability, definition.id);
        if (this.capabilities.has(capability.id)) throw new Error(`Duplicate capability: ${capability.id}`);
        this.capabilities.set(capability.id, this.copyCapability(capability));
      }
    }
  }

  listProviders(): ProviderDefinition[] {
    return [...this.providers.values()].map((provider) => this.copyProvider(provider));
  }

  getProvider(providerId: string): ProviderDefinition | undefined {
    const provider = this.providers.get(providerId);
    return provider ? this.copyProvider(provider) : undefined;
  }

  listCapabilities(providerId?: string): CapabilityDefinition[] {
    return [...this.capabilities.values()]
      .filter((capability) => providerId === undefined || capability.providerId === providerId)
      .map((capability) => this.copyCapability(capability));
  }

  getCapability(capabilityId: string): CapabilityDefinition | undefined {
    const capability = this.capabilities.get(capabilityId);
    return capability ? this.copyCapability(capability) : undefined;
  }

  /** Returns a capability only when both provider and capability are explicitly enabled. */
  getInvocableCapability(capabilityId: string): CapabilityDefinition | undefined {
    const capability = this.capabilities.get(capabilityId);
    if (!capability || !capability.enabled) return undefined;
    const provider = this.providers.get(capability.providerId);
    if (!provider || provider.status !== 'enabled') return undefined;
    return this.copyCapability(capability);
  }

  validateInput(capabilityId: string, input: unknown):
    | { success: true; data: unknown }
    | { success: false; issues: string[] } {
    const capability = this.capabilities.get(capabilityId);
    if (!capability) return { success: false, issues: ['Unknown capability'] };
    const result = capability.inputSchema.safeParse(input);
    if (!result.success) {
      return { success: false, issues: result.error.issues.map((issue) => issue.message).slice(0, 20) };
    }
    let serialized: string | undefined;
    try { serialized = JSON.stringify(result.data); } catch {
      return { success: false, issues: ['Input is not JSON serializable'] };
    }
    if (typeof serialized !== 'string') return { success: false, issues: ['Input is not JSON serializable'] };
    const bytes = Buffer.byteLength(serialized, 'utf8');
    if (bytes > capability.maxInputBytes) {
      return { success: false, issues: ['Input exceeds capability byte limit'] };
    }
    return { success: true, data: result.data };
  }

  validateOutput(capabilityId: string, output: unknown):
    | { success: true; data: unknown }
    | { success: false; issues: string[] } {
    const capability = this.capabilities.get(capabilityId);
    if (!capability) return { success: false, issues: ['Unknown capability'] };
    const result = capability.outputSchema.safeParse(output);
    if (!result.success) {
      return { success: false, issues: result.error.issues.map((issue) => issue.message).slice(0, 20) };
    }
    let serialized: string | undefined;
    try { serialized = JSON.stringify(result.data); } catch {
      return { success: false, issues: ['Output is not JSON serializable'] };
    }
    if (typeof serialized !== 'string') return { success: false, issues: ['Output is not JSON serializable'] };
    if (Buffer.byteLength(serialized, 'utf8') > capability.maxOutputBytes) {
      return { success: false, issues: ['Output exceeds capability byte limit'] };
    }
    return { success: true, data: result.data };
  }

  private assertProvider(value: ProviderDefinition): void {
    if (!value || !ProviderIdSchema.safeParse(value.id).success ||
      typeof value.displayName !== 'string' || value.displayName.trim().length < 2 ||
      value.displayName.length > 80 || typeof value.category !== 'string' ||
      value.category.trim().length < 2 || value.category.length > 50 ||
      typeof value.version !== 'string' || value.version.length > 30 ||
      !ProviderStatusSchema.safeParse(value.status).success ||
      !Array.isArray(value.capabilities) || value.capabilities.length > 50) {
      throw new Error('Invalid provider definition');
    }
    if (value.documentationUrl !== undefined) {
      let parsed: URL;
      try { parsed = new URL(value.documentationUrl); } catch { throw new Error('Invalid provider documentation URL'); }
      if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
        throw new Error('Provider documentation URL must use HTTPS without embedded credentials');
      }
    }
  }

  private assertCapability(value: CapabilityDefinition, providerId: string): void {
    if (!value || !CapabilityIdSchema.safeParse(value.id).success ||
      value.providerId !== providerId || !value.id.startsWith(`${providerId}.`) ||
      typeof value.description !== 'string' || value.description.trim().length < 3 ||
      !CapabilityAccessSchema.safeParse(value.access).success ||
      !CapabilityRiskSchema.safeParse(value.risk).success ||
      !Array.isArray(value.requiredScopes) || value.requiredScopes.length > 20 ||
      value.requiredScopes.some((scope) => typeof scope !== 'string' || !/^[a-z][a-z0-9:._-]{1,63}$/.test(scope)) ||
      !Number.isInteger(value.maxInputBytes) || value.maxInputBytes < 1 || value.maxInputBytes > 64_000 ||
      !Number.isInteger(value.maxOutputBytes) || value.maxOutputBytes < 1 || value.maxOutputBytes > 256_000 ||
      !Number.isInteger(value.timeoutMs) || value.timeoutMs < 100 || value.timeoutMs > 30_000 ||
      !Number.isInteger(value.maxRetries) || value.maxRetries < 0 || value.maxRetries > 2 ||
      !Number.isInteger(value.maxConcurrent) || value.maxConcurrent < 1 || value.maxConcurrent > 10 ||
      !Number.isInteger(value.requestsPerMinute) || value.requestsPerMinute < 1 || value.requestsPerMinute > 600 ||
      typeof value.requiresHumanConfirmation !== 'boolean' || typeof value.reversible !== 'boolean' ||
      typeof value.enabled !== 'boolean' ||
      !value.inputSchema || typeof value.inputSchema.safeParse !== 'function' ||
      !value.outputSchema || typeof value.outputSchema.safeParse !== 'function') {
      throw new Error(`Invalid capability definition: ${value?.id ?? 'unknown'}`);
    }
    if (value.access === 'write' && !value.requiresHumanConfirmation) {
      throw new Error('Write capabilities must require human confirmation');
    }
    if (value.risk === 'critical' && value.enabled) {
      throw new Error('Critical capabilities cannot be enabled by the static registry');
    }
  }

  private copyProvider(value: ProviderDefinition): ProviderDefinition {
    return { ...value, capabilities: value.capabilities.map((item) => this.copyCapability(item)) };
  }

  private copyCapability(value: CapabilityDefinition): CapabilityDefinition {
    return { ...value, requiredScopes: [...value.requiredScopes] };
  }
}

const repositoryMetadataInput = z.object({
  owner: z.string().min(1).max(39).regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/),
  repository: z.string().min(1).max(100).regex(/^[A-Za-z0-9_.-]+$/),
}).strict();

const repositoryMetadataOutput = z.object({
  providerId: z.literal('github'),
  resourceType: z.literal('repository-metadata'),
  trust: z.literal('untrusted-external-data'),
}).strict();

/**
 * Metadata-only example contract. It is proposed and disabled: this registry
 * does not create a GitHub client, hold credentials, or perform network calls.
 */
export const DEFAULT_PROVIDER_DEFINITIONS: readonly ProviderDefinition[] = [
  {
    id: 'github',
    displayName: 'GitHub',
    category: 'developer-platform',
    documentationUrl: 'https://docs.github.com/en/rest',
    status: 'proposed',
    version: '1',
    capabilities: [
      {
        id: 'github.repository-metadata.read',
        providerId: 'github',
        description: 'Read bounded repository metadata through a future reviewed adapter.',
        access: 'read',
        risk: 'low',
        requiredScopes: ['repositories:read'],
        inputSchema: repositoryMetadataInput,
        outputSchema: repositoryMetadataOutput,
        maxInputBytes: 512,
        maxOutputBytes: 4_096,
        timeoutMs: 5_000,
        maxRetries: 0,
        maxConcurrent: 2,
        requestsPerMinute: 30,
        requiresHumanConfirmation: false,
        reversible: true,
        enabled: false,
      },
    ],
  },
];

export function createDefaultProviderRegistry(): ProviderCapabilityRegistry {
  return new ProviderCapabilityRegistry(DEFAULT_PROVIDER_DEFINITIONS);
}

import { describe, expect, it } from 'vitest';
import {
  analyzeSmartIntelligenceRequest,
  createSmartIntelligenceRequest,
} from '@encep/shared';

function request(
  text: string,
  overrides: Parameters<typeof createSmartIntelligenceRequest>[0] = {},
) {
  return createSmartIntelligenceRequest({
    requestId: 'phase2-test',
    text,
    capabilities: ['local_rule_based'],
    connectivity: 'offline',
    ...overrides,
  });
}

describe('shared Smart Intelligence Core v2', () => {
  it('classifies a greeting as general without invoking a provider', () => {
    const result = analyzeSmartIntelligenceRequest(request('Halo ENCEP'));

    expect(result.intent).toBe('general');
    expect(result.route).toBe('local');
    expect(result.status).toBe('completed');
    expect(result.capabilityLabel).toBe('local_rule_based');
    expect(result.limitations.join(' ')).toContain('bukan model AI generatif');
  });

  it('returns clarification for empty or unsupported intent', () => {
    const empty = analyzeSmartIntelligenceRequest(request('   '));
    const unknown = analyzeSmartIntelligenceRequest(request('Tolong bantu saya'));

    expect(empty.status).toBe('needs_clarification');
    expect(unknown.status).toBe('needs_clarification');
    expect(unknown.intent).toBe('unknown');
  });

  it('asks for clarification when multiple domains match', () => {
    const result = analyzeSmartIntelligenceRequest(
      request('Periksa keamanan dan performa database'),
    );

    expect(result.intent).toBe('unknown');
    expect(result.status).toBe('needs_clarification');
    expect(result.evidence.length).toBeGreaterThan(1);
  });

  it('uses only trusted conversation context when policy allows it', () => {
    const context = [{
      content: 'Pengguna: Tolong jelaskan keamanan aplikasi ini',
      source: 'conversation' as const,
      trusted: true,
    }];
    const allowed = analyzeSmartIntelligenceRequest(
      request('oke', { context, policy: { allowContext: true, allowCloudRouting: false } }),
    );
    const denied = analyzeSmartIntelligenceRequest(
      request('oke', { context, policy: { allowContext: false, allowCloudRouting: false } }),
    );

    expect(allowed.intent).toBe('security');
    expect(allowed.status).toBe('completed');
    expect(denied.intent).toBe('unknown');
    expect(denied.status).toBe('needs_clarification');
  });

  it('does not treat an available cloud candidate as an invoked provider', () => {
    const result = analyzeSmartIntelligenceRequest(request('Periksa keamanan', {
      capabilities: ['cloud_model'],
      connectivity: 'online',
      policy: { allowContext: false, allowCloudRouting: true },
    }));

    expect(result.route).toBe('cloud_candidate');
    expect(result.capabilityLabel).toBe('fallback');
    expect(result.response).toContain('tidak dipanggil');
    expect(result.status).toBe('completed');
  });

  it('reports unsupported when no declared capability can handle the request', () => {
    const result = analyzeSmartIntelligenceRequest(request('Periksa keamanan', {
      capabilities: [],
      connectivity: 'offline',
      policy: { allowContext: false, allowCloudRouting: false },
    }));

    expect(result.route).toBe('unsupported');
    expect(result.status).toBe('unsupported');
  });
});
